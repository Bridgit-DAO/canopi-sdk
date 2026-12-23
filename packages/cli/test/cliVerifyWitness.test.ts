// @vitest-environment node
/**
 * `canopi verify`, the witness part (cli/src/provenanceWitness.ts, provenance slice 4b). The CLI checks the
 * Bitcoin timestamp itself: checkpoint signature, inclusion proof, the .ots file for the checkpoint id, and
 * the block header from every explorer.
 *  - an author-signed post in a checkpoint confirmed in Bitcoin reads level 3 "Witnessed";
 *  - a post Canopi only sealed stays level 1, with the witness reported;
 *  - an .ots file for another checkpoint, or a block whose Merkle root differs, fails the verify;
 *  - explorers that are down or disagree leave the witness "not_checked", never "Witnessed";
 *  - Canopi's real staging checkpoint 8 (.ots upgraded on 2026-12-21) reads blocks 980983 and 981000.
 */
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CanopiClient } from '../src/client';
import { AUTHOR_TYP, canonicalize, contentHash, envelopeId, signingKeyId, verifyPost } from '../src/provenance';
import { blockAt, otsBitcoinAttestations, readBlockHeader } from '../src/provenanceWitness';

import * as tree from './helpers/logTree';
import STG8 from './fixtures-ots-staging-8.json';

const BASE = 'https://api.example.test';
const POST = '22222222-2222-4222-8222-222222222222';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const KID = 'testkid000000002';
const DISCOVERY = { domain: 'canopi.provenance', versions: [2], issuer: BASE, sealing: true, sealKeys: [{ kid: KID, kty: 'OKP', crv: 'Ed25519', x: (publicKey.export({ format: 'jwk' }) as any).x, closedAt: null }] };
const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');
const TEXT = 'Hello witness';
const EXPLORERS = ['https://blockstream.info/api', 'https://mempool.space/api'];

function envelope({ signed }: { signed: boolean }) {
  const salt = crypto.randomBytes(32).toString('base64url');
  const author = crypto.generateKeyPairSync('ed25519');
  const ax = (author.publicKey.export({ format: 'jwk' }) as any).x as string;
  const authorKey = signingKeyId(ax) as string;
  const body = {
    domain: 'canopi.provenance', version: 2, action: 'post.create',
    subject: { kind: 'post', id: POST, parent: null, previous: null },
    content: { hash: contentHash(salt, TEXT), mediaType: 'text/markdown', attachments: [] },
    about: { page: 'example.org/a', anchor: null },
    actor: { account: 'a1', handle: 'falstaff', kind: 'person', key: signed ? authorKey : null },
    generation: { generatedBy: null, agentId: null, operatorId: null, delegation: null, model: null, sources: [] },
    context: { community: null, audience: 'public', policy: null },
    time: { claimed: null, received: '2026-12-20T18:00:00.000Z' },
    audience: BASE,
  };
  const input = (h: string) => Buffer.from(`${h}.${b64(canonicalize(body))}`, 'ascii');
  const proofs: any[] = [];
  if (signed) {
    const ah = b64(JSON.stringify({ alg: 'EdDSA', kid: authorKey, typ: AUTHOR_TYP }));
    proofs.push({ type: 'author', key: authorKey, publicKey: ax, jws: `${ah}..${b64(crypto.sign(null, input(ah), author.privateKey))}` });
  }
  const sh = b64(JSON.stringify({ alg: 'EdDSA', kid: KID, typ: 'canopi-provenance-seal+jws', attests: signed ? { level: 2, authorKeyActive: true } : { level: 1 } }));
  proofs.push({ type: 'seal', jws: `${sh}..${b64(crypto.sign(null, input(sh), privateKey))}` });
  return { id: envelopeId(body), body, proofs, salt, erased: false };
}

/** A log holding `e` at index 2 of 4, one checkpoint, confirmed in Bitcoin block 900010. */
function witnessedLog(e: { id: string }) {
  const ids = [`sha256:${'1'.repeat(64)}`, `sha256:${'2'.repeat(64)}`, e.id, `sha256:${'3'.repeat(64)}`];
  const leaves = ids.map(tree.leaf);
  const signed = tree.signCheckpoint({ log: BASE, treeSize: 4, root: tree.treeHash(leaves), issuedAt: '2026-12-20T19:03:00.000Z' }, privateKey, KID);
  const round = tree.bitcoinRound(signed.id, 900010);
  const checkpoint = { ...signed, witness: { type: 'opentimestamps', status: 'bitcoin', bitcoinHeight: 900010, ots: '/v1/provenance/log/checkpoints/4/ots' } };
  const proof = { envelope: e.id, index: 2, leaf: tree.leaf(e.id).toString('hex'), treeSize: 4, path: tree.inclusionPath(leaves, 2, 4), checkpoint };
  return { proof, round, ots: Promise.resolve(round.file) };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function clientFor(e: any, current: Record<string, unknown>, ots: Buffer | null, level: number) {
  const fetchImpl = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname === '/.well-known/canopi-provenance') return json(200, DISCOVERY);
    if (url.pathname === `/v1/posts/${POST}/provenance`) {
      const cur = { ...e, ...current };
      return json(200, { post: POST, level, valid: true, history: [cur], current: cur });
    }
    if (url.pathname === `/api/messages/${POST}`) return json(200, { id: POST, content: TEXT });
    if (url.pathname === '/v1/provenance/log/checkpoints/4/ots' && ots) return new Response(ots, { status: 200 });
    return json(404, { error: 'Not found' });
  }) as typeof fetch;
  return new CanopiClient({ baseUrl: BASE } as any, { fetchImpl });
}

