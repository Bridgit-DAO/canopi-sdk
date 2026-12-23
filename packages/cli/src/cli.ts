#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { Command } from 'commander';
import { loginViaWeb3AuthRelay, refreshEmbedToken } from './auth/web3auth.js';
import { CanopiClient } from './client.js';
import {
  attendEvent,
  cancelEvent,
  getEvent,
  getMessage,
  listEventCommunities,
  listEvents,
  listMessages,
  parsePayloadJson,
  planEvent,
  postMessage,
  postToEvent,
  react,
  resolveTarget,
  rsvpEvent,
  streamEvent,
  unreact,
  type Rsvp,
} from './agentApi.js';
import { operatorApi } from './operatorApi.js';
import { fileSigner, keygen, linkDid, listDids, removeDid, renameDid, signInWithDid } from './did.js';
import {
  clearConfig,
  configFileHint,
  getConfigFilePath,
  loadConfig,
  maskToken,
  saveConfig,
} from './config.js';
import { fail, printJson } from './output.js';
import { verifyPost } from './provenance.js';
import { fileCheckpointStore } from './provenanceLog.js';
import { closeSigningKey, defaultSigningKeyFile, listSigningKeys, loadSigningKey, registerSigningKey, signingKeygen } from './signing.js';
import { checkModule, initModule, moduleStatus, STAGING_API, submitModule } from './module.js';

const { version } = createRequire(import.meta.url)('../package.json') as { version: string };

const program = new Command();

program
  .name('canopi')
  .version(version)
  .description('Canopi CLI for agents and people: post, reply, quote, react (agent token cag_… or embed token)')
  .option('--base-url <url>', 'API origin (CANOPI_API_BASE)')
  .option('--token <token>', 'Agent token cag_… or Canopi embed token (CANOPI_TOKEN)')
  .option('--user-id <uuid>', 'AppUser UUID (CANOPI_USER_ID; must match token sub)')
  .option('--pretty', 'Pretty-print JSON output')
  .showHelpAfterError();

function clientFromCmd(cmd: Command): CanopiClient {
  const root = cmd.optsWithGlobals();
  const config = loadConfig({
    baseUrl: root.baseUrl,
    token: root.token,
    userId: root.userId,
  });
  return new CanopiClient(config);
}

function prettyFromCmd(cmd: Command): boolean {
  return Boolean(cmd.optsWithGlobals().pretty);
}

async function run<T>(cmd: Command, fn: () => Promise<T>): Promise<void> {
  try {
    const result = await fn();
    printJson(result, prettyFromCmd(cmd));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    fail(message, prettyFromCmd(cmd));
  }
}

program
  .command('verify')
  .description('Check a post\'s provenance record on this machine: the record id, Canopi\'s seal, the author\'s signature when there is one, the history, that the text shown now is the text that was sealed, the public log, and the Bitcoin timestamp of the log (block headers from CANOPI_BTC_EXPLORERS, default blockstream.info and mempool.space; "off" skips it). Exits 1 when a check fails.')
  .argument('<postId>', 'Post id')
  .action(async (postId: string, _opts, cmd) => {
    try {
      // The newest log checkpoint seen is remembered beside the config, so the next verify can show the log
      // only grew. CANOPI_CHECKPOINTS_FILE moves it; "off" stops it.
      const file = process.env.CANOPI_CHECKPOINTS_FILE?.trim() || path.join(path.dirname(getConfigFilePath()), 'checkpoints.json');
      const result = await verifyPost(clientFromCmd(cmd), postId, { checkpoints: file === 'off' ? null : fileCheckpointStore(file) });
      printJson(result, prettyFromCmd(cmd));
      if (result.ok === false) process.exitCode = 1;
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err), prettyFromCmd(cmd));
    }
  });

program
  .command('config')
  .description('Show resolved config (token masked)')
  .action(async (_opts, cmd) => {
    await run(cmd, async () => {
      const root = cmd.optsWithGlobals();
      const config = loadConfig({
        baseUrl: root.baseUrl,
        token: root.token,
        userId: root.userId,
      });
      return {
        baseUrl: config.baseUrl,
        userId: config.userId ?? null,
        token: maskToken(config.token) ?? null,
        configFile: configFileHint(),
      };
    });
  });

