#!/usr/bin/env node
/**
 * Module report (docs: canopi docs/planning/SDK_MODULE_PUBLISHING_SPEC.md §1.3).
 *
 *   node scripts/module-report.mjs <base-ref> [module dir ...]
 *
 * With no module dirs, reports every module folder whose files differ from <base-ref>.
 * For each module: validates and builds it (scripts/build-module.mjs), then prints Markdown with what
 * it asks for (permissions, network hosts), its files and sizes, and what changed since <base-ref>.
 * Exits 1 when a module is invalid, or when its files changed but manifest.json kept the same version
 * (versions are immutable on Canopi).
 *
 * Writes the Markdown to stdout and, when MODULE_REPORT_OUT is set, to that file too.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [base, ...dirsArg] = process.argv.slice(2);
if (!base) {
  console.error('usage: module-report.mjs <base-ref> [module dir ...]');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function changedModuleDirs() {
  const files = git('diff', '--name-only', `${base}...HEAD`, '--', 'modules/').split('\n').filter(Boolean);
  const dirs = new Set(files.map((f) => f.split('/').slice(0, 2).join('/')));
  return [...dirs].filter((d) => fs.existsSync(path.join(d, 'manifest.json')) || !fs.existsSync(d));
}

function baseManifest(dir) {
  try {
    return JSON.parse(git('show', `${base}:${dir}/manifest.json`));
  } catch {
    return null;
  }
}

function changedFiles(dir) {
  const out = git('diff', '--name-status', `${base}...HEAD`, '--', dir);
  return out.split('\n').filter(Boolean).map((l) => {
    const [st, ...rest] = l.split('\t');
    return { status: st[0], file: rest[rest.length - 1].slice(dir.length + 1) };
  });
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const esc = (s) => String(s ?? '').replace(/[|<>`]/g, (c) => `\\${c}`);

let failed = false;
const lines = ['## Module report', ''];
const dirs = dirsArg.length ? dirsArg : changedModuleDirs();
if (!dirs.length) lines.push('No module folders changed.');

for (const dir of dirs) {
  if (!fs.existsSync(dir)) {
    lines.push(`### \`${esc(dir)}\` removed`, '', 'This module folder was deleted. Removing it here does not switch it off on Canopi: use the kill switch.', '');
    continue;
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  } catch (e) {
    failed = true;
    lines.push(`### \`${esc(dir)}\``, '', `❌ manifest.json does not parse: ${esc(e.message)}`, '');
    continue;
  }
  lines.push(`### ${esc(manifest.name)} \`${esc(manifest.id)}\` ${esc(manifest.version)}`, '');
  let build = '';
  try {
    build = execFileSync('node', ['scripts/build-module.mjs', dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    lines.push(`✅ Manifest valid and bundle built.`);
  } catch (e) {
    failed = true;
    lines.push(`❌ Build failed:`, '', '```', esc(String(e.stderr || e.stdout || e.message).slice(0, 2000)), '```');
  }
  const prev = baseManifest(dir);
  const changes = changedFiles(dir);
  if (prev && changes.length && prev.version === manifest.version) {
    failed = true;
    lines.push(`❌ Files changed but the version is still ${esc(manifest.version)}. Raise \`version\` in manifest.json: a version can be published only once.`);
  }
  lines.push('');
  lines.push('| | |', '|---|---|');
  lines.push(`| Kind | ${esc(manifest.kind)} |`);
  lines.push(`| Author | ${esc(manifest.author && manifest.author.name)}${manifest.author && manifest.author.url ? ` (${esc(manifest.author.url)})` : ''} |`);
  lines.push(`| ${prev ? 'Version' : 'New module'} | ${prev ? `${esc(prev.version)} → ${esc(manifest.version)}` : esc(manifest.version)} |`);
  lines.push(`| Permissions | ${(manifest.permissions || []).map((p) => `\`${esc(p)}\``).join(', ') || 'none'} |`);
  lines.push(`| Sites it contacts | ${((manifest.network && manifest.network.connect) || []).map((h) => `\`${esc(h)}\``).join(', ') || 'none'} |`);
  if (manifest.tablication) lines.push(`| Tab | ${esc(manifest.tablication.tab && manifest.tablication.tab.title)} (\`${esc(manifest.tablication.tab && manifest.tablication.tab.id)}\`) |`);
  if (manifest.smartTag) lines.push(`| Smart tag | \`${esc(manifest.smartTag.tagType)}\` |`);
  lines.push('');
  if (prev) {
    const before = JSON.stringify({ permissions: prev.permissions || [], network: prev.network || {} });
    const after = JSON.stringify({ permissions: manifest.permissions || [], network: manifest.network || {} });
    if (before !== after) {
      lines.push('⚠️ **What it asks for changed** since the published version:', '', '```diff');
      lines.push(`- permissions: ${(prev.permissions || []).join(', ')}`, `+ permissions: ${(manifest.permissions || []).join(', ')}`);
      lines.push(`- network: ${((prev.network && prev.network.connect) || []).join(', ')}`, `+ network: ${((manifest.network && manifest.network.connect) || []).join(', ')}`);
      lines.push('```', '');
    }
  }
  const files = fs.readdirSync(dir).filter((f) => f !== 'dist' && !f.startsWith('.'));
  const total = files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  lines.push(`<details><summary>${files.length} files, ${kb(total)}</summary>`, '');
  const statusOf = Object.fromEntries(changes.map((c) => [c.file, c.status]));
  for (const f of files.sort()) {
    const st = statusOf[f] === 'A' ? ' (added)' : statusOf[f] === 'M' ? ' (changed)' : '';
    lines.push(`- \`${esc(f)}\` ${kb(fs.statSync(path.join(dir, f)).size)}${st}`);
  }
  for (const c of changes.filter((x) => x.status === 'D')) lines.push(`- \`${esc(c.file)}\` (removed)`);
  lines.push('', '</details>', '');
  if (build) lines.push(`<sub>${esc(build)}</sub>`, '');
}

lines.push('<sub>On merge, each module here is published: to everyone on staging, and on production to the communities an admin picks (nobody until then).</sub>');
const md = lines.join('\n');
process.stdout.write(`${md}\n`);
if (process.env.MODULE_REPORT_OUT) fs.writeFileSync(process.env.MODULE_REPORT_OUT, md);
process.exit(failed ? 1 : 0);
