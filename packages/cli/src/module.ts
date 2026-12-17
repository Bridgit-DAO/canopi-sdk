/**
 * `canopi module init | check | submit | status`: ship an SDK module from your own repo (Path B of
 * the publishing spec, canopi docs/planning/SDK_MODULE_PUBLISHING_SPEC.md §2). Generic: every command
 * reads whatever manifest.json is in the folder. Modules in Bridgit-DAO/canopi-sdk itself ship by pull
 * request instead (the merge is the approval); a CLI submission waits for a Canopi admin.
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateManifest } from '@canopi-sdk/manifest';
import type { CanopiClient } from './client.js';
import { CanopiHttpError } from './client.js';

export const STAGING_API = 'https://staging.api.canopi.live';
const MAX_BUNDLE_BYTES = 2 * 1024 * 1024;
const ID_RE = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/;

export interface Submission {
  manifest: Record<string, unknown> & { id: string; version: string; kind: string; name?: string };
  bundle?: { files: Record<string, string> };
}

export interface CheckReport {
  ok: boolean;
  dir: string;
  id: string | null;
  name: string | null;
  version: string | null;
  kind: string | null;
  permissions: string[];
  hosts: string[];
  files: Array<{ file: string; bytes: number }>;
  totalBytes: number;
  errors: string[];
  warnings: string[];
  /** Set when the check asked Canopi: is this version already there? */
  published?: { versionExists: boolean; status: string | null };
  next: string;
}

interface ManifestIssueLike { path?: string; message?: string }

function issueText(i: unknown): string {
  if (typeof i === 'string') return i;
  const x = i as ManifestIssueLike;
  return [x.path, x.message].filter(Boolean).join(': ') || JSON.stringify(i);
}

/** The tab-bridge client every tablication imports as ./tab-bridge.js (from @canopi-sdk/tab-bridge). */
export function tabBridgeSource(): Buffer {
  const url = import.meta.resolve('@canopi-sdk/tab-bridge');
  return fs.readFileSync(new URL(url));
}

function moduleFiles(dir: string): Array<{ file: string; bytes: number }> {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name !== 'manifest.json' && !e.name.startsWith('.'))
    .map((e) => ({ file: e.name, bytes: fs.statSync(path.join(dir, e.name)).size }))
    .sort((a, b) => a.file.localeCompare(b.file));
}

