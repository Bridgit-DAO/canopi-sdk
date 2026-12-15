// @vitest-environment node
/**
 * `canopi verify` (src/provenance.ts). The records here are sealed in the test with a fresh Ed25519 key,
 * the way Canopi's server seals them (canopi.provenance v2: RFC 8785 body, sha256 id, detached EdDSA JWS,
 * salted text hash), so the CLI's checker is tested against the format and not against itself:
 *  - a sealed post, an edited post and a deleted post verify, with the history in order;
 *  - changed text, a changed body, a seal by an unpublished key and a broken history each fail, each with
 *    its own reason, whatever the API's own `valid` field says;
 *  - a post with no record reads as recorded, not signed, and is not a failure;
 *  - the request goes to the documented addresses, and a post id that is not a UUID is refused.
 */
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CanopiClient } from '../src/client';
import { canonicalize, checkRecord, contentHash, envelopeId, FIXED_SENTENCE, verifyPost } from '../src/provenance';

const BASE = 'https://api.example.test';
const POST = '11111111-1111-4111-8111-111111111111';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const jwk = publicKey.export({ format: 'jwk' }) as { x: string };
const KID = 'testkid000000001';
const DISCOVERY = { domain: 'canopi.provenance', versions: [2], issuer: BASE, sealing: true, sealKeys: [{ kid: KID, kty: 'OKP', crv: 'Ed25519', x: jwk.x, closedAt: null }] };
const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');

function seal(body: Record<string, unknown>, key: crypto.KeyObject = privateKey, kid = KID) {
  const h = b64(JSON.stringify({ alg: 'EdDSA', kid, typ: 'canopi-provenance-seal+jws', attests: { level: 1 } }));
  const sig = crypto.sign(null, Buffer.from(`${h}.${b64(canonicalize(body))}`, 'ascii'), key);
  return { id: envelopeId(body), body, proofs: [{ type: 'seal', jws: `${h}..${b64(sig)}` }] };
}

function envelope(action: string, text: string | null, previous: string | null, at: string, extra: Record<string, unknown> = {}) {
  const salt = crypto.randomBytes(32).toString('base64url');
  const body = {
    domain: 'canopi.provenance', version: 2, action,
    subject: { kind: 'post', id: POST, parent: null, previous },
    content: text === null ? null : { hash: contentHash(salt, text), mediaType: 'text/markdown', attachments: [] },
    about: { page: 'example.org/a', anchor: null },
    actor: { account: 'a1', handle: 'falstaff', kind: 'person', key: null, ...extra },
    generation: { generatedBy: null, agentId: null, operatorId: null, delegation: null, model: null, sources: [] },
    context: { community: null, audience: 'public', policy: null },
    time: { claimed: null, received: at },
    audience: BASE,
  };
  return { ...seal(body), salt, erased: false };
}

const record = (history: any[], server: Record<string, unknown> = { level: 1, valid: true, label: 'Sealed by Canopi' }) =>
  ({ post: POST, ...server, history, current: history[history.length - 1] ?? null, keys: '/.well-known/canopi-provenance' });

