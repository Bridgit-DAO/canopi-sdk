/**
 * Signing your own posts (`canopi keys`, `--sign`).
 *
 * A signing key is an Ed25519 key made on this machine. Only its public half is sent to Canopi, with a
 * signature that proves you hold the private half. It is separate from a sign-in DID key: it cannot sign
 * you in, and it is public, because anyone checking your posts needs it.
 *
 * Posting with a signature takes two requests to the same address:
 *   1. the post with `signing: { prepare: true, key }`. Canopi stores nothing and returns the record it
 *      would seal for exactly this post (the "body"), the salt of its content hash and a short-lived token;
 *   2. the same post with `signing: { token, jws }`, where `jws` is your signature over that body.
 * Before signing, this file checks that the body is about your text, your key and this server. It never
 * signs a body it has not checked. Canopi refuses a post whose signature does not match what it stores.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CanopiClient } from './client.js';
import { AUTHOR_TYP, PROVENANCE_DOMAIN, PROVENANCE_VERSION, contentHash, envelopeId, signDetached, signingKeyId } from './provenance.js';

export const KEY_TYP = 'canopi-provenance-key+jws';
export const SIGNING_KEYS_PATH = '/v1/signing-keys';
export const defaultSigningKeyFile = (): string => `${process.env.HOME || '.'}/.config/canopi/signing-key.pem`;

export type SigningKey = { id: string; publicKey: string; privateKey: crypto.KeyObject; keyFile: string };

function fromPrivateKey(privateKey: crypto.KeyObject, keyFile: string): SigningKey {
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('The key file must hold an Ed25519 private key');
  const jwk = crypto.createPublicKey(privateKey).export({ format: 'jwk' }) as { x?: string };
  const id = signingKeyId(jwk.x);
  if (!jwk.x || !id) throw new Error('Not an Ed25519 key');
  return { id, publicKey: jwk.x, privateKey, keyFile };
}

/** Make an Ed25519 signing key file (mode 0600). Refuses to overwrite an existing file. */
export function signingKeygen(outFile: string): SigningKey {
  const keyFile = path.resolve(outFile);
  if (fs.existsSync(keyFile)) throw new Error(`${keyFile} already exists; choose another --out`);
  fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(), { mode: 0o600, flag: 'wx' });
  fs.chmodSync(keyFile, 0o600);
  return fromPrivateKey(privateKey, keyFile);
}

export function loadSigningKey(file: string): SigningKey {
  const keyFile = path.resolve(file);
  if (!fs.existsSync(keyFile)) throw new Error(`No signing key at ${keyFile}. Make one with: canopi keys create`);
  return fromPrivateKey(crypto.createPrivateKey(fs.readFileSync(keyFile, 'utf8')), keyFile);
}

export function listSigningKeys(client: CanopiClient) {
  return client.request<any>(SIGNING_KEYS_PATH, { auth: true });
}

/** Register the public half with the account you are signed in as, proving you hold the private half. */
export async function registerSigningKey(client: CanopiClient, key: SigningKey, label?: string) {
  const mine = await listSigningKeys(client);
  if (!mine || typeof mine.account !== 'string' || typeof mine.audience !== 'string') throw new Error('This server does not offer signing keys');
  const time = new Date().toISOString();
  const body = { domain: PROVENANCE_DOMAIN, version: PROVENANCE_VERSION, action: 'key.register', key: key.id, account: mine.account, audience: mine.audience, time };
  const proof = signDetached(body, { privateKey: key.privateKey, kid: key.id, typ: KEY_TYP });
  return client.request<any>(SIGNING_KEYS_PATH, { method: 'POST', auth: true, body: { publicKey: key.publicKey, time, proof, label } });
}

export function closeSigningKey(client: CanopiClient, keyId: string, reason?: string) {
  return client.request<any>(`${SIGNING_KEYS_PATH}/${encodeURIComponent(keyId)}/close`, { method: 'POST', auth: true, body: { reason } });
}

export type Prepared = { envelopeId: string; body: Record<string, any>; salt: string; key: string; token: string; expiresAt: string };

/**
 * Check that a body Canopi returned is the one to sign: this record format, a new post, this key, this
 * text, and the id Canopi says it has. Throws with the reason otherwise.
 */
export function checkPreparedBody(prepared: Prepared, key: SigningKey, content: string, expected: { parentId?: string | null } = {}): void {
  const b = prepared?.body;
  const no = (why: string) => new Error(`Not signing: the record Canopi returned ${why}`);
  if (!b || typeof b !== 'object') throw no('is missing');
  if (b.domain !== PROVENANCE_DOMAIN || b.version !== PROVENANCE_VERSION) throw no('is not a canopi.provenance version 2 record');
  if (b.action !== 'post.create') throw no('is not for a new post');
  if (envelopeId(b) !== prepared.envelopeId) throw no('does not have the id it claims');
  if (b.actor?.key !== key.id || prepared.key !== key.id) throw no('names a different signing key');
  if (!b.content || b.content.hash !== contentHash(prepared.salt, content)) throw no('is not about the text you are posting');
  if (expected.parentId !== undefined && (b.subject?.parent ?? null) !== (expected.parentId ?? null)) throw no('replies to a different post');
}

/**
 * Post with your signature. `send(signing)` makes the POST with the given `signing` field and the same
 * post fields both times.
 */
export async function signedPost<T>(
  send: (signing: Record<string, unknown>) => Promise<any>,
  key: SigningKey,
  content: string,
  expected: { parentId?: string | null } = {},
): Promise<T> {
  const first = await send({ prepare: true, key: key.id, claimed: new Date().toISOString() });
  const prepared: Prepared = first?.prepared;
  if (!prepared) throw new Error('This server did not return a record to sign. It may not support signed posts yet.');
  checkPreparedBody(prepared, key, content, expected);
  const jws = signDetached(prepared.body, { privateKey: key.privateKey, kid: key.id, typ: AUTHOR_TYP });
  return send({ token: prepared.token, jws });
}
