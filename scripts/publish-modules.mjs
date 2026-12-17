#!/usr/bin/env node
/**
 * Publish the modules changed by a push to master (run by .github/workflows/modules-publish.yml).
 *
 *   API=https://staging.api.canopi.live BEFORE=<sha> node scripts/publish-modules.mjs
 *
 * For each changed module folder: build it (scripts/build-module.mjs), get a GitHub OIDC token whose
 * audience is the API's origin, and POST it to <API>/v1/sdk/modules/versions/from-repo. Canopi checks
 * the token and publishes; a version that is already published comes back unchanged. Writes one line
 * per module to the job summary. Exits 1 if any module failed.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const API = String(process.env.API || '').replace(/\/$/, '');
const BEFORE = process.env.BEFORE || '';
const SHA = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const REPO = process.env.GITHUB_REPOSITORY || 'Bridgit-DAO/canopi-sdk';
if (!/^https:\/\/[a-z0-9.-]+$/.test(API)) {
  console.error('API must be an https origin');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function moduleDirs() {
  const zero = !BEFORE || /^0+$/.test(BEFORE);
  const files = zero
    ? fs.readdirSync('modules').map((d) => `modules/${d}/manifest.json`)
    : git('diff', '--name-only', `${BEFORE}..${SHA}`, '--', 'modules/').split('\n').filter(Boolean);
  const dirs = new Set(files.map((f) => f.split('/').slice(0, 2).join('/')));
  return [...dirs].filter((d) => fs.existsSync(path.join(d, 'manifest.json'))).sort();
}

async function oidcToken(audience) {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const bearer = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !bearer) throw new Error('no OIDC token available (the workflow needs id-token: write)');
  const res = await fetch(`${url}&audience=${encodeURIComponent(audience)}`, { headers: { Authorization: `Bearer ${bearer}` } });
  if (!res.ok) throw new Error(`OIDC token request failed: ${res.status}`);
  return (await res.json()).value;
}

async function prNumber() {
  if (!process.env.GH_TOKEN) return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits/${SHA}/pulls`, {
      headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const prs = await res.json();
    const merged = prs.find((p) => p.merged_at) || prs[0];
    return merged ? merged.number : null;
  } catch {
    return null;
  }
}

const summary = [];
let failed = false;
const dirs = moduleDirs();
if (!dirs.length) {
  console.log('No module folders changed.');
  process.exit(0);
}
const pr = await prNumber();
const token = await oidcToken(API);
summary.push(`### Published to ${API}${pr ? ` (PR #${pr})` : ''}`, '');

for (const dir of dirs) {
  try {
    execFileSync('node', ['scripts/build-module.mjs', dir], { stdio: 'inherit' });
    const submission = JSON.parse(fs.readFileSync(path.join(dir, 'dist', 'submission.json'), 'utf8'));
    const res = await fetch(`${API}/v1/sdk/modules/versions/from-repo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...submission, source: { pr } }),
    });
    const body = await res.json().catch(() => ({}));
    const label = `\`${submission.manifest.id}\` ${submission.manifest.version}`;
    if (!res.ok) {
      failed = true;
      summary.push(`- ❌ ${label}: ${res.status} ${body.error || ''}${body.hint ? ` (${body.hint})` : ''}`);
      console.error(`${label}: ${res.status}`, body);
      continue;
    }
    const reach = body.reach
      ? body.reach.reach === 'everyone' ? 'everyone sees it' : `${body.reach.communities.length + body.reach.sets.length ? 'its chosen communities see it' : 'nobody sees it yet: pick communities on the admin page'}`
      : '';
    summary.push(`- ✅ ${label}: ${body.unchanged ? 'already published' : 'published'}${reach ? `; ${reach}` : ''}`);
    console.log(`${label}: ${body.unchanged ? 'unchanged' : 'published'}`);
  } catch (e) {
    failed = true;
    summary.push(`- ❌ \`${dir}\`: ${e.message}`);
    console.error(dir, e);
  }
}

if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
console.log(summary.join('\n'));
process.exit(failed ? 1 : 0);
