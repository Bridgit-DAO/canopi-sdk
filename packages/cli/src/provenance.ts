/**
 * `canopi verify`: check a post's provenance record on this machine.
 *
 * Canopi's API already says whether a post's record verifies. This does the check again from the parts,
 * so the answer does not rest on that one field:
 *
 *   1. the record's id is the SHA-256 of its canonical body (RFC 8785);
 *   2. the seal is a detached JWS (EdDSA) over that body, made with a key Canopi publishes at
 *      /.well-known/canopi-provenance;
 *   3. each record points at the one before it, back to the post's first;
 *   4. the text shown now, hashed with the record's salt, is the hash the newest record sealed;
 *   5. when the record names an author key, the author's own signature over the same body verifies with
 *      the public key the record carries, that key hashes to the id inside the sealed body, and Canopi's
 *      seal attests the key was the author's and open. Then the post is "Signed by the author".
 *   6. the newest record is in Canopi's public log, in a checkpoint signed with a published seal key, and
 *      that log extends the one this machine saw last time (src/provenanceLog.ts).
 *
 * A valid seal shows what Canopi recorded and that the text has not changed since. It does not show that
 * the text is true. A seal alone is Canopi's key, not the author's; an author signature is a key the
 * author holds, and Canopi's seal is the evidence that the key was theirs.
 *
 * The format is Canopi's `canopi.provenance` version 2 envelope. Node's built-in crypto only.
 */
import crypto from 'node:crypto';
import type { CanopiClient } from './client.js';
import { checkLog, type CheckpointStore, type LogCheck } from './provenanceLog.js';
import { checkWitness, type WitnessCheck } from './provenanceWitness.js';

export const PROVENANCE_DOMAIN = 'canopi.provenance';
export const PROVENANCE_VERSION = 2;
const SEAL_TYP = 'canopi-provenance-seal+jws';
export const AUTHOR_TYP = 'canopi-provenance-author+jws';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const FIXED_SENTENCE =
  'A valid seal shows what Canopi recorded and that the text has not changed since. It does not show that the text is true.';

export type SealKey = { kid: string; kty: string; crv: string; x: string; closedAt?: string | null };
export type Envelope = {
  id: string;
  body: Record<string, any>;
  proofs: Array<{ type?: string; jws?: string; key?: string; publicKey?: string }>;
  salt?: string | null;
  erased?: boolean;
};
export type EnvelopeCheck =
  | { ok: true; level: 1 | 2; kid: string; keyClosedAt: string | null; content: 'matches' | 'not_checked'; authorKey: string | null }
  | { ok: false; reason: 'shape' | 'id' | 'seal' | 'author' | 'content' };

/** RFC 8785 (JSON Canonicalization Scheme). Throws on anything JSON cannot represent. */
export function canonicalize(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('provenance: a number must be finite');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(o[k])}`).join(',')}}`;
  }
  throw new TypeError('provenance: cannot canonicalize this value');
}

function sha256(...parts: Buffer[]): string {
  const h = crypto.createHash('sha256');
  for (const p of parts) h.update(p);
  return `sha256:${h.digest('hex')}`;
}

export const envelopeId = (body: unknown): string => sha256(Buffer.from(canonicalize(body), 'utf8'));

/** SHA-256 of the 32 salt bytes followed by the UTF-8 text. */
export function contentHash(salt: string, text: string): string {
  if (typeof salt !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(salt)) throw new TypeError('provenance: salt must be 32 bytes, base64url');
  return sha256(Buffer.from(salt, 'base64url'), Buffer.from(String(text ?? ''), 'utf8'));
}

/** The id of an Ed25519 signing key: "ed25519:" + base64url(SHA-256(raw 32-byte public key)). */
export function signingKeyId(publicKey: unknown): string | null {
  if (typeof publicKey !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(publicKey)) return null;
  const raw = Buffer.from(publicKey, 'base64url');
  if (raw.length !== 32) return null;
  return `ed25519:${crypto.createHash('sha256').update(raw).digest('base64url')}`;
}