describe('canopi verify: the Bitcoin witness', () => {
  it('reads the real staging checkpoint 8: Bitcoin blocks 980983 and 981000, matching their headers', async () => {
    const file = Buffer.from(STG8.ots, 'hex');
    const at = otsBitcoinAttestations(file, STG8.checkpointId.slice(7))!;
    expect(at.map((a) => a.height)).toEqual([980983, 980983, 981000]);
    expect(otsBitcoinAttestations(file, '00'.repeat(32))).toBeNull(); // a file for another checkpoint
    const headers = STG8.headers as Record<string, { hash: string; header: string }>;
    const h = readBlockHeader(headers['980983'].header)!;
    expect(h).toEqual({ hash: headers['980983'].hash, merkleRoot: at[0].commitment, time: '2026-12-20T21:32:39.000Z' });
    expect(readBlockHeader(headers['981000'].header)!.merkleRoot).toBe(at[2].commitment);
    const served = (async (url: string) => {
      const m = /block-height\/(\d+)$/.exec(url);
      if (m) return new Response(headers[m[1]].hash);
      const k = Object.keys(headers).find((x) => url.includes(headers[x].hash));
      return k ? new Response(headers[k].header) : new Response('', { status: 404 });
    }) as typeof fetch;
    expect(await blockAt(980983, EXPLORERS, served)).toMatchObject({ hash: headers['980983'].hash, merkleRoot: at[0].commitment });
  });

  it('an author-signed post in a checkpoint confirmed in Bitcoin reads level 3 "Witnessed"', async () => {
    const e = envelope({ signed: true });
    const w = witnessedLog(e);
    const fetchImpl = w.round.fetchImpl();
    const r = await verifyPost(clientFor(e, { log: w.proof, witnessed: w.proof }, await w.ots, 3), POST, { explorers: EXPLORERS, fetchImpl });
    expect(r).toMatchObject({ ok: true, level: 3, label: 'Witnessed', text: 'matches', witness: { state: 'bitcoin', height: 900010, block: w.round.blockHash, treeSize: 4 } });
    expect(fetchImpl.calls).toEqual(expect.arrayContaining(['https://blockstream.info/api/block-height/900010', 'https://mempool.space/api/block-height/900010']));
  });

  it('a post Canopi only sealed stays level 1, with the witness reported', async () => {
    const e = envelope({ signed: false });
    const w = witnessedLog(e);
    const r = await verifyPost(clientFor(e, { log: w.proof, witnessed: w.proof }, await w.ots, 1), POST, { explorers: EXPLORERS, fetchImpl: w.round.fetchImpl() });
    expect(r).toMatchObject({ ok: true, level: 1, label: 'Sealed by Canopi', witness: { state: 'bitcoin', height: 900010 } });
  });

  it('an .ots file for another checkpoint, or a block with another Merkle root, fails the verify', async () => {
    const e = envelope({ signed: true });
    const w = witnessedLog(e);
    const other = witnessedLog(envelope({ signed: true }));
    const wrongFile = await verifyPost(clientFor(e, { log: w.proof, witnessed: w.proof }, await other.ots, 3), POST, { explorers: EXPLORERS, fetchImpl: w.round.fetchImpl() });
    expect(wrongFile).toMatchObject({ ok: false, level: 0, reason: 'witness', label: 'Bitcoin timestamp does not verify', witness: { state: 'invalid' } });

    // The explorers serve block 900010 from another round: a real-looking header, but not this commitment.
    const wrongBlock = await verifyPost(clientFor(e, { log: w.proof, witnessed: w.proof }, await w.ots, 3), POST, { explorers: EXPLORERS, fetchImpl: other.round.fetchImpl() });
    expect(wrongBlock).toMatchObject({ ok: false, reason: 'witness', witness: { state: 'invalid' } });
  });

  it('explorers that are down, lie about the hash, or are turned off leave it "not_checked": level 2, never "Witnessed"', async () => {
    const e = envelope({ signed: true });
    const w = witnessedLog(e);
    const client = () => clientFor(e, { log: w.proof, witnessed: w.proof }, null, 3);
    const ots = await w.ots;
    const withOts = clientFor(e, { log: w.proof, witnessed: w.proof }, ots, 3);
    const down = (async () => { throw new Error('offline'); }) as typeof fetch;
    expect(await verifyPost(withOts, POST, { explorers: EXPLORERS, fetchImpl: down })).toMatchObject({ ok: true, level: 2, witness: { state: 'not_checked' } });
    expect(await verifyPost(withOts, POST, { explorers: EXPLORERS, fetchImpl: w.round.fetchImpl({ lie: true }) })).toMatchObject({ ok: true, level: 2, witness: { state: 'not_checked' } });
    expect(await verifyPost(withOts, POST, { explorers: [] })).toMatchObject({ ok: true, level: 2, witness: { state: 'not_checked' } });
    expect(await verifyPost(client(), POST, { explorers: EXPLORERS, fetchImpl: w.round.fetchImpl() })).toMatchObject({ ok: true, level: 2, witness: { state: 'not_checked' } }); // no .ots served
    // Not in Bitcoin yet: "waiting", and nothing is fetched from an explorer.
    const pendingProof = { ...w.proof, checkpoint: { ...w.proof.checkpoint, witness: { ...w.proof.checkpoint.witness, status: 'pending', bitcoinHeight: null } } };
    const calls = w.round.fetchImpl();
    expect(await verifyPost(clientFor(e, { log: pendingProof }, ots, 2), POST, { explorers: EXPLORERS, fetchImpl: calls })).toMatchObject({ ok: true, level: 2, witness: { state: 'waiting' } });
    expect(calls.calls).toEqual([]);
  });
});
