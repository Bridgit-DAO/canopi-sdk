// @vitest-environment node
/**
 * `canopi verify`, the log part (cli/src/provenanceLog.ts, provenance slice 4). Checkpoints and proofs are
 * made here with a separate writing of the format (test/helpers/logTree.ts) and a fresh seal key, so the CLI's checker
 * is tested against the format and not against itself:
 *  - a record in a signed checkpoint reads "included", and the checkpoint is remembered;
 *  - the next verify checks that the newer checkpoint extends the remembered one;
 *  - a log with a dropped entry, a wrong proof, a checkpoint signed as a post seal or by an unknown key
 *    each fail the whole verify;
 *  - a record waiting for the next hour reads "pending" and is not a failure.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { CanopiClient } from '../src/client';
import { canonicalize, contentHash, envelopeId, verifyPost } from '../src/provenance';
import { checkLog, fileCheckpointStore, memoryCheckpointStore, verifyConsistency, verifyInclusion } from '../src/provenanceLog';


import * as tree from './helpers/logTree';

const BASE = 'https://api.example.test';
const POST = '11111111-1111-4111-8111-111111111111';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const KID = 'testkid000000001';
const DISCOVERY = { domain: 'canopi.provenance', versions: [2], issuer: BASE, sealing: true, sealKeys: [{ kid: KID, kty: 'OKP', crv: 'Ed25519', x: (publicKey.export({ format: 'jwk' }) as any).x, closedAt: null }] };
const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');

function sealedEnvelope(text: string) {
  const salt = crypto.randomBytes(32).toString('base64url');
  const body = {
    domain: 'canopi.provenance', version: 2, action: 'post.create',
    subject: { kind: 'post', id: POST, parent: null, previous: null },
    content: { hash: contentHash(salt, text), mediaType: 'text/markdown', attachments: [] },
    about: { page: 'example.org/a', anchor: null },
    actor: { account: 'a1', handle: 'falstaff', kind: 'person', key: null },
    generation: { generatedBy: null, agentId: null, operatorId: null, delegation: null, model: null, sources: [] },
    context: { community: null, audience: 'public', policy: null },
    time: { claimed: null, received: '2026-12-20T18:00:00.000Z' },
    audience: BASE,
  };
  const h = b64(JSON.stringify({ alg: 'EdDSA', kid: KID, typ: 'canopi-provenance-seal+jws', attests: { level: 1 } }));
  const sig = crypto.sign(null, Buffer.from(`${h}.${b64(canonicalize(body))}`, 'ascii'), privateKey);
  return { id: envelopeId(body), body, proofs: [{ type: 'seal', jws: `${h}..${b64(sig)}` }], salt, erased: false };
}

const otherIds = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `sha256:${crypto.createHash('sha256').update(`${tag}${i}`).digest('hex')}`);

/** A log of `ids` with checkpoints at the given sizes, served the way routes/provenanceLog.js serves it. */
function makeLog(ids: string[], sizes: number[], key = privateKey, kid = KID) {
  const leaves = ids.map(tree.leaf);
  const cps = new Map<number, any>();
  for (const n of sizes) {
    cps.set(n, { ...tree.signCheckpoint({ log: BASE, treeSize: n, root: tree.treeHash(leaves, 0, n), issuedAt: '2026-12-20T19:03:00.000Z' }, key, kid), witness: { type: 'opentimestamps', status: 'pending', ots: `/v1/provenance/log/checkpoints/${n}/ots` } });
  }
  return {
    leaves,
    cps,
    proof(id: string, size: number) {
      const index = ids.indexOf(id);
      return { envelope: id, index, leaf: tree.leaf(id).toString('hex'), treeSize: size, path: tree.inclusionPath(leaves, index, size), checkpoint: cps.get(size) };
    },
    consistency(from: number, to: number) {
      return { from, to, path: tree.consistencyPath(leaves, from, to) };
    },
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function clientFor(e: any, logPart: any, consistency: (from: number, to: number) => any = () => ({ path: [] })) {
  const fetchImpl = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname === '/.well-known/canopi-provenance') return json(200, DISCOVERY);
    if (url.pathname === `/v1/posts/${POST}/provenance`) {
      const current = { ...e, log: logPart };
      return json(200, { post: POST, level: 1, valid: true, label: 'Sealed by Canopi', history: [current], current });
    }
    if (url.pathname === `/api/messages/${POST}`) return json(200, { id: POST, content: 'Hello log' });
    if (url.pathname === '/v1/provenance/log/consistency') return json(200, consistency(Number(url.searchParams.get('from')), Number(url.searchParams.get('to'))));
    return json(404, { error: 'Not found' });
  }) as typeof fetch;
  return new CanopiClient({ baseUrl: BASE } as any, { fetchImpl });
}

