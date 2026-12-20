// @vitest-environment node
/**
 * Author signing in the CLI (src/signing.ts, `canopi keys`, `--sign`). Records are built and sealed in the
 * test the way Canopi's server does it (canopi.provenance v2), with Node's crypto and not the CLI's own
 * signer on the checking side, so the CLI is tested against the format and not against itself:
 *  - a key file is 0600, is never overwritten, and its id is ed25519:<sha256 of the raw public key>;
 *  - registration sends the public half and a proof that verifies;
 *  - a post the CLI signed and Canopi sealed reads "Signed by the author" (level 2); a swapped, dropped or
 *    added author proof fails as "Author signature does not verify";
 *  - the CLI refuses to sign a body that is not about the post it is sending, and then sends nothing signed.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { AUTHOR_TYP, canonicalize, checkRecord, contentHash, envelopeId, signDetached, signingKeyId } from '../src/provenance';
import { checkPreparedBody, KEY_TYP, loadSigningKey, registerSigningKey, signedPost, signingKeygen } from '../src/signing';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopi-signing-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const BASE = 'https://api.example.test';
const POST = '22222222-2222-4222-8222-222222222222';
const TEXT = 'Signed from the CLI ✓';
const sealPair = crypto.generateKeyPairSync('ed25519');
const KID = 'testkid000000001';
const DISCOVERY = { domain: 'canopi.provenance', versions: [2], issuer: BASE, sealing: true, sealKeys: [{ kid: KID, kty: 'OKP', crv: 'Ed25519', x: (sealPair.publicKey.export({ format: 'jwk' }) as { x: string }).x, closedAt: null }] };
const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/** Verify a detached EdDSA JWS with Node only. */
function verifyDetached(body: unknown, jws: string, x: string) {
  const [h, mid, s] = jws.split('.');
  expect(mid).toBe('');
  const pub = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
  return { ok: crypto.verify(null, Buffer.from(`${h}.${b64(canonicalize(body))}`, 'ascii'), pub, Buffer.from(s, 'base64url')), header: JSON.parse(Buffer.from(h, 'base64url').toString()) };
}

function sealProof(body: unknown, level: 1 | 2) {
  const attests = level === 2 ? { level: 2, authorKeyActive: true } : { level: 1 };
  const h = b64(JSON.stringify({ alg: 'EdDSA', kid: KID, typ: 'canopi-provenance-seal+jws', attests }));
  const sig = crypto.sign(null, Buffer.from(`${h}.${b64(canonicalize(body))}`, 'ascii'), sealPair.privateKey);
  return { type: 'seal', jws: `${h}..${b64(sig)}` };
}

/** What the server's prepare step returns for this post and key. */
function prepare(keyId: string | null, text = TEXT, over: Record<string, unknown> = {}) {
  const salt = crypto.randomBytes(32).toString('base64url');
  const body: any = {
    domain: 'canopi.provenance', version: 2, action: 'post.create',
    subject: { kind: 'post', id: POST, parent: null, previous: null },
    content: { hash: contentHash(salt, text), mediaType: 'text/markdown', attachments: [] },
    about: { page: 'x.org/a', anchor: null },
    actor: { account: 'u1', handle: 'ada', kind: 'person', key: keyId },
    generation: { generatedBy: null, agentId: null, operatorId: null, delegation: null, model: null, sources: [] },
    context: { community: 'c', audience: 'public', policy: null },
    time: { claimed: '2026-12-19T23:59:58Z', received: '2026-12-20T00:00:00.000Z' },
    audience: BASE,
    ...over,
  };
  return { envelopeId: envelopeId(body), body, salt, key: keyId as string, token: 't', expiresAt: 'x' };
}