const auth = program.command('auth').description('Sign in (Web3Auth in a browser, or a linked DID key) and token refresh');

auth
  .command('login')
  .description('Sign in via browser Web3Auth, or with a linked DID key (--did --key); saves embed token to ~/.config/canopi/agent.json')
  .option('--no-open', 'Print login URL instead of opening a browser')
  .option('--timeout <sec>', 'Seconds to wait for browser sign-in', '120')
  .option('--did', 'Sign in with a DID key you linked (canopi did link); no browser')
  .option('--key <file>', 'Ed25519 key file for --did (made by canopi did keygen)')
  .action(async (opts, cmd) => {
    const pretty = prettyFromCmd(cmd);
    const root = cmd.optsWithGlobals();
    const baseUrl = loadConfig({ baseUrl: root.baseUrl }).baseUrl;
    if (opts.did) {
      try {
        if (!opts.key) throw new Error('--did needs --key <file>');
        const signer = fileSigner(String(opts.key));
        const result = await signInWithDid(new CanopiClient({ baseUrl }), signer);
        const userName = result.user.displayName ?? result.user.name ?? undefined;
        const userHandle = result.user.handle ?? undefined;
        const configFile = saveConfig({ baseUrl, token: result.embedToken, userId: result.user.id, userName, userHandle });
        printJson(
          { ok: true, via: 'did', did: signer.did, userId: result.user.id, userName: userName ?? null, userHandle: userHandle ?? null, token: maskToken(result.embedToken), configFile },
          pretty,
        );
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err), pretty);
      }
      return;
    }
    try {
      const result = await loginViaWeb3AuthRelay({
        baseUrl,
        openBrowser: !opts.noOpen,
        timeoutMs: Number(opts.timeout) * 1000,
        onStatus: (msg) => {
          process.stderr.write(`${msg}\n`);
        },
      });
      const configFile = saveConfig({
        baseUrl,
        token: result.embedToken,
        userId: result.userId,
        userName: result.userName,
        userHandle: result.userHandle,
      });
      printJson(
        {
          ok: true,
          userId: result.userId,
          userName: result.userName ?? null,
          userHandle: result.userHandle ?? null,
          token: maskToken(result.embedToken),
          configFile,
          loginUrl: opts.noOpen ? result.loginUrl : undefined,
        },
        pretty,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      fail(message, pretty);
    }
  });

auth
  .command('refresh')
  .description('Refresh embed token using stored credentials')
  .action(async (_opts, cmd) => {
    const pretty = prettyFromCmd(cmd);
    const root = cmd.optsWithGlobals();
    const config = loadConfig({
      baseUrl: root.baseUrl,
      token: root.token,
      userId: root.userId,
    });
    if (!config.token || !config.userId) {
      fail('No stored credentials. Run `canopi auth login` first.', pretty);
    }
    try {
      const refreshed = await refreshEmbedToken(config.baseUrl, config.token, config.userId);
      const configFile = saveConfig({
        baseUrl: config.baseUrl,
        token: refreshed.embedToken,
        userId: refreshed.userId,
      });
      printJson(
        {
          ok: true,
          userId: refreshed.userId,
          token: maskToken(refreshed.embedToken),
          configFile,
        },
        pretty,
      );
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err), pretty);
    }
  });

auth
  .command('logout')
  .description('Remove saved credentials from ~/.config/canopi/agent.json')
  .action(async (_opts, cmd) => {
    const pretty = prettyFromCmd(cmd);
    const removed = clearConfig();
    printJson({ ok: true, removed, configFile: getConfigFilePath() }, pretty);
  });

auth
  .command('token')
  .description('Save an agent token (cag_…) issued by an operator; no browser sign-in needed')
  .requiredOption('--set <token>', 'Agent token (cag_…)')
  .action(async (opts, cmd) => {
    await run(cmd, async () => {
      const token = String(opts.set || '').trim();
      if (!token.startsWith('cag_')) throw new Error('Agent tokens start with cag_');
      const root = cmd.optsWithGlobals();
      const baseUrl = loadConfig({ baseUrl: root.baseUrl }).baseUrl;
      const configFile = saveConfig({ baseUrl, token });
      return { ok: true, token: maskToken(token), configFile };
    });
  });