function readManifest(dir: string): { manifest: Submission['manifest'] | null; error: string | null } {
  const p = path.join(dir, 'manifest.json');
  if (!fs.existsSync(p)) return { manifest: null, error: `no manifest.json in ${dir}` };
  try {
    return { manifest: JSON.parse(fs.readFileSync(p, 'utf8')), error: null };
  } catch (e) {
    return { manifest: null, error: `manifest.json does not parse: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Validate a module folder the way the canopi-sdk pull request check does. Pass a client to also ask Canopi. */
export async function checkModule(dir: string, client?: CanopiClient): Promise<CheckReport> {
  const abs = path.resolve(dir);
  const { manifest, error } = readManifest(abs);
  const files = fs.existsSync(abs) ? moduleFiles(abs) : [];
  const report: CheckReport = {
    ok: false,
    dir: abs,
    id: manifest?.id ?? null,
    name: (manifest?.name as string | undefined) ?? null,
    version: manifest?.version ?? null,
    kind: manifest?.kind ?? null,
    permissions: Array.isArray(manifest?.permissions) ? (manifest!.permissions as string[]) : [],
    hosts: Array.isArray((manifest?.network as { connect?: unknown } | undefined)?.connect)
      ? ((manifest!.network as { connect: string[] }).connect)
      : [],
    files,
    totalBytes: files.reduce((n, f) => n + f.bytes, 0),
    errors: [],
    warnings: [],
    next: 'canopi module submit',
  };
  if (error || !manifest) {
    report.errors.push(error || 'no manifest');
    report.next = 'Fix manifest.json, then run canopi module check again';
    return report;
  }
  const v = validateManifest(manifest) as { ok: boolean; errors?: unknown[]; warnings?: unknown[] };
  report.errors.push(...(v.errors ?? []).map(issueText));
  report.warnings.push(...(v.warnings ?? []).map(issueText));
  if (manifest.kind === 'tablication') {
    const entry = (manifest.tablication as { entry?: { html?: string } } | undefined)?.entry?.html;
    if (entry && !files.some((f) => f.file === entry)) report.errors.push(`tablication.entry.html: ${entry} is not in the folder`);
    if (files.some((f) => f.file === 'tab-bridge.js')) report.warnings.push('tab-bridge.js is added at build time; your copy is replaced');
    if (report.totalBytes > MAX_BUNDLE_BYTES) report.errors.push(`bundle is ${report.totalBytes} bytes; the limit is ${MAX_BUNDLE_BYTES}`);
  }
  if (client && manifest.id && ID_RE.test(manifest.id)) {
    try {
      const mod = await client.request<{ versions?: Array<{ version_label: string; status: string }> }>(`/v1/sdk/modules/${encodeURIComponent(manifest.id)}`, { auth: true });
      const same = (mod.versions ?? []).find((x) => x.version_label === manifest.version);
      report.published = { versionExists: Boolean(same), status: same?.status ?? null };
      if (same) report.errors.push(`version ${manifest.version} is already on Canopi (${same.status}); raise "version" in manifest.json`);
    } catch (e) {
      if (!(e instanceof CanopiHttpError && e.status === 404)) report.warnings.push(`could not ask Canopi: ${e instanceof Error ? e.message : String(e)}`);
      else report.published = { versionExists: false, status: null };
    }
  }
  report.ok = report.errors.length === 0;
  if (!report.ok) report.next = 'Fix the errors above, then run canopi module check again';
  return report;
}

/** Build the body for POST /v1/sdk/modules/versions. Tablications get every file plus tab-bridge.js. */
export function buildSubmission(dir: string, bridge: () => Buffer = tabBridgeSource): Submission {
  const abs = path.resolve(dir);
  const { manifest, error } = readManifest(abs);
  if (!manifest) throw new Error(error || 'no manifest');
  if (manifest.kind !== 'tablication') return { manifest };
  const files: Record<string, string> = {};
  for (const f of moduleFiles(abs)) {
    if (f.file === 'tab-bridge.js') continue;
    files[f.file] = fs.readFileSync(path.join(abs, f.file)).toString('base64');
  }
  files['tab-bridge.js'] = bridge().toString('base64');
  return { manifest, bundle: { files } };
}

export interface SubmitResult {
  id: string;
  version: string;
  versionId: string | null;
  status: string | null;
  warnings: string[];
  next: string;
}

/** Check, build and submit as the signed-in person. An invited developer's version waits for a Canopi admin. */
export async function submitModule(client: CanopiClient, dir: string, opts: { token?: string; bridge?: () => Buffer } = {}): Promise<SubmitResult> {
  if (!opts.token) throw new Error('Sign in first: canopi auth login (modules are submitted by people, not agents)');
  if (opts.token.startsWith('cag_')) throw new Error('Agent tokens cannot submit modules. Sign in as yourself: canopi auth login');
  const report = await checkModule(dir, client);
  if (!report.ok) throw new Error(`module check failed:\n- ${report.errors.join('\n- ')}`);
  const submission = buildSubmission(dir, opts.bridge);
  try {
    const out = await client.request<{ version?: { id?: string; status?: string }; warnings?: unknown[] }>('/v1/sdk/modules/versions', {
      method: 'POST',
      auth: true,
      body: submission,
    });
    return {
      id: submission.manifest.id,
      version: submission.manifest.version,
      versionId: out.version?.id ?? null,
      status: out.version?.status ?? null,
      warnings: (out.warnings ?? []).map(issueText),
      next: `A Canopi admin reviews it. Follow it with: canopi module status ${submission.manifest.id}`,
    };
  } catch (e) {
    if (e instanceof CanopiHttpError && e.status === 403 && (e.body as { error?: string } | null)?.error === 'not_an_invited_submitter') {
      throw new Error(
        'You are not an invited module developer yet. Ask for access at https://app.canopi.live/sdk, ' +
          'or open a pull request on https://github.com/Bridgit-DAO/canopi-sdk (no invite needed).',
      );
    }
    throw e;
  }
}

export interface StatusResult {
  id: string;
  versions: Array<{ id: string; version: string; status: string; createdAt: string; note: string | null }>;
}

/** Each version's status, with the reviewer's note when it was rejected. */
export async function moduleStatus(client: CanopiClient, id: string): Promise<StatusResult> {
  if (!ID_RE.test(id)) throw new Error(`not a module id: ${id}`);
  const out = await client.request<{
    versions?: Array<{ id: string; version_label: string; status: string; created_at: string }>;
    events?: Array<{ version_id: string | null; action: string; detail: { note?: string | null } | null }>;
  }>(`/v1/sdk/modules/${encodeURIComponent(id)}`, { auth: true });
  const notes = new Map<string, string>();
  for (const ev of out.events ?? []) {
    if (ev.action === 'rejected' && ev.version_id && ev.detail?.note) notes.set(ev.version_id, ev.detail.note);
  }
  return {
    id,
    versions: (out.versions ?? []).map((v) => ({ id: v.id, version: v.version_label, status: v.status, createdAt: v.created_at, note: notes.get(v.id) ?? null })),
  };
}

const TAB_HTML = (name: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name.replace(/[<>&"]/g, '')}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<main>
  <p id="who" class="muted">Connecting to Canopi…</p>
  <p id="page"></p>
</main>
<script type="module" src="app.js"></script>
</body>
</html>
`;

const TAB_JS = `// Talks to Canopi only through the bridge: this frame has no Canopi cookies, storage or DOM.
import { connect } from './tab-bridge.js';

const $ = (id) => document.getElementById(id);
const setTheme = (t) => document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
const show = (ctx) => { $('page').textContent = ctx ? ctx.title || ctx.url : 'No page'; };

const canopi = await connect();
setTheme(await canopi.theme.get());
canopi.theme.onChange(setTheme);
const me = await canopi.user.getProfile().catch(() => null);
$('who').textContent = me ? 'Hello, @' + me.handle : 'Hello';
show(await canopi.page.getContext().catch(() => null));
canopi.page.onContextChange(show);
`;

const TAB_CSS = `:root { color-scheme: dark; font: 14px/1.4 system-ui, sans-serif; }
[data-theme="light"] { color-scheme: light; }
main { padding: 12px; }
.muted { opacity: 0.7; }
`;

/** Scaffold a module folder with a valid manifest. Refuses a folder that already has a manifest.json. */
export function initModule(dir: string, opts: { kind: 'tablication' | 'smart-tag'; id: string; name: string; author: string }): { dir: string; files: string[]; next: string } {
  const abs = path.resolve(dir);
  if (fs.existsSync(path.join(abs, 'manifest.json'))) throw new Error(`${abs} already has a manifest.json`);
  if (!ID_RE.test(opts.id)) throw new Error(`id must look like a reversed domain, e.g. io.github.yourname.my-module (got ${opts.id})`);
  fs.mkdirSync(abs, { recursive: true });
  const slug = opts.id.split('.').pop() as string;
  const base = {
    manifestVersion: 2,
    kind: opts.kind,
    id: opts.id,
    name: opts.name,
    version: '0.1.0',
    description: `${opts.name}: describe what it does and what data it uses.`,
    author: { name: opts.author },
  };
  const written: Record<string, string> = {};
  if (opts.kind === 'tablication') {
    written['manifest.json'] = JSON.stringify({
      ...base,
      permissions: ['page:context', 'user:profile'],
      tablication: { tab: { id: `${slug}-tab`, title: opts.name.slice(0, 24), order: 60 }, entry: { html: 'index.html' } },
    }, null, 2) + '\n';
    written['index.html'] = TAB_HTML(opts.name);
    written['app.js'] = TAB_JS;
    written['style.css'] = TAB_CSS;
  } else {
    written['manifest.json'] = JSON.stringify({
      ...base,
      triggers: [{ type: 'page' }],
      smartTag: {
        tagType: slug,
        emoji: '🏷️',
        label: opts.name.slice(0, 40),
        tier: 'composer',
        statusMode: 'coordinated',
        payloadSchema: {
          type: 'object',
          required: ['note'],
          additionalProperties: false,
          properties: { note: { type: 'string', minLength: 1, maxLength: 1000 } },
        },
        summary: '{{note}}',
        form: { order: ['note'], labels: { note: 'Note' } },
        presentation: {
          pill: { emoji: '🏷️', label: opts.name.slice(0, 40) },
          popovers: [{ trigger: 'hover', title: opts.name.slice(0, 40), body: [{ type: 'text', field: 'note' }] }],
          onClick: 'openFocus',
        },
        surfaces: { discuss: 'inline', composer: 'discuss' },
      },
    }, null, 2) + '\n';
  }
  for (const [f, body] of Object.entries(written)) fs.writeFileSync(path.join(abs, f), body);
  return { dir: abs, files: Object.keys(written), next: `canopi module check ${dir}` };
}
