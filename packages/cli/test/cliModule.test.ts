// @vitest-environment node
/**
 * `canopi module init | check | submit | status` (src/module.ts; Canopi publishing spec §2):
 *  - init scaffolds a module whose manifest passes check, for both kinds, and never overwrites one;
 *  - check reports what the module asks for, refuses a broken manifest and a version already on Canopi;
 *  - submit refuses agent tokens and missing sign-in, posts manifest + bundle (with tab-bridge.js), and
 *    turns "not an invited submitter" into the two ways forward;
 *  - status lists versions with the reviewer's note on a rejected one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CanopiClient } from '../src/client';
import { buildSubmission, checkModule, initModule, moduleStatus, submitModule } from '../src/module';

const PERSON = { baseUrl: 'https://api.example.test', token: 'payload.sig', userId: '684cb24a-9ad3-50df-9f24-567b4236b10e' };
const bridge = () => Buffer.from('export function connect() {}');
const tmp: string[] = [];
const mkdir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'canopi-module-'));
  tmp.push(d);
  return d;
};
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function fake(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Array<{ url: string; method: string; body: any }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = `${init.method} ${new URL(u).pathname}`;
    const r = routes[key] ?? { status: 404, body: { error: 'module_not_found' } };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('module init + check', () => {
  it('scaffolds a valid tablication and smart tag', async () => {
    for (const kind of ['tablication', 'smart-tag'] as const) {
      const dir = path.join(mkdir(), 'm');
      const out = initModule(dir, { kind, id: 'io.github.someone.hello', name: 'Hello', author: 'Someone' });
      expect(out.files).toContain('manifest.json');
      const report = await checkModule(dir);
      expect(report.errors).toEqual([]);
      expect(report.ok).toBe(true);
      expect(report.kind).toBe(kind);
      expect(report.next).toBe('canopi module submit');
    }
  });

  it('never overwrites a manifest and refuses a bad id', () => {
    const dir = mkdir();
    initModule(dir, { kind: 'tablication', id: 'io.github.someone.hello', name: 'Hello', author: 'S' });
    expect(() => initModule(dir, { kind: 'tablication', id: 'io.github.someone.hello', name: 'Hello', author: 'S' })).toThrow(/already has a manifest/);
    expect(() => initModule(mkdir(), { kind: 'tablication', id: 'Hello World', name: 'Hello', author: 'S' })).toThrow(/reversed domain/);
  });

  it('reports a broken manifest, a missing entry file and a version already on Canopi', async () => {
    const empty = await checkModule(mkdir());
    expect(empty.ok).toBe(false);
    expect(empty.errors[0]).toMatch(/no manifest.json/);

    const dir = mkdir();
    initModule(dir, { kind: 'tablication', id: 'io.github.someone.hello', name: 'Hello', author: 'S' });
    fs.rmSync(path.join(dir, 'index.html'));
    expect((await checkModule(dir)).errors.join()).toMatch(/index.html is not in the folder/);

    const dir2 = mkdir();
    initModule(dir2, { kind: 'tablication', id: 'io.github.someone.hello', name: 'Hello', author: 'S' });
    const f = fake({ 'GET /v1/sdk/modules/io.github.someone.hello': { body: { versions: [{ version_label: '0.1.0', status: 'published' }] } } });
    const r = await checkModule(dir2, new CanopiClient(PERSON, { fetchImpl: f.impl }));
    expect(r.ok).toBe(false);
    expect(r.published).toEqual({ versionExists: true, status: 'published' });
    expect(r.errors.join()).toMatch(/raise "version"/);
  });

  it('lists what the module asks for', async () => {
    const dir = mkdir();
    initModule(dir, { kind: 'tablication', id: 'io.github.someone.hello', name: 'Hello', author: 'S' });
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    m.network = { connect: ['tile.openstreetmap.org'] };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));
    const r = await checkModule(dir);
    expect(r.permissions).toEqual(['page:context', 'user:profile']);
    expect(r.hosts).toEqual(['tile.openstreetmap.org']);
    expect(r.files.map((x) => x.file)).toEqual(['app.js', 'index.html', 'style.css']);
  });
});

describe('module submit', () => {
  const setup = () => {
    const dir = mkdir();
    initModule(dir, { kind: 'tablication', id: 'io.github.someone.hello', name: 'Hello', author: 'S' });
    return dir;
  };

  it('builds every file plus tab-bridge.js', () => {
    const sub = buildSubmission(setup(), bridge);
    expect(Object.keys(sub.bundle!.files).sort()).toEqual(['app.js', 'index.html', 'style.css', 'tab-bridge.js']);
    expect(Buffer.from(sub.bundle!.files['tab-bridge.js'], 'base64').toString()).toContain('connect');
  });

  it('refuses agents and signed-out people', async () => {
    const c = new CanopiClient(PERSON, { fetchImpl: fake({}).impl });
    await expect(submitModule(c, setup(), { token: undefined, bridge })).rejects.toThrow(/canopi auth login/);
    await expect(submitModule(c, setup(), { token: 'cag_' + 'x'.repeat(43), bridge })).rejects.toThrow(/Agent tokens/);
  });

  it('posts the submission and returns the version', async () => {
    const f = fake({ 'POST /v1/sdk/modules/versions': { status: 201, body: { ok: true, version: { id: 'v1', status: 'pending' } } } });
    const out = await submitModule(new CanopiClient(PERSON, { fetchImpl: f.impl }), setup(), { token: PERSON.token, bridge });
    expect(out).toMatchObject({ id: 'io.github.someone.hello', version: '0.1.0', versionId: 'v1', status: 'pending' });
    const post = f.calls.find((c) => c.method === 'POST')!;
    expect(post.body.manifest.id).toBe('io.github.someone.hello');
    expect(Object.keys(post.body.bundle.files)).toContain('tab-bridge.js');
  });

  it('explains how to get access when not invited', async () => {
    const f = fake({ 'POST /v1/sdk/modules/versions': { status: 403, body: { error: 'not_an_invited_submitter' } } });
    await expect(submitModule(new CanopiClient(PERSON, { fetchImpl: f.impl }), setup(), { token: PERSON.token, bridge })).rejects.toThrow(/pull request on https:\/\/github.com\/Bridgit-DAO\/canopi-sdk/);
  });
});

describe('module status', () => {
  it('shows each version with the rejection note', async () => {
    const f = fake({
      'GET /v1/sdk/modules/io.github.someone.hello': {
        body: {
          versions: [
            { id: 'v1', version_label: '0.1.0', status: 'rejected', created_at: '2026-12-17' },
            { id: 'v2', version_label: '0.1.1', status: 'published', created_at: '2026-12-18' },
          ],
          events: [{ version_id: 'v1', action: 'rejected', detail: { note: 'Say the alerts are simulated' } }],
        },
      },
    });
    const out = await moduleStatus(new CanopiClient(PERSON, { fetchImpl: f.impl }), 'io.github.someone.hello');
    expect(out.versions).toEqual([
      { id: 'v1', version: '0.1.0', status: 'rejected', createdAt: '2026-12-17', note: 'Say the alerts are simulated' },
      { id: 'v2', version: '0.1.1', status: 'published', createdAt: '2026-12-18', note: null },
    ]);
    await expect(moduleStatus(new CanopiClient(PERSON, { fetchImpl: f.impl }), '../etc')).rejects.toThrow(/not a module id/);
  });
});