/** Detached compact JWS over the canonical body, as an author or a key registration signs it. */
export function signDetached(body: unknown, opts: { privateKey: crypto.KeyObject; kid: string; typ: string }): string {
  const h = Buffer.from(JSON.stringify({ alg: 'EdDSA', kid: opts.kid, typ: opts.typ })).toString('base64url');
  const p = Buffer.from(canonicalize(body)).toString('base64url');
  return `${h}..${crypto.sign(null, Buffer.from(`${h}.${p}`, 'ascii'), opts.privateKey).toString('base64url')}`;
}

function verifyAuthor(body: unknown, proof: { jws?: string; publicKey?: string }, keyId: string): boolean {
  const m = /^([A-Za-z0-9_-]+)\.\.([A-Za-z0-9_-]+)$/.exec(String(proof.jws || ''));
  if (!m || signingKeyId(proof.publicKey) !== keyId) return false;
  try {
    const header = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
    if (!header || header.alg !== 'EdDSA' || header.kid !== keyId || header.typ !== AUTHOR_TYP) return false;
    const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: proof.publicKey }, format: 'jwk' });
    const input = Buffer.from(`${m[1]}.${Buffer.from(canonicalize(body)).toString('base64url')}`, 'ascii');
    return crypto.verify(null, input, key, Buffer.from(m[2], 'base64url'));
  } catch {
    return false;
  }
}

function verifySeal(body: unknown, jws: unknown, keys: SealKey[]): { kid: string; attests: any } | null {
  const m = /^([A-Za-z0-9_-]+)\.\.([A-Za-z0-9_-]+)$/.exec(String(jws || ''));
  if (!m) return null;
  let header: any;
  try {
    header = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!header || header.alg !== 'EdDSA' || typeof header.kid !== 'string' || header.typ !== SEAL_TYP) return null;
  const jwk = keys.find((k) => k && k.kid === header.kid && k.kty === 'OKP' && k.crv === 'Ed25519');
  if (!jwk) return null;
  try {
    const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, format: 'jwk' });
    const input = Buffer.from(`${m[1]}.${Buffer.from(canonicalize(body)).toString('base64url')}`, 'ascii');
    return crypto.verify(null, input, key, Buffer.from(m[2], 'base64url')) ? { kid: header.kid, attests: header.attests ?? null } : null;
  } catch {
    return null;
  }
}

/** Check one envelope against published seal keys and, when text and salt are given, against the text. */
export function verifyEnvelope(envelope: Envelope, opts: { keys: SealKey[]; text?: string | null; salt?: string | null }): EnvelopeCheck {
  const e = envelope;
  if (!e || typeof e !== 'object' || !e.body || typeof e.body !== 'object' || !Array.isArray(e.proofs)) return { ok: false, reason: 'shape' };
  if (e.body.domain !== PROVENANCE_DOMAIN || e.body.version !== PROVENANCE_VERSION) return { ok: false, reason: 'shape' };
  let id: string;
  try {
    id = envelopeId(e.body);
  } catch {
    return { ok: false, reason: 'shape' };
  }
  if (e.id !== id) return { ok: false, reason: 'id' };
  let sealed: { kid: string; attests: any } | null = null;
  for (const proof of e.proofs) {
    if (!proof || proof.type !== 'seal') continue;
    sealed = verifySeal(e.body, proof.jws, opts.keys);
    if (sealed) break;
  }
  if (!sealed) return { ok: false, reason: 'seal' };
  // A record that names an author key must carry that author's signature. Never a quiet fall back to a seal.
  const authorKey: string | null = typeof e.body.actor?.key === 'string' ? e.body.actor.key : null;
  const hasAuthorProof = e.proofs.some((p) => p && p.type === 'author');
  let level: 1 | 2 = 1;
  if (authorKey || hasAuthorProof) {
    const proof = e.proofs.find((p) => p && p.type === 'author' && p.key === authorKey);
    if (!authorKey || !proof || !verifyAuthor(e.body, proof, authorKey)) return { ok: false, reason: 'author' };
    if (sealed.attests?.level !== 2 || sealed.attests?.authorKeyActive !== true) return { ok: false, reason: 'author' };
    level = 2;
  }
  let content: 'matches' | 'not_checked' = 'not_checked';
  if (opts.text !== undefined && opts.text !== null && opts.salt) {
    let hash: string;
    try {
      hash = contentHash(opts.salt, opts.text);
    } catch {
      return { ok: false, reason: 'content' };
    }
    if (!e.body.content || e.body.content.hash !== hash) return { ok: false, reason: 'content' };
    content = 'matches';
  }
  const kid = sealed.kid;
  const jwk = opts.keys.find((k) => k.kid === kid);
  return { ok: true, level, kid, keyClosedAt: (jwk && jwk.closedAt) || null, content, authorKey: level === 2 ? authorKey : null };
}