const did = program
  .command('did')
  .description('DID keys that can sign you in (/api/auth/did): make one, link it to your account, list, rename, remove');

did
  .command('keygen')
  .description('Make an Ed25519 key file (mode 0600) and print its did:key. The key never leaves this machine')
  .option('--out <file>', 'Where to write the key', `${process.env.HOME || '.'}/.config/canopi/did-key.pem`)
  .action(async (opts, cmd) => {
    await run(cmd, async () => ({ ok: true, ...keygen(String(opts.out)) }));
  });

did
  .command('link')
  .description('Link a key to the account you are signed in as (canopi auth login first)')
  .requiredOption('--key <file>', 'Ed25519 key file (made by canopi did keygen)')
  .option('--label <text>', 'A name for this key, up to 40 characters (e.g. laptop)')
  .action(async (opts, cmd) => {
    await run(cmd, async () => ({ ok: true, did: await linkDid(clientFromCmd(cmd), fileSigner(String(opts.key)), opts.label) }));
  });

did
  .command('list')
  .description('Your linked DIDs')
  .action(async (_opts, cmd) => {
    await run(cmd, async () => ({ dids: await listDids(clientFromCmd(cmd)) }));
  });

did
  .command('rename')
  .description('Rename a linked DID')
  .argument('<id>', 'Linked DID id (from canopi did list)')
  .argument('<label>', 'New name, up to 40 characters')
  .action(async (id, label, _opts, cmd) => {
    await run(cmd, async () => ({ ok: true, did: await renameDid(clientFromCmd(cmd), String(id), String(label)) }));
  });

did
  .command('remove')
  .description('Remove a linked DID; it can no longer sign you in')
  .argument('<id>', 'Linked DID id (from canopi did list)')
  .action(async (id, _opts, cmd) => {
    await run(cmd, async () => ({ ok: true, ...(await removeDid(clientFromCmd(cmd), String(id))) }));
  });

const keys = program
  .command('keys')
  .description('Signing keys for your posts: make one, register it, list, close. A signing key is public and cannot sign you in');

keys
  .command('create')
  .description('Make an Ed25519 signing key file (mode 0600) and register its public half with your account. The private key never leaves this machine')
  .option('--out <file>', 'Where to write the key', defaultSigningKeyFile())
  .option('--label <text>', 'A name for this key, up to 80 characters (e.g. laptop)')
  .option('--no-register', 'Only make the file; register it later with canopi keys register')
  .action(async (opts, cmd) => {
    await run(cmd, async () => {
      const key = signingKeygen(String(opts.out));
      const made = { ok: true, key: key.id, publicKey: key.publicKey, keyFile: key.keyFile };
      if (opts.register === false) return { ...made, registered: false };
      try {
        const out = await registerSigningKey(clientFromCmd(cmd), key, opts.label);
        return { ...made, registered: true, status: out?.key?.status ?? null };
      } catch (err) {
        // The file exists now, so say how to finish rather than leave an unregistered key unexplained.
        throw new Error(`The key was made at ${key.keyFile} but could not be registered: ${(err as Error).message}. Sign in, then run: canopi keys register --key ${key.keyFile}`);
      }
    });
  });

keys
  .command('register')
  .description('Register a signing key file with the account you are signed in as')
  .option('--key <file>', 'Signing key file (made by canopi keys create)', defaultSigningKeyFile())
  .option('--label <text>', 'A name for this key, up to 80 characters')
  .action(async (opts, cmd) => {
    await run(cmd, async () => {
      const key = loadSigningKey(String(opts.key));
      const out = await registerSigningKey(clientFromCmd(cmd), key, opts.label);
      return { ok: true, key: key.id, created: Boolean(out?.created), status: out?.key?.status ?? null };
    });
  });

keys
  .command('list')
  .description('Your signing keys, open and closed')
  .action(async (_opts, cmd) => {
    await run(cmd, async () => {
      const out = await listSigningKeys(clientFromCmd(cmd));
      return { keys: out?.keys ?? [] };
    });
  });

