/**
 * `canopi verify`, the witness part (provenance slice 4b): is the post's newest record in a log checkpoint
 * whose timestamp is in a Bitcoin block? Checked here, not taken from Canopi:
 *
 *   1. the checkpoint is signed with a seal key Canopi publishes, and the record's inclusion proof rebuilds
 *      its root (as in provenanceLog.ts);
 *   2. the checkpoint's .ots file (OpenTimestamps) is for that checkpoint's id, and its operations lead from
 *      the id to a Bitcoin attestation for some block height;
 *   3. the block header at that height, from every block explorer used (CANOPI_BTC_EXPLORERS, default
 *      blockstream.info and mempool.space), hashes to the block hash the explorer named and carries the
 *      attested value as its Merkle root. All explorers must agree.
 *
 * Then the record existed before that block was mined. "off" in CANOPI_BTC_EXPLORERS skips step 3; the
 * witness then reads "not_checked" and the post is never called "Witnessed".
 */
import crypto from 'node:crypto';
import type { CanopiClient } from './client.js';
import type { SealKey } from './provenance.js';
import { leafHash, verifyCheckpoint, verifyInclusion } from './provenanceLog.js';

const OTS_MAGIC = Buffer.from('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294', 'hex');
const OTS_BITCOIN = '0588960d73d71901';
export const DEFAULT_EXPLORERS = ['https://blockstream.info/api', 'https://mempool.space/api'];

const sha256 = (b: Buffer): Buffer => crypto.createHash('sha256').update(b).digest();

export type BitcoinAttestation = { height: number; commitment: string };

/**
 * The Bitcoin attestations in a .ots file for `digest` (hex). `commitment` is the value the block's Merkle
 * root must equal, in header byte order. Null when the file is not for this digest or cannot be read.
 */
export function otsBitcoinAttestations(file: Buffer, digest: string): BitcoinAttestation[] | null {
  const buf = Buffer.from(file);
  if (buf.length < OTS_MAGIC.length + 34 || !buf.subarray(0, OTS_MAGIC.length).equals(OTS_MAGIC)) return null;
  let pos = OTS_MAGIC.length;
  const byte = (): number => {
    if (pos >= buf.length) throw new Error('eof');
    return buf[pos++];
  };
  const varuint = (): number => {
    let value = 0;
    let shift = 0;
    for (;;) {
      const b = byte();
      value += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return value;
      shift += 7;
      if (shift > 49) throw new Error('varuint');
    }
  };
  const bytes = (n: number): Buffer => {
    if (pos + n > buf.length) throw new Error('eof');
    const out = buf.subarray(pos, pos + n);
    pos += n;
    return out;
  };
  const varbytes = (max: number): Buffer => {
    const n = varuint();
    if (n > max) throw new Error('too long');
    return bytes(n);
  };
  const out: BitcoinAttestation[] = [];
  const walk = (msg: Buffer, depth: number): void => {
    if (depth > 256) throw new Error('too deep');
    const item = (tag: number): void => {
      if (tag === 0x00) {
        const t = bytes(8).toString('hex');
        const payload = Buffer.from(varbytes(8192));
        if (t === OTS_BITCOIN) {
          let p = 0;
          let height = 0;
          let shift = 0;
          for (;;) {
            if (p >= payload.length) throw new Error('eof');
            const b = payload[p++];
            height += (b & 0x7f) * 2 ** shift;
            if (!(b & 0x80)) break;
            shift += 7;
          }
          out.push({ height, commitment: msg.toString('hex') });
        }
        return;
      }
      let next: Buffer;
      if (tag === 0xf0) next = Buffer.concat([msg, varbytes(4096)]);
      else if (tag === 0xf1) next = Buffer.concat([varbytes(4096), msg]);
      else if (tag === 0x08) next = sha256(msg);
      else if (tag === 0x03) next = crypto.createHash('ripemd160').update(msg).digest();
      else if (tag === 0x02) next = crypto.createHash('sha1').update(msg).digest();
      else if (tag === 0xf2) next = Buffer.from(msg).reverse();
      else if (tag === 0xf3) next = Buffer.from(msg.toString('hex'), 'utf8');
      else throw new Error(`unknown op ${tag}`);
      walk(next, depth + 1);
    };
    let tag = byte();
    while (tag === 0xff) {
      item(byte());
      tag = byte();
    }
    item(tag);
  };
  try {
    if (byte() !== 1 || byte() !== 0x08) return null;
    const d = bytes(32);
    if (d.toString('hex') !== String(digest).toLowerCase()) return null;
    walk(Buffer.from(d), 0);
    if (pos !== buf.length) return null;
  } catch {
    return null;
  }
  return out;
}

/** An 80-byte block header: its hash (as explorers show it), Merkle root (header byte order) and time. */
export function readBlockHeader(hex: string): { hash: string; merkleRoot: string; time: string } | null {
  if (!/^[0-9a-f]{160}$/i.test(String(hex || '').trim())) return null;
  const h = Buffer.from(String(hex).trim(), 'hex');
  return {
    hash: sha256(sha256(h)).reverse().toString('hex'),
    merkleRoot: h.subarray(36, 68).toString('hex'),
    time: new Date(h.readUInt32LE(68) * 1000).toISOString(),
  };
}