export type VerifyStep = {
  id: string;
  action: string | null;
  by: string | null;
  role: string | null;
  at: string | null;
  ok: boolean;
  reason: string | null;
  kid: string | null;
  keyClosedAt: string | null;
  /** 2 when the author's own signature on this record verifies, 1 for Canopi's seal alone. */
  level: 0 | 1 | 2;
  authorKey: string | null;
};

export type VerifyResult = {
  post: string;
  /** true: every record verifies here. false: something does not. null: the post has no sealed record. */
  ok: boolean | null;
  /** 3 "Witnessed": signed by the author, and in a checkpoint whose Bitcoin timestamp was checked here. */
  level: 0 | 1 | 2 | 3;
  label: string;
  /** The author's signing key on the newest record, when they signed it. */
  authorKey: string | null;
  reason: string | null;
  /** 'matches': the text shown now is what the newest record sealed. */
  text: 'matches' | 'does_not_match' | 'not_checked' | 'deleted';
  sealedAt: string | null;
  issuer: string | null;
  /** What Canopi's API said about the same record, to compare. */
  server: { level: number | null; valid: boolean | null; label: string | null };
  history: VerifyStep[];
  /** The newest record's place in Canopi's public log (slice 4). Absent when the log was not checked. */
  log?: LogCheck;
  /** The Bitcoin timestamp of a checkpoint that holds the newest record (slice 4b). Absent when not checked. */
  witness?: WitnessCheck;
  note: string;
};

const LABELS = {
  none: 'Recorded, not signed',
  sealed: 'Sealed by Canopi',
  signed: 'Signed by the author',
  author: 'Author signature does not verify',
  content: 'Changed since Canopi sealed it',
  seal: 'Seal does not verify',
  record: 'Record does not verify',
  chain: 'Record history is broken',
  log: 'Log proof does not verify',
  inconsistent: 'Log does not match the one seen before',
  witnessed: 'Witnessed',
  witness: 'Bitcoin timestamp does not verify',
} as const;

/**
 * Check a record already in hand. `text` is the post's text as shown now (null when it is not known,
 * for example a deleted post).
 */