describe('checkRecord', () => {
  it('a sealed post verifies and its text matches', () => {
    const r = checkRecord(record([envelope('post.create', 'Hello', null, '2026-12-13T21:00:00.000Z')]), DISCOVERY, 'Hello');
    expect(r).toMatchObject({ ok: true, level: 1, label: 'Sealed by Canopi', reason: null, text: 'matches', sealedAt: '2026-12-13T21:00:00.000Z', issuer: BASE, note: FIXED_SENTENCE });
    expect(r.history).toEqual([expect.objectContaining({ action: 'post.create', by: 'falstaff', ok: true, kid: KID })]);
  });

  it('an edit by an admin and a delete verify, in order, with the role named', () => {
    const a = envelope('post.create', 'One', null, '2026-12-13T21:00:00.000Z');
    const b = envelope('post.edit', 'Two', a.id, '2026-12-13T21:01:00.000Z', { role: 'admin' });
    const c = envelope('post.delete', null, b.id, '2026-12-13T21:02:00.000Z');
    const edited = checkRecord(record([a, { ...b }]), DISCOVERY, 'Two');
    expect(edited).toMatchObject({ ok: true, text: 'matches' });
    expect(edited.history.map((h) => [h.action, h.role, h.ok])).toEqual([['post.create', null, true], ['post.edit', 'admin', true]]);
    expect(checkRecord(record([a, b, c]), DISCOVERY, null)).toMatchObject({ ok: true, text: 'deleted' });
  });

  it('changed text fails as "Changed since Canopi sealed it", even when the API says valid', () => {
    const r = checkRecord(record([envelope('post.create', 'Hello', null, '2026-12-13T21:00:00.000Z')]), DISCOVERY, 'Hello!');
    expect(r).toMatchObject({ ok: false, level: 0, label: 'Changed since Canopi sealed it', reason: 'content', text: 'does_not_match', server: { valid: true } });
  });

  it('a changed body fails on its id; a re-made id fails on the seal', () => {
    const e = envelope('post.create', 'Hello', null, '2026-12-13T21:00:00.000Z');
    const body = { ...e.body, actor: { ...(e.body.actor as object), handle: 'someone-else' } };
    expect(checkRecord(record([{ ...e, body }]), DISCOVERY, 'Hello')).toMatchObject({ ok: false, reason: 'id', label: 'Record does not verify' });
    expect(checkRecord(record([{ ...e, body, id: envelopeId(body) }]), DISCOVERY, 'Hello')).toMatchObject({ ok: false, reason: 'seal', label: 'Seal does not verify' });
  });

  it('a seal by a key Canopi does not publish fails', () => {
    const other = crypto.generateKeyPairSync('ed25519').privateKey;
    const e = envelope('post.create', 'Hello', null, '2026-12-13T21:00:00.000Z');
    expect(checkRecord(record([{ ...e, ...seal(e.body, other) }]), DISCOVERY, 'Hello')).toMatchObject({ ok: false, reason: 'seal' });
    expect(checkRecord(record([{ ...e, ...seal(e.body, other, 'unknownkid') }]), DISCOVERY, 'Hello')).toMatchObject({ ok: false, reason: 'seal' });
  });

  it('a history with a record left out, or about another post, fails as broken', () => {
    const a = envelope('post.create', 'One', null, '2026-12-13T21:00:00.000Z');
    const b = envelope('post.edit', 'Two', a.id, '2026-12-13T21:01:00.000Z');
    const c = envelope('post.edit', 'Three', b.id, '2026-12-13T21:02:00.000Z');
    expect(checkRecord(record([a, c]), DISCOVERY, 'Three')).toMatchObject({ ok: false, reason: 'chain', label: 'Record history is broken' });
    expect(checkRecord({ ...record([a]), post: '22222222-2222-4222-8222-222222222222' }, DISCOVERY, 'One')).toMatchObject({ ok: false, reason: 'chain' });
  });

  it('a post with no record is not a failure', () => {
    expect(checkRecord(record([], { level: 0, valid: null, label: 'Recorded, not signed' }), DISCOVERY, 'x')).toMatchObject({ ok: null, level: 0, label: 'Recorded, not signed', history: [] });
  });
});

describe('verifyPost', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('reads the keys, the record and the post, and checks them', async () => {
    const e = envelope('post.create', 'Hello', null, '2026-12-13T21:00:00.000Z');
    const calls: string[] = [];
    const fetchImpl = (async (input: any) => {
      const url = new URL(String(input));
      calls.push(url.pathname);
      if (url.pathname === '/.well-known/canopi-provenance') return json(200, DISCOVERY);
      if (url.pathname === `/v1/posts/${POST}/provenance`) return json(200, record([e]));
      if (url.pathname === `/api/messages/${POST}`) return json(200, { id: POST, content: 'Hello' });
      return json(404, { error: 'Not found' });
    }) as typeof fetch;
    const client = new CanopiClient({ baseUrl: BASE } as any, { fetchImpl });
    expect(await verifyPost(client, POST.toUpperCase())).toMatchObject({ post: POST, ok: true, text: 'matches' });
    expect(calls.sort()).toEqual(['/.well-known/canopi-provenance', `/api/messages/${POST}`, `/v1/posts/${POST}/provenance`]);
  });

  it('refuses an id that is not a UUID, before any request', async () => {
    const client = new CanopiClient({ baseUrl: BASE } as any, { fetchImpl: (async () => { throw new Error('no request expected'); }) as any });
    await expect(verifyPost(client, '../../etc')).rejects.toThrow(/post id/);
  });
});