describe('canopi verify: the log', () => {
  it('the checker agrees with a separate tree builder on every proof up to 20 leaves', () => {
    const ids = otherIds(20, 'x');
    const leaves = ids.map(tree.leaf);
    for (let n = 1; n <= 20; n += 1) {
      const root = tree.treeHash(leaves, 0, n).toString('hex');
      for (let m = 0; m < n; m += 1) {
        expect(verifyInclusion({ leaf: leaves[m], index: m, treeSize: n, path: tree.inclusionPath(leaves, m, n), root })).toBe(true);
      }
      for (let m = 1; m <= n; m += 1) {
        const path = tree.consistencyPath(leaves, m, n);
        expect(verifyConsistency({ first: m, second: n, firstRoot: tree.treeHash(leaves, 0, m).toString('hex'), secondRoot: root, path })).toBe(true);
      }
    }
  });

  it('a record in a signed checkpoint is "included", remembered, and the next checkpoint must extend it', async () => {
    const e = sealedEnvelope('Hello log');
    const ids = [...otherIds(5, 'a'), e.id, ...otherIds(6, 'b')];
    const lg = makeLog(ids, [7, 12]);
    const store = memoryCheckpointStore();
    const first = await verifyPost(clientFor(e, lg.proof(e.id, 7)), POST, { checkpoints: store });
    expect(first).toMatchObject({ ok: true, level: 1, text: 'matches', log: { state: 'included', index: 5, treeSize: 7, consistency: 'first_seen', witness: 'pending' } });
    expect(store.get(BASE)).toMatchObject({ treeSize: 7 });

    const second = await verifyPost(clientFor(e, lg.proof(e.id, 12), (f, t) => lg.consistency(f, t)), POST, { checkpoints: store });
    expect(second).toMatchObject({ ok: true, log: { state: 'included', treeSize: 12, consistency: 'checked' } });
    expect(store.get(BASE)).toMatchObject({ treeSize: 12 });
  });

  it('a log that dropped an entry after the remembered checkpoint fails the whole verify', async () => {
    const e = sealedEnvelope('Hello log');
    const ids = [...otherIds(5, 'a'), e.id, ...otherIds(6, 'b')];
    const honest = makeLog(ids, [7]);
    const store = memoryCheckpointStore();
    await verifyPost(clientFor(e, honest.proof(e.id, 7)), POST, { checkpoints: store });
    const forked = makeLog([...ids.slice(0, 2), ...ids.slice(3)], [11]); // entry 2 dropped
    const r = await verifyPost(clientFor(e, forked.proof(e.id, 11), (f, t) => forked.consistency(f, t)), POST, { checkpoints: store });
    expect(r).toMatchObject({ ok: false, level: 0, reason: 'log', label: 'Log does not match the one seen before', log: { state: 'inconsistent' } });
    expect(store.get(BASE)).toMatchObject({ treeSize: 7 }); // the honest one stays remembered
  });

  it('a wrong inclusion path, a seal typ on a checkpoint, or an unknown key reads "invalid"', async () => {
    const e = sealedEnvelope('Hello log');
    const ids = [...otherIds(3, 'a'), e.id];
    const lg = makeLog(ids, [4]);
    const bad = { ...lg.proof(e.id, 4), index: 2 };
    expect((await verifyPost(clientFor(e, bad), POST)).log).toMatchObject({ state: 'invalid' });
    expect(await verifyPost(clientFor(e, bad), POST)).toMatchObject({ ok: false, label: 'Log proof does not verify' });

    const proof = lg.proof(e.id, 4);
    const body = proof.checkpoint.body;
    const h = b64(JSON.stringify({ alg: 'EdDSA', kid: KID, typ: 'canopi-provenance-seal+jws' }));
    const sig = crypto.sign(null, Buffer.from(`${h}.${b64(canonicalize(body))}`, 'ascii'), privateKey);
    const asSeal = { ...proof, checkpoint: { ...proof.checkpoint, proofs: [{ type: 'seal', jws: `${h}..${b64(sig)}` }] } };
    expect((await checkLog(clientFor(e, null), { ...e, log: asSeal }, DISCOVERY, null)).state).toBe('invalid');

    const stranger = crypto.generateKeyPairSync('ed25519').privateKey;
    const forged = makeLog(ids, [4], stranger, KID);
    expect((await checkLog(clientFor(e, null), { ...e, log: forged.proof(e.id, 4) }, DISCOVERY, null)).state).toBe('invalid');
  });

  it('a record waiting for the next hour is "pending", and a server with no log is "not_logged"; neither fails', async () => {
    const e = sealedEnvelope('Hello log');
    expect(await verifyPost(clientFor(e, { envelope: e.id, index: 9, pending: true }), POST)).toMatchObject({ ok: true, log: { state: 'pending', index: 9 } });
    expect(await verifyPost(clientFor(e, null), POST)).toMatchObject({ ok: true, log: { state: 'not_logged' } });
  });

  it('remembers checkpoints in a file, per issuer', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopi-cp-'));
    const store = fileCheckpointStore(path.join(dir, 'sub', 'checkpoints.json'));
    expect(store.get(BASE)).toBeNull();
    store.set(BASE, { treeSize: 3, root: 'ab'.repeat(32), id: `sha256:${'cd'.repeat(32)}`, seenAt: 'now' });
    expect(fileCheckpointStore(path.join(dir, 'sub', 'checkpoints.json')).get(BASE)).toMatchObject({ treeSize: 3 });
    expect(store.get('https://other.example')).toBeNull();
  });
});