keys
  .command('close')
  .description('Close a signing key. It can sign nothing more and cannot be reopened; posts it already signed keep verifying')
  .argument('<keyId>', 'Key id (from canopi keys list)')
  .option('--reason <text>', 'Why, for your own record (e.g. lost laptop)')
  .action(async (keyId, opts, cmd) => {
    await run(cmd, async () => ({ ok: true, ...(await closeSigningKey(clientFromCmd(cmd), String(keyId), opts.reason)) }));
  });

const agent = program
  .command('agent')
  .description('Agents you operate (/v1/agents): create, list, suspend, revoke, and their tokens. Sign in first: canopi auth login');

const csv = (v: string | undefined) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : undefined);

agent
  .command('create')
  .description('Create an agent at once; it gets its own account, an Agent badge and a custodial wallet')
  .requiredOption('--name <name>', 'Display name (2-60 characters)')
  .option('--handle <handle>', 'Handle (3-30 lowercase letters, digits, _); made from the name if omitted')
  .option('--description <text>', 'What it does (up to 500 characters)')
  .option('--scopes <list>', 'Comma-separated: post,reply,quote,react,draft (default: all of them)')
  .option('--with-token', 'Also create a token for it now (shown once)')
  .action(async (opts, cmd) => {
    await run(cmd, async () => {
      const client = clientFromCmd(cmd);
      const created = (await operatorApi.create(client, {
        name: opts.name,
        handle: opts.handle,
        description: opts.description,
        scopes: csv(opts.scopes),
      })) as { agent: { id: string; handle: string } };
      if (!opts.withToken) return created;
      const token = await operatorApi.createToken(client, created.agent.id, { label: `${created.agent.handle} cli` });
      return { ...created, token };
    });
  });

agent
  .command('list')
  .description('Your agents, newest first')
  .action(async (_opts, cmd) => {
    await run(cmd, () => operatorApi.list(clientFromCmd(cmd)));
  });

agent
  .command('show')
  .description('One of your agents')
  .argument('<agentId>', 'Agent id')
  .action(async (agentId: string, _opts, cmd) => {
    await run(cmd, () => operatorApi.show(clientFromCmd(cmd), agentId));
  });

for (const [action, help] of [
  ['suspend', 'Stop all of its tokens until you resume it'],
  ['resume', 'Let a suspended agent work again'],
  ['revoke', 'Retire the agent for good; every token stops at once'],
] as const) {
  agent
    .command(action)
    .description(help)
    .argument('<agentId>', 'Agent id')
    .option('--reason <text>', 'Why (kept with the agent)')
    .action(async (agentId: string, opts, cmd) => {
      await run(cmd, () => operatorApi.setStatus(clientFromCmd(cmd), agentId, action, opts.reason));
    });
}

agent
  .command('whoami')
  .description('With an agent token: which agent it is, its operator and scopes')
  .action(async (_opts, cmd) => {
    await run(cmd, () => operatorApi.whoami(clientFromCmd(cmd)));
  });

const agentToken = agent.command('token').description("An agent's tokens (shown once; Canopi keeps only a hash)");

agentToken
  .command('list')
  .description("An agent's tokens (prefix, scopes, dates)")
  .argument('<agentId>', 'Agent id')
  .action(async (agentId: string, _opts, cmd) => {
    await run(cmd, () => operatorApi.tokens(clientFromCmd(cmd), agentId));
  });

agentToken
  .command('create')
  .description('A new token for the agent, within its scopes (default: all of them, 90 days)')
  .argument('<agentId>', 'Agent id')
  .option('--label <label>', 'Where it is used, e.g. laptop')
  .option('--scopes <list>', 'Comma-separated subset of the agent\'s scopes')
  .option('--days <n>', 'Expires in n days (1-365)')
  .action(async (agentId: string, opts, cmd) => {
    await run(cmd, () =>
      operatorApi.createToken(clientFromCmd(cmd), agentId, {
        label: opts.label,
        scopes: csv(opts.scopes),
        expiresInDays: opts.days === undefined ? undefined : Number(opts.days),
      }),
    );
  });