describe('signing keys in the CLI', () => {
  const key = signingKeygen(path.join(dir, 'k.pem'));

  it('makes a 0600 key file, refuses to overwrite it, and names the key by its public half', () => {
    expect(fs.statSync(key.keyFile).mode & 0o777).toBe(0o600);
    expect(() => signingKeygen(key.keyFile)).toThrow(/already exists/);
    const expected = `ed25519:${crypto.createHash('sha256').update(Buffer.from(key.publicKey, 'base64url')).digest('base64url')}`;
    expect(key.id).toBe(expected);
    expect(signingKeyId(key.publicKey)).toBe(expected);
    expect(loadSigningKey(key.keyFile).id).toBe(key.id);
    expect(fs.readFileSync(key.keyFile, 'utf8')).toMatch(/BEGIN PRIVATE KEY/);
  });

  it('registers with a proof that verifies, and sends only the public half', async () => {
    const calls: any[] = [];
    const account = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const client: any = {
      request: async (p: string, opts: any = {}) => {
        calls.push({ p, opts });
        return opts.method === 'POST' ? { created: true, key: { status: 'open' } } : { account, audience: BASE, keys: [] };
      },
    };
    await registerSigningKey(client, key, 'laptop');
    const sent = calls[1].opts.body;
    expect(sent.publicKey).toBe(key.publicKey);
    expect(JSON.stringify(sent)).not.toMatch(/PRIVATE|"d":/);
    const body = { domain: 'canopi.provenance', version: 2, action: 'key.register', key: key.id, account, audience: BASE, time: sent.time };
    const v = verifyDetached(body, sent.proof, key.publicKey);
    expect(v.ok).toBe(true);
    expect(v.header).toMatchObject({ alg: 'EdDSA', kid: key.id, typ: KEY_TYP });
  });

  it('a post the CLI signed and Canopi sealed reads "Signed by the author"; a wrong author proof fails', () => {
    const p = prepare(key.id);
    checkPreparedBody(p, key, TEXT, { parentId: null });
    const jws = signDetached(p.body, { privateKey: key.privateKey, kid: key.id, typ: AUTHOR_TYP });
    expect(verifyDetached(p.body, jws, key.publicKey)).toMatchObject({ ok: true, header: { typ: AUTHOR_TYP } });
    const authorProof = { type: 'author', alg: 'EdDSA', key: key.id, publicKey: key.publicKey, jws };
    const seal2 = sealProof(p.body, 2);
    const sealed = { id: p.envelopeId, body: p.body, proofs: [authorProof, seal2], salt: p.salt };
    expect(checkRecord({ post: POST, history: [sealed] }, DISCOVERY, TEXT)).toMatchObject({ ok: true, level: 2, label: 'Signed by the author', authorKey: key.id, text: 'matches' });

    const other = signingKeygen(path.join(dir, 'other.pem'));
    const byOther = signDetached(p.body, { privateKey: other.privateKey, kid: key.id, typ: AUTHOR_TYP });
    for (const proofs of [[{ ...authorProof, publicKey: other.publicKey, jws: byOther }, seal2], [seal2], [{ ...authorProof, jws: byOther }, seal2]]) {
      expect(checkRecord({ post: POST, history: [{ ...sealed, proofs }] }, DISCOVERY, TEXT)).toMatchObject({ ok: false, level: 0, reason: 'author', label: 'Author signature does not verify' });
    }
    // A seal-only record stays level 1 and cannot be dressed up with an author proof Canopi never checked.
    const plain = prepare(null);
    const seal1 = sealProof(plain.body, 1);
    expect(checkRecord({ post: POST, history: [{ id: plain.envelopeId, body: plain.body, proofs: [seal1], salt: plain.salt }] }, DISCOVERY, TEXT)).toMatchObject({ ok: true, level: 1, label: 'Sealed by Canopi', authorKey: null });
    const dressed = { type: 'author', key: other.id, publicKey: other.publicKey, jws: signDetached(plain.body, { privateKey: other.privateKey, kid: other.id, typ: AUTHOR_TYP }) };
    expect(checkRecord({ post: POST, history: [{ id: plain.envelopeId, body: plain.body, proofs: [dressed, seal1], salt: plain.salt }] }, DISCOVERY, TEXT)).toMatchObject({ ok: false, reason: 'author' });
  });

  it('refuses to sign a body that is not about this post, this key and this format', () => {
    const other = loadSigningKey(path.join(dir, 'other.pem'));
    const p = prepare(key.id);
    expect(() => checkPreparedBody(p, key, `${TEXT}!`)).toThrow(/not about the text/);
    expect(() => checkPreparedBody(p, other, TEXT)).toThrow(/different signing key/);
    expect(() => checkPreparedBody({ ...p, envelopeId: `sha256:${'0'.repeat(64)}` }, key, TEXT)).toThrow(/id it claims/);
    expect(() => checkPreparedBody(prepare(key.id, TEXT, { action: 'post.edit' }), key, TEXT)).toThrow(/not for a new post/);
    expect(() => checkPreparedBody(p, key, TEXT, { parentId: POST })).toThrow(/different post/);
    const wrongDomain = { ...p, body: { ...p.body, domain: 'other' } };
    wrongDomain.envelopeId = envelopeId(wrongDomain.body);
    expect(() => checkPreparedBody(wrongDomain, key, TEXT)).toThrow(/canopi.provenance/);
  });

  it('signedPost asks for the body, signs it and sends the token back; a wrong body means nothing signed is sent', async () => {
    const sent: any[] = [];
    const out = await signedPost<any>(async (signing) => {
      sent.push(signing);
      return signing.prepare ? { prepared: prepare(String(signing.key)) } : { id: POST };
    }, key, TEXT);
    expect(out).toEqual({ id: POST });
    expect(sent[0]).toMatchObject({ prepare: true, key: key.id });
    expect(sent[1].token).toBe('t');
    expect(sent[1].jws).toMatch(/^[\w-]+\.\.[\w-]+$/);

    const bad: any[] = [];
    await expect(signedPost(async (signing) => { bad.push(signing); return { prepared: prepare(key.id, 'something else') }; }, key, TEXT)).rejects.toThrow(/Not signing/);
    expect(bad).toHaveLength(1);
    await expect(signedPost(async () => ({ id: POST }), key, TEXT)).rejects.toThrow(/did not return a record to sign/);
  });
});
