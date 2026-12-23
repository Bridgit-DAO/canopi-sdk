/**
 * `canopi verify`, the log part (provenance slice 4): is the post's newest record in Canopi's public log,
 * and is that log the same log this machine saw before?
 *
 *   1. the checkpoint (tree size and root) is signed with a seal key Canopi publishes, under the checkpoint
 *      typ, and its id is the SHA-256 of its canonical body;
 *   2. the record's inclusion proof rebuilds that root from the record's id (RFC 9162 2.1.3);
 *   3. the newest checkpoint seen from this issuer is remembered on this machine, and the next one must be
 *      shown consistent with it (RFC 9162 2.1.4). A log that dropped or reordered an entry fails here.
 *
 * The checkpoint's OpenTimestamps state is reported as Canopi gives it ("pending" until a Bitcoin block
 * holds it). The Bitcoin timestamp itself is checked in provenanceWitness.ts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CanopiClient } from './client.js';
import { canonicalize, envelopeId, PROVENANCE_DOMAIN, PROVENANCE_VERSION, type SealKey } from './provenance.js';

export const CHECKPOINT_TYP = 'canopi-provenance-checkpoint+jws';
const HEX32 = /^[0-9a-f]{64}$/;

const sha = (...parts: Buffer[]): Buffer => {
  const h = crypto.createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest();
};
export const leafHash = (id: string): Buffer => sha(Buffer.from([0]), Buffer.from(String(id).slice(7), 'hex'));
const nodeHash = (l: Buffer, r: Buffer): Buffer => sha(Buffer.from([1]), l, r);
const toBuf = (h: unknown): Buffer | null => (typeof h === 'string' && HEX32.test(h) ? Buffer.from(h, 'hex') : null);

export function verifyInclusion(o: { leaf: Buffer; index: number; treeSize: number; path: unknown; root: unknown }): boolean {
  const root = toBuf(o.root);
  const p = Array.isArray(o.path) ? o.path.map(toBuf) : null;
  if (!root || !p || p.some((x) => !x) || !Number.isInteger(o.index) || !Number.isInteger(o.treeSize) || o.index < 0 || o.index >= o.treeSize) return false;
  let fn = o.index;
  let sn = o.treeSize - 1;
  let r = o.leaf;
  for (const x of p as Buffer[]) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = nodeHash(x, r);
      if (fn % 2 === 0) while (fn % 2 === 0 && fn !== 0) { fn = Math.floor(fn / 2); sn = Math.floor(sn / 2); }
    } else {
      r = nodeHash(r, x);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  return sn === 0 && r.equals(root);
}

export function verifyConsistency(o: { first: number; second: number; firstRoot: unknown; secondRoot: unknown; path: unknown }): boolean {
  const r1 = toBuf(o.firstRoot);
  const r2 = toBuf(o.secondRoot);
  let p = Array.isArray(o.path) ? o.path.map(toBuf) : null;
  if (!r1 || !r2 || !p || p.some((x) => !x) || !Number.isInteger(o.first) || !Number.isInteger(o.second) || o.first < 1 || o.first > o.second) return false;
  if (o.first === o.second) return p.length === 0 && r1.equals(r2);
  if (p.length === 0) return false;
  if ((o.first & (o.first - 1)) === 0) p = [r1, ...p];
  let fn = o.first - 1;
  let sn = o.second - 1;
  while (fn % 2 === 1) { fn = Math.floor(fn / 2); sn = Math.floor(sn / 2); }
  let fr = p[0] as Buffer;
  let sr = p[0] as Buffer;
  for (const c of p.slice(1) as Buffer[]) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      fr = nodeHash(c, fr);
      sr = nodeHash(c, sr);
      if (fn % 2 === 0) while (fn % 2 === 0 && fn !== 0) { fn = Math.floor(fn / 2); sn = Math.floor(sn / 2); }
    } else {
      sr = nodeHash(sr, c);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  return sn === 0 && fr.equals(r1) && sr.equals(r2);
}

/** A checkpoint signed by a published seal key under the checkpoint typ. */
export function verifyCheckpoint(cp: any, keys: SealKey[]): boolean {
  const b = cp?.body;
  if (!b || b.domain !== PROVENANCE_DOMAIN || b.version !== PROVENANCE_VERSION || b.kind !== 'log.checkpoint' || !Number.isInteger(b.treeSize) || !HEX32.test(String(b.root))) return false;
  let id: string;
  try {
    id = envelopeId(b);
  } catch {
    return false;
  }
  if (cp.id !== id || !Array.isArray(cp.proofs)) return false;
  for (const proof of cp.proofs) {
    const m = /^([A-Za-z0-9_-]+)\.\.([A-Za-z0-9_-]+)$/.exec(String(proof?.jws ?? ''));
    if (!m) continue;
    let header: any;
    try {
      header = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
    } catch {
      continue;
    }
    if (header?.alg !== 'EdDSA' || header?.typ !== CHECKPOINT_TYP) continue;
    const jwk = keys.find((k) => k && k.kid === header.kid && k.kty === 'OKP' && k.crv === 'Ed25519');
    if (!jwk) continue;
    try {
      const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, format: 'jwk' });
      const input = Buffer.from(`${m[1]}.${Buffer.from(canonicalize(b)).toString('base64url')}`, 'ascii');
      if (crypto.verify(null, input, key, Buffer.from(m[2], 'base64url'))) return true;
    } catch {
      // try the next proof
    }
  }
  return false;
}