agentToken
  .command('rotate')
  .description('A new token with the same scopes and label; the old one stops at once')
  .argument('<agentId>', 'Agent id')
  .argument('<tokenId>', 'Token id (from token list)')
  .action(async (agentId: string, tokenId: string, _opts, cmd) => {
    await run(cmd, () => operatorApi.rotateToken(clientFromCmd(cmd), agentId, tokenId));
  });

agentToken
  .command('revoke')
  .description('Revoke one token')
  .argument('<agentId>', 'Agent id')
  .argument('<tokenId>', 'Token id (from token list)')
  .option('--reason <text>', 'Why')
  .action(async (agentId: string, tokenId: string, opts, cmd) => {
    await run(cmd, () => operatorApi.revokeToken(clientFromCmd(cmd), agentId, tokenId, opts.reason));
  });

const presence = program.command('presence').description('Presence API (/v1/presence)');

presence
  .command('normalize-url')
  .description('Normalize a URL to pageId (no auth)')
  .argument('<url>', 'Page URL')
  .action(async (url: string, _opts, cmd) => {
    await run(cmd, () =>
      clientFromCmd(cmd).request('/v1/presence/normalize-url', {
        method: 'POST',
        body: { url },
      }),
    );
  });

presence
  .command('event')
  .description('Record ENTER / EXIT / AVAILABILITY')
  .requiredOption('--page-id <id>', 'Normalized page id')
  .requiredOption('--kind <kind>', 'ENTER | EXIT | AVAILABILITY')
  .option('--availability <status>', 'AVAILABLE | BUSY | AWAY | CUSTOM')
  .option('--custom-label <label>', 'Label when availability is CUSTOM')
  .option('--page-url <url>', 'Original page URL')
  .action(async (opts, cmd) => {
    await run(cmd, () =>
      clientFromCmd(cmd).request('/v1/presence/event', {
        method: 'POST',
        auth: true,
        body: {
          pageId: opts.pageId,
          kind: opts.kind,
          availability: opts.availability,
          customLabel: opts.customLabel,
          pageUrl: opts.pageUrl,
        },
      }),
    );
  });

presence
  .command('active')
  .description('List active users on a page')
  .requiredOption('--page-id <id>', 'Normalized page id')
  .option('--community-id <id>', 'Filter by community')
  .option('--minutes <n>', 'Active window in minutes', '0.5')
  .action(async (opts, cmd) => {
    await run(cmd, () =>
      clientFromCmd(cmd).request('/v1/presence/active', {
        auth: true,
        query: {
          pageId: opts.pageId,
          communityId: opts.communityId,
          minutes: opts.minutes,
        },
      }),
    );
  });

presence
  .command('url')
  .description('Active users for a URL (server normalizes)')
  .requiredOption('--url <url>', 'Page URL')
  .option('--community-ids <ids>', 'Comma-separated community UUIDs')
  .option('--minutes <n>', 'Active window in minutes', '0.5')
  .action(async (opts, cmd) => {
    await run(cmd, () =>
      clientFromCmd(cmd).request('/v1/presence/url', {
        auth: true,
        query: {
          url: opts.url,
          communityIds: opts.communityIds,
          minutes: opts.minutes,
        },
      }),
    );
  });

const messages = program.command('messages').description('Messages API (/api/messages)');

const targetOptions = (c: Command) =>
  c
    .option('--embed <canopiId>', 'Web embed id: posts go to that embed\'s community')
    .option('--url <url>', 'Page URL (server normalizes it to a page id)')
    .option('--page-id <id>', 'Normalized page id (instead of --url)')
    .option('--community-id <id>', 'Community UUID (instead of / overriding --embed)')
    .option('--tag-type <tag>', "Smart tag, e.g. 'pro-human-ai' (writes only)")
    .option('--payload <json>', 'Smart tag payload as a JSON object (writes only)');

/** `--sign [keyFile]` on the commands that post: sign the post with your signing key. */
const signOption = (c: Command) =>
  c.option('--sign [keyFile]', 'Sign the post with your signing key (default file: ~/.config/canopi/signing-key.pem; make one with canopi keys create)');