export function explorersFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = String(env.CANOPI_BTC_EXPLORERS || '').trim();
  if (raw === 'off') return [];
  if (!raw) return DEFAULT_EXPLORERS.slice();
  return raw.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter((s) => /^https?:\/\/[^\s]+$/i.test(s));
}

/** The header at `height` as every explorer gives it, or null when any is silent, lies about the hash or disagrees. */
export async function blockAt(height: number, explorers: string[], fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<{ height: number; hash: string; merkleRoot: string; time: string } | null> {
  if (!Number.isSafeInteger(height) || height < 0 || explorers.length === 0) return null;
  const text = async (url: string): Promise<string | null> => {
    try {
      const res = await fetchImpl(url, { headers: { Accept: 'text/plain' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) return null;
      const t = (await res.text()).trim().toLowerCase();
      return t.length <= 400 ? t : null;
    } catch {
      return null;
    }
  };
  const seen = await Promise.all(explorers.map(async (base) => {
    const hash = await text(`${base}/block-height/${height}`);
    if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
    const hdr = await text(`${base}/block/${hash}/header`);
    const h = hdr ? readBlockHeader(hdr) : null;
    return h && h.hash === hash ? h : null;
  }));
  if (seen.some((h) => !h)) return null;
  const first = seen[0]!;
  if (seen.some((h) => h!.hash !== first.hash || h!.merkleRoot !== first.merkleRoot)) return null;
  return { height, ...first };
}

export type WitnessCheck = {
  /**
   * bitcoin: checked here; the record existed before block `height`.
   * waiting: no checkpoint that holds the record is in Bitcoin yet (Canopi's word; nothing to check).
   * not_checked: the block explorers could not be asked or did not agree; try again later.
   * invalid: Canopi says a checkpoint is in Bitcoin, but its signature, the proof, the .ots file or the block
   *          header does not bear that out.
   */
  state: 'bitcoin' | 'waiting' | 'not_checked' | 'invalid';
  treeSize: number | null;
  checkpoint: string | null;
  height: number | null;
  block: string | null;
  blockTime: string | null;
};

/**
 * Check the outside witness of the newest record: `current.witnessed` (the earliest checkpoint in Bitcoin
 * that holds it), or `current.log` when that checkpoint itself is in Bitcoin.
 */
export async function checkWitness(
  client: CanopiClient,
  current: any,
  discovery: any,
  opts: { explorers?: string[]; fetchImpl?: typeof fetch } = {},
): Promise<WitnessCheck> {
  const out: WitnessCheck = { state: 'waiting', treeSize: null, checkpoint: null, height: null, block: null, blockTime: null };
  const proof = current?.witnessed?.checkpoint ? current.witnessed : current?.log?.checkpoint?.witness?.status === 'bitcoin' ? current.log : null;
  if (!proof || proof.checkpoint?.witness?.status !== 'bitcoin') return out;
  const cp = proof.checkpoint;
  const keys: SealKey[] = Array.isArray(discovery?.sealKeys) ? discovery.sealKeys : [];
  out.treeSize = Number.isInteger(cp?.body?.treeSize) ? cp.body.treeSize : null;
  out.checkpoint = typeof cp?.id === 'string' ? cp.id : null;
  const id = String(current?.id ?? '');
  if (!/^sha256:[0-9a-f]{64}$/.test(id) || !out.checkpoint || !verifyCheckpoint(cp, keys) || proof.treeSize !== cp.body.treeSize) return { ...out, state: 'invalid' };
  if (!verifyInclusion({ leaf: leafHash(id), index: proof.index, treeSize: cp.body.treeSize, path: proof.path, root: cp.body.root })) return { ...out, state: 'invalid' };
  const path = cp?.witness?.ots;
  if (typeof path !== 'string' || !/^\/v1\/provenance\/log\/checkpoints\/\d+\/ots$/.test(path)) return { ...out, state: 'invalid' };
  let file: Buffer;
  try {
    file = await client.requestBytes(path, { maxBytes: 100000 });
  } catch {
    return { ...out, state: 'not_checked' };
  }
  const attestations = otsBitcoinAttestations(file, out.checkpoint.slice(7));
  if (!attestations || attestations.length === 0) return { ...out, state: 'invalid' };
  const explorers = opts.explorers ?? explorersFromEnv();
  if (explorers.length === 0) return { ...out, state: 'not_checked' };
  let anyAnswer = false;
  for (const height of [...new Set(attestations.map((a) => a.height))].sort((a, b) => a - b)) {
    const block = await blockAt(height, explorers, opts.fetchImpl);
    if (!block) continue;
    anyAnswer = true;
    if (attestations.some((a) => a.height === height && a.commitment === block.merkleRoot)) {
      return { ...out, state: 'bitcoin', height, block: block.hash, blockTime: block.time };
    }
  }
  // Every block that answered carries another root: the file does not show what Canopi says it shows.
  return { ...out, state: anyAnswer ? 'invalid' : 'not_checked' };
}
