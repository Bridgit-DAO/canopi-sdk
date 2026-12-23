/**
 * A small, separate writing of what Canopi's server serves for its public log (RFC 9162 trees, signed
 * checkpoints) and for a checkpoint confirmed in Bitcoin (an .ots file and an 80-byte block header), so the
 * CLI's checker is tested against the format and not against itself.
 */
import crypto from 'node:crypto';
import { canonicalize, envelopeId } from '../../src/provenance';

const sha = (...parts: Buffer[]): Buffer => {
  const h = crypto.createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest();
};
const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');

export const leaf = (id: string): Buffer => sha(Buffer.from([0]), Buffer.from(id.slice(7), 'hex'));
const node = (l: Buffer, r: Buffer): Buffer => sha(Buffer.from([1]), l, r);
const split = (n: number): number => {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
};

export function treeHash(leaves: Buffer[], start = 0, end = leaves.length): Buffer {
  const n = end - start;
  if (n === 0) return sha(Buffer.alloc(0));
  if (n === 1) return leaves[start];
  const k = split(n);
  return node(treeHash(leaves, start, start + k), treeHash(leaves, start + k, end));
}

export function inclusionPath(leaves: Buffer[], m: number, n: number): string[] {
  const walk = (start: number, end: number, idx: number): Buffer[] => {
    const size = end - start;
    if (size <= 1) return [];
    const k = split(size);
    return idx < k
      ? [...walk(start, start + k, idx), treeHash(leaves, start + k, end)]
      : [...walk(start + k, end, idx - k), treeHash(leaves, start, start + k)];
  };
  return walk(0, n, m).map((b) => b.toString('hex'));
}

export function consistencyPath(leaves: Buffer[], m: number, n: number): string[] {
  const sub = (start: number, end: number, mm: number, complete: boolean): Buffer[] => {
    const size = end - start;
    if (mm === size) return complete ? [] : [treeHash(leaves, start, end)];
    const k = split(size);
    return mm <= k
      ? [...sub(start, start + k, mm, complete), treeHash(leaves, start + k, end)]
      : [...sub(start + k, end, mm - k, false), treeHash(leaves, start, start + k)];
  };
  return sub(0, n, m, true).map((b) => b.toString('hex'));
}

export function signCheckpoint(o: { log: string; treeSize: number; root: Buffer; issuedAt: string }, privateKey: crypto.KeyObject, kid: string, typ = 'canopi-provenance-checkpoint+jws') {
  const body = { domain: 'canopi.provenance', version: 2, kind: 'log.checkpoint', log: o.log, treeSize: o.treeSize, root: o.root.toString('hex'), issuedAt: o.issuedAt };
  const h = b64(JSON.stringify({ alg: 'EdDSA', kid, typ }));
  const sig = crypto.sign(null, Buffer.from(`${h}.${b64(canonicalize(body))}`, 'ascii'), privateKey);
  return { id: envelopeId(body), body, proofs: [{ type: 'seal', alg: 'EdDSA', kid, jws: `${h}..${b64(sig)}` }] };
}

const OTS_MAGIC = '004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294';
const varuint = (n: number): Buffer => {
  const out: number[] = [];
  let v = n;
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return Buffer.from(out);
};

/**
 * An .ots file for `checkpointId` that reaches Bitcoin block `height` (append a salt, sha256, sha256, then the
 * Bitcoin attestation), the 80-byte header that block must have, and a fetch that plays the block explorers.
 */
export function bitcoinRound(checkpointId: string, height: number) {
  const digest = Buffer.from(checkpointId.slice(7), 'hex');
  const salt = crypto.randomBytes(8);
  const root = sha(sha(Buffer.concat([digest, salt])));
  const file = Buffer.concat([
    Buffer.from(OTS_MAGIC, 'hex'), Buffer.from([1, 0x08]), digest,
    Buffer.from([0xf0]), varuint(salt.length), salt, Buffer.from([0x08, 0x08]),
    Buffer.from([0x00]), Buffer.from('0588960d73d71901', 'hex'), varuint(varuint(height).length), varuint(height),
  ]);
  const header = Buffer.alloc(80);
  header.writeUInt32LE(0x20000000, 0);
  root.copy(header, 36);
  header.writeUInt32LE(1766266359, 68);
  const blockHash = sha(sha(header)).reverse().toString('hex');
  const fetchImpl = (o: { lie?: boolean } = {}) => {
    const calls: string[] = [];
    const fn = (async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      const m = /^(https:\/\/[^/]+\/api)\/(block-height\/(\d+)|block\/([0-9a-f]{64})\/header)$/.exec(url);
      if (!m) throw new Error(`unexpected ${url}`);
      if (m[3]) return Number(m[3]) === height ? new Response(blockHash) : new Response('Block not found', { status: 404 });
      if (m[4] !== blockHash) return new Response('not found', { status: 404 });
      const h = Buffer.from(header);
      if (o.lie && m[1] === 'https://mempool.space/api') h[40] ^= 1;
      return new Response(h.toString('hex'));
    }) as typeof fetch & { calls: string[] };
    fn.calls = calls;
    return fn;
  };
  return { file, header: header.toString('hex'), blockHash, fetchImpl };
}