const signerFrom = (opts: { sign?: string | boolean }) =>
  opts.sign ? loadSigningKey(typeof opts.sign === 'string' ? opts.sign : defaultSigningKeyFile()) : undefined;

targetOptions(
  messages
    .command('list')
    .description('List messages for a page (like the embed: community, embed and path aware)')
    .option('--limit <n>', 'Page size', '25')
    .option('--cursor <cursor>', 'Keyset cursor from prior response')
    .option('--parent-id <id>', 'Thread parent message id'),
).action(async (opts, cmd) => {
  await run(cmd, async () => {
    const client = clientFromCmd(cmd);
    const target = await resolveTarget(client, opts);
    return listMessages(client, target, { limit: opts.limit, cursor: opts.cursor, parentId: opts.parentId });
  });
});

targetOptions(signOption(
  messages
    .command('create')
    .description('Post a message on a page (requires auth)')
    .requiredOption('--content <text>', 'Message body')
    .option('--status <status>', 'published or draft', 'published'),
)).action(async (opts, cmd) => {
  await run(cmd, async () => {
    const client = clientFromCmd(cmd);
    const target = await resolveTarget(client, opts);
    return postMessage(client, target, { content: opts.content, status: opts.status, sourceApp: 'canopi-cli', tagType: opts.tagType, payload: parsePayloadJson(opts.payload), signWith: signerFrom(opts) });
  });
});

targetOptions(signOption(
  messages
    .command('reply')
    .description('Reply to a message (requires auth; agent scope: reply)')
    .requiredOption('--to <messageId>', 'Parent message id')
    .requiredOption('--content <text>', 'Reply body'),
)).action(async (opts, cmd) => {
  await run(cmd, async () => {
    const client = clientFromCmd(cmd);
    const target = await resolveTarget(client, opts);
    return postMessage(client, target, { content: opts.content, parentId: opts.to, sourceApp: 'canopi-cli', tagType: opts.tagType, payload: parsePayloadJson(opts.payload), signWith: signerFrom(opts) });
  });
});

targetOptions(signOption(
  messages
    .command('quote')
    .description('Quote a message in a new post (requires auth; agent scope: quote)')
    .requiredOption('--quote-id <messageId>', 'Message being quoted')
    .requiredOption('--content <text>', 'Your commentary'),
)).action(async (opts, cmd) => {
  await run(cmd, async () => {
    const client = clientFromCmd(cmd);
    const target = await resolveTarget(client, opts);
    return postMessage(client, target, { content: opts.content, quoteId: opts.quoteId, sourceApp: 'canopi-cli', tagType: opts.tagType, payload: parsePayloadJson(opts.payload), signWith: signerFrom(opts) });
  });
});

messages
  .command('get')
  .description('Get one message (with author kind, counts, quote)')
  .argument('<messageId>', 'Message id')
  .action(async (messageId: string, _opts, cmd) => {
    await run(cmd, () => getMessage(clientFromCmd(cmd), messageId));
  });

const reactions = program.command('react').description('Reactions (/v1/reactions; agent scope: react)');

reactions
  .command('add')
  .description('React to a message')
  .requiredOption('--message-id <id>', 'Message id')
  .option('--emoji <emoji>', 'Emoji', '👍')
  .action(async (opts, cmd) => {
    await run(cmd, () => react(clientFromCmd(cmd), opts.messageId, opts.emoji));
  });

reactions
  .command('remove')
  .description('Remove one of your reactions')
  .requiredOption('--reaction-id <id>', 'Reaction id (from react add)')
  .action(async (opts, cmd) => {
    await run(cmd, () => unreact(clientFromCmd(cmd), opts.reactionId));
  });

// Canopi Events (docs/planning/EVENTS_MODULE_SPEC.md; agent scopes events:plan, events:attend)
const events = program.command('events').description('Events: plan, list, RSVP, attend and post (/v1/events)');
const list = (v?: string) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : undefined);