export type Remembered = { treeSize: number; root: string; id: string; seenAt: string };
export type CheckpointStore = {
  get(issuer: string): Remembered | null;
  set(issuer: string, cp: Remembered): void;
};

/** The newest checkpoint seen per issuer, in checkpoints.json beside the CLI config (or CANOPI_CHECKPOINTS_FILE). */
export function fileCheckpointStore(file: string): CheckpointStore {
  const read = (): Record<string, Remembered> => {
    try {
      const v = JSON.parse(fs.readFileSync(file, 'utf8'));
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  return {
    get: (issuer) => read()[issuer] ?? null,
    set: (issuer, cp) => {
      const all = read();
      all[issuer] = cp;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600 });
    },
  };
}

export function memoryCheckpointStore(): CheckpointStore {
  const all: Record<string, Remembered> = {};
  return { get: (i) => all[i] ?? null, set: (i, cp) => { all[i] = cp; } };
}

export type LogCheck = {
  /**
   * included: the record is in a signed checkpoint and the proof rebuilds its root.
   * pending: the record is waiting for the next hourly checkpoint.
   * not_logged: Canopi gives no log position (a log that started after the post, or none yet).
   * invalid: the checkpoint's signature or the inclusion proof does not verify.
   * inconsistent: this checkpoint is not an extension of one seen before from the same issuer.
   */
  state: 'included' | 'pending' | 'not_logged' | 'invalid' | 'inconsistent';
  index: number | null;
  treeSize: number | null;
  checkpoint: string | null;
  /** 'checked' against the remembered checkpoint, 'first_seen' when there was none to check against. */
  consistency: 'checked' | 'first_seen' | 'not_checked';
  /** OpenTimestamps state as Canopi reports it: none, pending, bitcoin or failed. */
  witness: string | null;
  ots: string | null;
};

/**
 * Check the newest record's log proof (`current.log` in the record) and the checkpoint's consistency with
 * the one remembered for this issuer. Remembers the newer of the two when both check.
 */
export async function checkLog(client: CanopiClient, current: any, discovery: any, store: CheckpointStore | null): Promise<LogCheck> {
  const keys: SealKey[] = Array.isArray(discovery?.sealKeys) ? discovery.sealKeys : [];
  const issuer = typeof discovery?.issuer === 'string' ? discovery.issuer : '';
  const proof = current?.log;
  const out: LogCheck = { state: 'not_logged', index: null, treeSize: null, checkpoint: null, consistency: 'not_checked', witness: null, ots: null };
  if (!proof || typeof proof !== 'object') return out;
  out.index = Number.isInteger(proof.index) ? proof.index : null;
  if (proof.pending || !proof.checkpoint) return { ...out, state: 'pending' };
  const cp = proof.checkpoint;
  out.treeSize = Number.isInteger(cp?.body?.treeSize) ? cp.body.treeSize : null;
  out.checkpoint = typeof cp?.id === 'string' ? cp.id : null;
  out.witness = typeof cp?.witness?.status === 'string' ? cp.witness.status : null;
  out.ots = typeof cp?.witness?.ots === 'string' ? cp.witness.ots : null;
  const id = String(current?.id ?? '');
  if (!/^sha256:[0-9a-f]{64}$/.test(id) || !verifyCheckpoint(cp, keys) || proof.treeSize !== cp.body.treeSize) return { ...out, state: 'invalid' };
  if (!verifyInclusion({ leaf: leafHash(id), index: proof.index, treeSize: cp.body.treeSize, path: proof.path, root: cp.body.root })) return { ...out, state: 'invalid' };

  const seen = store && issuer ? store.get(issuer) : null;
  const now: Remembered = { treeSize: cp.body.treeSize, root: cp.body.root, id: cp.id, seenAt: new Date().toISOString() };
  if (!seen) {
    if (store && issuer) store.set(issuer, now);
    return { ...out, state: 'included', consistency: 'first_seen' };
  }
  let consistent: boolean;
  if (seen.treeSize === now.treeSize) {
    consistent = seen.root === now.root;
  } else {
    const [small, big] = seen.treeSize < now.treeSize ? [seen, now] : [now, seen];
    try {
      const c = await client.request<any>(`/v1/provenance/log/consistency?from=${small.treeSize}&to=${big.treeSize}`);
      consistent = verifyConsistency({ first: small.treeSize, second: big.treeSize, firstRoot: small.root, secondRoot: big.root, path: c?.path });
    } catch {
      consistent = false;
    }
  }
  if (!consistent) return { ...out, state: 'inconsistent', consistency: 'checked' };
  if (store && issuer && now.treeSize > seen.treeSize) store.set(issuer, now);
  return { ...out, state: 'included', consistency: 'checked' };
}