export function checkRecord(record: any, discovery: any, text: string | null): VerifyResult {
  const keys: SealKey[] = Array.isArray(discovery?.sealKeys) ? discovery.sealKeys : [];
  const history: Envelope[] = Array.isArray(record?.history) ? record.history : [];
  const base = {
    post: String(record?.post ?? ''),
    issuer: typeof discovery?.issuer === 'string' ? discovery.issuer : null,
    server: {
      level: typeof record?.level === 'number' ? record.level : null,
      valid: typeof record?.valid === 'boolean' ? record.valid : null,
      label: typeof record?.label === 'string' ? record.label : null,
    },
    note: FIXED_SENTENCE,
  };
  if (history.length === 0) {
    return { ...base, ok: null, level: 0, label: LABELS.none, authorKey: null, reason: null, text: 'not_checked', sealedAt: null, history: [] };
  }
  const last = history.length - 1;
  const steps: VerifyStep[] = [];
  let failure: string | null = null;
  let textState: VerifyResult['text'] = 'not_checked';
  history.forEach((e, i) => {
    const isCurrent = i === last;
    const isDelete = e?.body?.action === 'post.delete';
    const withText = isCurrent && !isDelete && text !== null && Boolean(e.salt);
    const check = verifyEnvelope(e, withText ? { keys, text, salt: e.salt } : { keys });
    let ok = check.ok;
    let reason: string | null = check.ok ? null : check.reason;
    // Each record names the one before it; the first names none; all are about this post.
    const previous = e?.body?.subject?.previous ?? null;
    const expected = i === 0 ? null : history[i - 1]?.id ?? null;
    if (ok && (previous !== expected || String(e?.body?.subject?.id ?? '') !== base.post)) {
      ok = false;
      reason = 'chain';
    }
    if (!ok && !failure) failure = reason;
    if (isCurrent) {
      if (isDelete) textState = 'deleted';
      else if (check.ok && check.content === 'matches') textState = 'matches';
      else if (!check.ok && check.reason === 'content') textState = 'does_not_match';
    }
    steps.push({
      id: String(e?.id ?? ''),
      action: typeof e?.body?.action === 'string' ? e.body.action : null,
      by: typeof e?.body?.actor?.handle === 'string' ? e.body.actor.handle : null,
      role: typeof e?.body?.actor?.role === 'string' ? e.body.actor.role : null,
      at: typeof e?.body?.time?.received === 'string' ? e.body.time.received : null,
      ok,
      reason,
      kid: check.ok ? check.kid : null,
      keyClosedAt: check.ok ? check.keyClosedAt : null,
      level: ok && check.ok ? check.level : 0,
      authorKey: check.ok ? check.authorKey : null,
    });
  });
  const ok = failure === null;
  // The level is the newest record's: an edit the author did not sign reads "Sealed by Canopi".
  const level = ok ? steps[last].level : 0;
  const label = ok
    ? (level === 2 ? LABELS.signed : LABELS.sealed)
    : failure === 'content' ? LABELS.content
      : failure === 'seal' ? LABELS.seal
      : failure === 'author' ? LABELS.author
        : failure === 'chain' ? LABELS.chain
          : LABELS.record;
  return {
    ...base,
    ok,
    level,
    label,
    authorKey: ok ? steps[last].authorKey : null,
    reason: failure,
    text: textState,
    sealedAt: steps[last].at,
    history: steps,
  };
}

function hasAuth(client: CanopiClient): boolean {
  try {
    client.requireAuth();
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetch a post's record, Canopi's published keys and the post's text, and check them here.
 * Signed in or not: a post you may not read answers "Post not found", as it does everywhere else.
 */
export async function verifyPost(
  client: CanopiClient,
  postId: string,
  opts: { checkpoints?: CheckpointStore | null; explorers?: string[]; fetchImpl?: typeof fetch } = {},
): Promise<VerifyResult> {
  const id = String(postId || '').trim().toLowerCase();
  if (!UUID_RE.test(id)) throw new Error('verify needs a post id (a UUID).');
  const auth = hasAuth(client);
  const [discovery, record] = await Promise.all([
    client.request<any>('/.well-known/canopi-provenance'),
    client.request<any>(`/v1/posts/${encodeURIComponent(id)}/provenance`, { auth }),
  ]);
  let text: string | null = null;
  const current = Array.isArray(record?.history) && record.history.length ? record.history[record.history.length - 1] : null;
  if (current && current.body?.action !== 'post.delete') {
    try {
      const post = await client.request<any>(`/api/messages/${encodeURIComponent(id)}`, { auth });
      if (post && typeof post.content === 'string') text = post.content;
    } catch {
      text = null; // the record still checks; the text is reported as not checked
    }
  }
  const result = checkRecord({ ...record, post: record?.post ?? id }, discovery, text);
  if (!current) return result;
  // The log (slice 4): the newest record is in a signed checkpoint, and the log is the one seen before.
  const log = await checkLog(client, current, discovery, opts.checkpoints ?? null);
  result.log = log;
  if (result.ok !== false && (log.state === 'invalid' || log.state === 'inconsistent')) {
    return { ...result, ok: false, level: 0, authorKey: null, reason: 'log', label: log.state === 'invalid' ? LABELS.log : LABELS.inconsistent };
  }
  // The witness (slice 4b): a checkpoint that holds the record is in a Bitcoin block, checked here.
  if (result.ok !== true) return result;
  const witness = await checkWitness(client, current, discovery, { explorers: opts.explorers, fetchImpl: opts.fetchImpl });
  result.witness = witness;
  if (witness.state === 'invalid') {
    return { ...result, ok: false, level: 0, authorKey: null, reason: 'witness', label: LABELS.witness };
  }
  if (witness.state === 'bitcoin' && result.level === 2) return { ...result, level: 3, label: LABELS.witnessed };
  return result;
}