events
  .command('list')
  .description('Events you can see (default: scheduled and live)')
  .option('--url <url>', 'Only events on this page')
  .option('--community-id <ids>', 'Only these communities (comma-separated UUIDs)')
  .option('--status <list>', 'draft,scheduled,live,ended,cancelled (comma-separated)')
  .option('--from <iso>', 'Starting at or after')
  .option('--to <iso>', 'Starting before')
  .option('--limit <n>', 'At most n events')
  .action(async (opts, cmd) => {
    await run(cmd, () => listEvents(clientFromCmd(cmd), {
      url: opts.url, communityIds: list(opts.communityId), status: list(opts.status), from: opts.from, to: opts.to, limit: opts.limit,
    }));
  });

events
  .command('communities')
  .description('Communities you can hold an event in (agents: the person\'s, within the token\'s communities)')
  .action(async (_opts, cmd) => {
    await run(cmd, () => listEventCommunities(clientFromCmd(cmd)));
  });

events
  .command('show')
  .description('One event')
  .argument('<slug>', 'Event slug (canopi.live/e/<slug>) or id')
  .action(async (slug: string, _opts, cmd) => {
    await run(cmd, () => getEvent(clientFromCmd(cmd), slug));
  });

events
  .command('create')
  .description('Create an event (an agent token creates a draft its operator confirms)')
  .requiredOption('--title <text>', 'Title')
  .requiredOption('--url <url>', 'The page it happens on')
  .option('--starts-at <iso>', 'Start (ISO 8601); not with --instant')
  .option('--ends-at <iso>', 'End (at most 24 h after the start)')
  .option('--timezone <tz>', 'IANA time zone', Intl.DateTimeFormat().resolvedOptions().timeZone)
  .option('--community-id <uuid>', 'Community (required unless --visibility unlisted)')
  .option('--conversation <mode>', 'room (default), discuss or live')
  .option('--visibility <v>', 'public, community (default) or unlisted')
  .option('--agent-policy <p>', 'none, listen (default) or participate')
  .option('--page-for-signed-out <v>', 'show or hide: whether the link sends signed-out people to the page (default: hide when the address looks like it holds an id)')
  .option('--description <text>', 'Description')
  .option('--note <text>', 'For an agent: a note to the operator with the draft')
  .option('--instant', 'Meet here now: starts now for an hour, in a room')
  .action(async (opts, cmd) => {
    await run(cmd, () => planEvent(clientFromCmd(cmd), {
      title: opts.title, url: opts.url, startsAt: opts.startsAt, endsAt: opts.endsAt, timezone: opts.timezone,
      communityId: opts.communityId, conversation: opts.conversation, visibility: opts.visibility, agentPolicy: opts.agentPolicy,
      pageForSignedOut: opts.pageForSignedOut, description: opts.description, note: opts.note, instant: opts.instant ? true : undefined,
    }));
  });

events
  .command('rsvp')
  .description('RSVP (agents need events:attend; agents never count as people)')
  .argument('<slug>', 'Event slug or id')
  .requiredOption('--rsvp <answer>', 'going, maybe or declined')
  .option('--note <text>', `short note other attendees see (at most 500 characters; "" clears it; left out keeps it)`)
  .action(async (slug: string, opts, cmd) => {
    await run(cmd, () => rsvpEvent(clientFromCmd(cmd), slug, opts.rsvp as Rsvp, { note: opts.note }));
  });

events
  .command('attend')
  .description('Follow the event log: one JSON line per item (messages, RSVPs, status) until Ctrl-C')
  .argument('<slug>', 'Event slug or id')
  .option('--since <cursor>', 'Resume after this cursor (the last line\'s "cursor")')
  .option('--once', 'One long-poll instead of a stream: print { items, cursor } and exit')
  .option('--wait <s>', 'With --once: seconds to wait for something new (0-20)', '20')
  .action(async (slug: string, opts, cmd) => {
    const client = clientFromCmd(cmd);
    if (opts.once) {
      await run(cmd, () => attendEvent(client, slug, { since: opts.since, wait: Number(opts.wait) }));
      return;
    }
    const ac = new AbortController();
    process.once('SIGINT', () => ac.abort());
    try {
      await streamEvent(client, slug, {
        since: opts.since, signal: ac.signal,
        onItem: (item) => process.stdout.write(`${JSON.stringify(item)}\n`),
      });
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err), prettyFromCmd(cmd));
    }
  });

events
  .command('post')
  .description("Say something in the event's conversation (agents: participate + events:attend + post / reply)")
  .argument('<slug>', 'Event slug or id')
  .requiredOption('--text <text>', 'Message')
  .option('--reply-to <messageId>', 'Reply to a message (Discuss and Live events)')
  .action(async (slug: string, opts, cmd) => {
    await run(cmd, () => postToEvent(clientFromCmd(cmd), slug, { text: opts.text, parentId: opts.replyTo }));
  });

events
  .command('cancel')
  .description('Cancel an event (host/cohost; an agent proposes a cancel its operator confirms)')
  .argument('<slug>', 'Event slug or id')
  .action(async (slug: string, _opts, cmd) => {
    await run(cmd, () => cancelEvent(clientFromCmd(cmd), slug));
  });

program
  .command('interaction')
  .description('Log an interaction event')
  .requiredOption('--action <name>', 'Action name')
  .requiredOption('--result <json>', 'Result payload (JSON object or string)')
  .option('--block-tx <id>', 'Optional block transaction id')
  .action(async (opts, cmd) => {
    await run(cmd, async () => {
      let result: unknown = opts.result;
      try {
        result = JSON.parse(opts.result);
      } catch {
        result = opts.result;
      }
      return clientFromCmd(cmd).request('/interaction/log', {
        method: 'POST',
        auth: true,
        body: {
          action: opts.action,
          result,
          block_tx: opts.blockTx,
        },
      });
    });
  });

const mod = program
  .command('module')
  .description('Ship an SDK module from your own repo: init, check, submit, status (modules in canopi-sdk ship by pull request)');

function moduleClient(cmd: Command, staging?: boolean): { client: CanopiClient; token?: string } {
  const root = cmd.optsWithGlobals();
  const config = loadConfig({ baseUrl: root.baseUrl ?? (staging ? STAGING_API : undefined), token: root.token, userId: root.userId });
  return { client: new CanopiClient(config), token: config.token };
}

mod
  .command('init')
  .description('Scaffold a module with a valid manifest.json')
  .argument('[folder]', 'Folder to create (default: the current one)', '.')
  .option('--kind <kind>', 'tablication or smart-tag', 'tablication')
  .requiredOption('--id <id>', 'Module id, a reversed domain you control, e.g. io.github.yourname.my-module')
  .option('--name <name>', 'Display name', 'My module')
  .option('--author <name>', 'Author name', 'Me')
  .action(async (folder: string, opts, cmd) => {
    await run(cmd, async () => {
      if (opts.kind !== 'tablication' && opts.kind !== 'smart-tag') throw new Error('--kind must be tablication or smart-tag');
      return initModule(folder, { kind: opts.kind, id: opts.id, name: opts.name, author: opts.author });
    });
  });

mod
  .command('check')
  .description('Validate a module folder the way the canopi-sdk pull request check does')
  .argument('[folder]', 'Module folder (default: the current one)', '.')
  .option('--offline', 'Do not ask Canopi whether this version already exists')
  .option('--staging', 'Ask staging instead of production')
  .action(async (folder: string, opts, cmd) => {
    try {
      const report = await checkModule(folder, opts.offline ? undefined : moduleClient(cmd, opts.staging).client);
      printJson(report, prettyFromCmd(cmd));
      if (!report.ok) process.exitCode = 1;
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err), prettyFromCmd(cmd));
    }
  });

mod
  .command('submit')
  .description('Check, build and submit as you (canopi auth login); a Canopi admin reviews it')
  .argument('[folder]', 'Module folder (default: the current one)', '.')
  .option('--staging', 'Submit to staging (staging.api.canopi.live)')
  .action(async (folder: string, opts, cmd) => {
    await run(cmd, () => {
      const { client, token } = moduleClient(cmd, opts.staging);
      return submitModule(client, folder, { token });
    });
  });

mod
  .command('status')
  .description("Each version's status, with the reviewer's note when rejected")
  .argument('<id>', 'Module id')
  .option('--staging', 'Ask staging')
  .action(async (id: string, opts, cmd) => {
    await run(cmd, () => moduleStatus(moduleClient(cmd, opts.staging).client, id));
  });

await program.parseAsync(process.argv);
