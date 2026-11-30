# & (The & Company) MCP: Canopi opportunity evaluation

Link: https://docs.and.com/mcp · Evaluated 2026-11-07 with the `canopi-opportunity` skill (Phase A only), checked against the meta-layer knowledge base.

## Summary and verdict: **Pilot**, with one partner blocker

& is a consumer identity-and-relationships network. Its people are "andees", and each one has a **&tag**. Its MCP server lets an outside client do four things for one signed-in andee: ask synthesized questions about the andee and their connections, discover other andees, manage connections, and send and answer **peer questions** between connected andees.

The proposed fit for Canopi is **"Ask my people"**. From any page, you ask the people you know, through &, about what you're reading. A public **`network-ask` smart tag** marks the page with your question and, later, your own takeaway. It never carries anyone else's answer.

The blocker: `mcp.and.com/mcp` does not answer CORS preflights (OPTIONS → 404), so a sandboxed tablication can't call it. & would have to add CORS. Everything else checks out: sign-in works from the frame, and the manifests validate.

Score: 19/30. Value 3 · DP alignment 4 · Feasibility 2 · Build cost 4 · Strategic 3 · Risk 3.

## What it is (from the docs)
- Endpoint `https://mcp.and.com/mcp`: Streamable HTTP, stateless, bearer token on every request. It proxies to `api.and.com`, which applies authorization and visibility. [/mcp, /mcp/protocol]
- OAuth 2.1: auth code + PKCE (S256), **device authorization**, refresh tokens, dynamic client registration for public clients. Sign-in means scanning a QR code with the & mobile app. [/mcp/authentication, /mcp/installation]
- Default public scopes: `signals:ask`, `signals:write`, `connections:read`, `connections:write`. Evidence scopes are reserved for &'s own agent turn. [/mcp/authentication]
- Public tools: `ask_question`, `find_andees`, `andee_read`, `identity_write`, `connections_*`, `ask_andee`, `questions_pending/list/answer/reject/withdraw`. [/mcp/tools]
- Third-party clients get public signals only. `ask_question` returns a synthesized answer, never raw identity rows. [/mcp/identity]
- MCP Apps UI resource: `ui://ampersand/andee-card.html`. [/mcp/mcp-apps]

## Live probe results (unauthenticated, 2026-11-07)
| Probe | Result |
|---|---|
| `GET mcp.and.com/health` | 200 `{"status":"ok", buildIdentity…}` |
| `GET mcp.and.com/.well-known/oauth-protected-resource` | Scopes: `signals:ask, signals:write, identity:read, signals:raw_read, signals:evidence_read, connections:read, connections:write` |
| `GET api.and.com/.well-known/oauth-authorization-server` | Has `device_authorization_endpoint`; grants `authorization_code, refresh_token, device_code`; token auth `none` (public clients) |
| `OPTIONS api.and.com/oauth/token` and `/oauth/device_authorization`, Origin `null` | **204, `access-control-allow-origin: *`**, Authorization header allowed |
| `OPTIONS mcp.and.com/mcp`, Origin `null` | **404, no CORS headers** ← blocker |
| `POST mcp.and.com/mcp` without a token | 401 with `WWW-Authenticate` pointing at the resource metadata (as documented) |

Docs drift: the live metadata advertises `identity:read` and `profile:read`, which the docs (updated Sep 15) don't mention. It does not advertise `loops:read` or `loops:write`, which the docs do.

## Fit check (Canopi SDK)
| Constraint | Result |
|---|---|
| Sandboxed frame: no popups, no redirects | **Pass.** Use the device-code grant: the frame shows a code or QR, and the person approves in the & app |
| `network.connect` | **Pass.** `api.and.com`, `mcp.and.com` (2 of 10) |
| CORS for an opaque origin | **Auth passes; MCP fails (needs partner)** |
| Partner token storage | **Pass.** `storage:module` is `chrome.storage.local` on the device (`presence/src/sdk/tablicationLoader.ts`); nothing reaches Canopi servers |
| Person posts | **Pass.** `tags.compose` opens the composer; the person posts |
| Declarative smart tag | **Pass.** Drafts validate with `@canopi-sdk/manifest` (`draft/*.manifest.json`, ok, no warnings) |
| Ids / reserved names | **Pass.** `network-ask` is not reserved (`question` is, which is why the tag isn't called that) |

## Integration points × Desirable Properties
| # | Integration point | Canopi surface | DPs advanced | DPs at risk → mitigation | Needs from & |
|---|---|---|---|---|---|
| 1 | Device-code OAuth (`api.and.com`) | Tablication sign-in | **DP1 – Federated Authentication & Accountability**: a second, independent identity provider attached to the Canopi person. **DP13 – AI Containment**: request only `signals:ask connections:read connections:write` | **DP4**: a refresh token on the device. Keep it in memory by default, with an opt-in "remember on this device" and a sign-out that clears it | Nothing (CORS verified) |
| 2 | `ask_question` ("who among my connections knows about *<page title>*?") | Tablication | **DP8 – Collaborative Environment and Meta-Communities**: brings your own network to any page. **DP11 – Safe and Ethical AI**: synthesized answers, no raw rows to third parties | **DP4**: the page URL and title go to &. Send only on a click, and show the exact text before sending | CORS on `/mcp` |
| 3 | `ask_andee` + `questions_list` | Tablication + `network-ask` smart tag | **DP8**; **DP18 – Feedback Loops and Reputation**: a question gets a visible status (asked → answered → closed); **DP15 – Security and Provenance**: the tag is a Canopi post with supersede lineage, so status updates are revisions, not edits | **DP4**: an answer was given to one person. The tag carries only the question and *the asker's own* takeaway, never the answer text (and `questions_list` doesn't return answer text anyway) | CORS on `/mcp` |
| 4 | `questions_pending` / `questions_answer` / `questions_reject` | Tablication (an inbox; badge count via `ui:badge`) | **DP2 – Participant Agency and Empowerment**: answer or decline where you already are. **DP7 – Simplicity and Interoperability** | **DP4**: answering also writes into your & identity-review queue. Say so next to the Send button | CORS on `/mcp` |
| 5 | &tag as a personal identifier (`andee_read`) | `askerTag` field on the smart tag | **DP5 – Decentralized Namespace**: a portable personal identifier next to the Canopi handle | **DP1**: v0.1 can't verify it, so it's self-declared. Either label it so or drop it; a verified link belongs with the DID account-link work (spec PR #383) | Nothing for now |
| 6 | `identity_write` | **Not used** | – | **DP4**: & means it for exact statements made in its own chat. Writes from MCP clients go pending. Saving facts from pages would be inferred identity | – |
| 7 | MCP Apps andee card | **Park** | DP7 | Canopi isn't an MCP Apps host | – |
| 8 | Canopi agents (Moltlayer) as & clients | **Park** | DP8, DP12 | **DP13**: an agent would need a person's & token. Not without a consent design | – |
| 9 | Pattern to learn from: & mints a short-lived MCP session per agent turn and discards it | Design note for Canopi agents | **DP13 – AI Containment**, **DP14 – Trust and Transparency** | – | – |

## Knowledge-base check (meta-layer KB)
Sources: the DP book chapters `desirableproperties-book/content/local/dp*.md` (23 DPs, Gov Hub rails), `docs/meta_layer_rag.md`, and the community submissions in `data/compiled/allstructured.json`.

**Meta-layer primitives:** Meta-Communities (your own network, brought to any page), Smart Tags (the RAG primer lists "consent prompts" as a smart-tag use), and Safe Digital Space (a person, not an agent, asks and posts).

| Condition | Status | Design consequence |
|---|---|---|
| DP4 §3.6 / §13.9 Context separation: correlation across contexts needs an explicit act | **Mitigated** | Sending a page URL to & links browsing to an &-identity. So: never send in the background. Each question is one click, with a preview of exactly what's sent (URL, title, question). No page context is sent at sign-in or on tab open. |
| DP4 §13.1 Purpose binding | **Mitigated** | One declared purpose ("ask my connections this question"), shown at sign-in. Only `signals:ask connections:read connections:write`; never `signals:write`, except when answering (see next row). |
| DP4 §13.6 Inference governance | **Partner-side risk, disclosed** | `questions_answer` turns an answer into an identity signal in the answerer's & review queue. The Inbox says so before Send. |
| DP4 §13.5 Retention / revocation with receipts | **Partly passes** | Our side: the token is kept in memory by default and sign-out clears it. & publishes no `revocation_endpoint` and no question-retention policy → **partner ask** |
| DP5 §21.3 Explicit state signaling, §21.6 Anti-spoofing | **Would fail with `askerTag`** | **Dropped `askerTag` from the draft.** A self-declared &tag can't carry a verified state. Bring it back once a verified link exists (with the DID link-only work, spec PR #383). |
| DP1 §19.2 Verifiable action attribution, §19.6 Human vs AI differentiation | **Passes** | The person posts the tag (`tags.compose`), so it's attributed to their Canopi account. Questions to & are sent by the person, from a click. |
| DP8 §16.7 Auditability and contestability | **Passes** | Status changes are supersede revisions with lineage. Votes and community acceptance work through the standard smart-tag endpoints. |
| DP22 §30.1 Durable reference, §30.12 Separation of artifact and interpretation | **Passes** | The question (artifact) and the asker's takeaway (interpretation) are separate fields. The record lives in Canopi and survives & changing or leaving. |
| DP13 AI Containment | **Passes** | No Canopi AI in the loop. &'s synthesis is labeled "Answer from &" in the UI. |

**Community submissions this design follows:**
- *Secure, Organic Community Formation on the Meta-layer*, DP1 extension "Decentralized Discovery with Privacy Guarantees: no reliance on public directories" → v0.1 doesn't use `find_andees` (a directory search). You ask only people you're already connected to.
- *Layered Transparency and Co-Presence for Metaweb Navigation*, DP4 clarification "Interactive Data Awareness Overlays" → the send preview shows exactly what leaves the device.
- *Chromium Reputation Provider Framework*, DP14 "Decentralized Trust Signal Interpretation" (pluralistic providers) → `network` is an enum, so & is one network among future ones, not *the* network.

## Proposed shape (drafts validate)
- **`live.canopi.network-ask-tag`**, smart tag `network-ask`: `question`, `status` (indexed enum), `network` (indexed enum, `and` for now, so other networks can come later), optional `takeaway` (`askerTag` dropped per DP5 §21.3/§21.6). Hover popover; clicking opens the tablication. → `draft/network-ask-tag.manifest.json`
- **`live.canopi.ask-my-people`**, tablication "Ask" 🤝: permissions `page:context storage:module ui:badge tags:compose tags:read:network-ask`; `network.connect: api.and.com, mcp.and.com`. Screens: Sign in with & (device code) → Ask about this page (preview what's sent) → My questions (status, with a "Post a marker" or "Update my takeaway" button that opens the composer) → Inbox (questions to me). → `draft/ask-my-people.manifest.json`
- Estimated build after CORS: about 2 days, for a small JSON-RPC MCP client, the device flow, 4 screens, and a stub-bridge preview with screenshots.

## Blockers
1. **CORS on `mcp.and.com/mcp`** for `Origin: null` (or `*`), allowing `Authorization, Content-Type, Accept` and `Mcp-Protocol-Version`, like `api.and.com` already does. Fallback: a stateless relay we host. I advise against it, because it would put Canopi in the path of other people's & tokens (DP4).

## Owner decisions
1. Pilot: go or no?
2. Who asks & for CORS (and whether this becomes a partnership conversation), or approve the relay fallback.
3. ~~askerTag~~: dropped by the knowledge-base check (DP5 §21.3/§21.6). Bring it back only with a verified link.
4. Default token handling: memory only (recommended), or remembered on the device.

## Partner asks (for &)
- CORS on `/mcp` as above.
- A token revocation endpoint and a retention policy for questions (DP4 §13.5).
- Confirm third parties may use dynamic client registration and public scopes in a browser extension (terms not found in public docs: **unverified**).
- Is there a user base or region overlap with Canopi's communities? (**Unknown.**)

## Sources
docs.and.com/mcp · /mcp/tools · /mcp/authentication · /mcp/identity · /mcp/questions · /mcp/connections · /mcp/protocol · /mcp/installation · /mcp/mcp-apps · docs.and.com/llms.txt · live probes above · Canopi SDK docs `~/repos/canopi/docs-site/sdk/*` · `~/repos/canopi/presence/src/sdk/tablicationLoader.ts` · DP canon `~/repos/desirable-properties/docs/desirable_properties.md`

## Addendum: verifying a person's &tag (2026-11-07)
- **Can it be verified?** Yes, through & sign-in. Approving the device code in the & app proves the person controls that &tag. Canopi then reads the caller's own &tag back from &.
- **Can't be verified offline:** & publishes no JWKS, OIDC discovery, userinfo, introspection or revocation endpoint (all 404). Its MCP and API share an HMAC token secret (/mcp/installation). Canopi has to call & with the token.
- **Undocumented endpoints:** `api.and.com/v1/me` and `/v1/profile` exist (401 without a token, not 404). What they return is **unverified**; finding out takes one real sign-in. The `profile:read` scope is advertised but undocumented.
- **Where it has to live:** in Canopi core, not the SDK. Anything a tablication writes into a smart tag is self-declared. So: Canopi's server runs the device flow with the smallest scope, reads the &tag, stores a link {account, &tag, verifiedAt, method:"and-oauth"}, and **throws the token away** (DP4 §13.1/§13.5). Badges come from that link, never from the tag payload. It shows a state of verified, stale or unlinked (DP5 §21.3). This is the same linked-identity, link-only shape as the DID spec (canopi#383).
- **Open questions:** can &tags be renamed or transferred, and when should a link be re-verified (DP5 §21.4/§21.7)? & terms for third-party sign-in are still unchecked.

### Test sign-in results (2026-11-07, owner's own & account, 2 rounds, tokens never stored)
- **Device-code flow is broken on &'s side:** the `verification_uri` `and.com/pair/<code>` returns 404, and the iOS app-links file covers only `/oauth-consent` and `/chat`. Dynamic client registration also rejects `device_code` as a grant type, although the metadata advertises it. → The tablication can't sign in that way today (**partner ask**).
- **Auth code + PKCE works:** consent goes through `and.com/oauth/consent` with a QR code scanned in the app. Tokens are **JWTs** (HMAC, no published keys) valid for 600 s, with refresh tokens. Claims: `sub` (a stable andee id), `sid`, `thid`, `scope`, `clientId`. **There is no &tag claim.** The granted scopes matched the request.
- **No self-profile route for third parties:** `/v1/me` and `/v1/profile` return 401 to OAuth tokens; `/v1/andees/me` and `/v1/identity/me` return 404.
- **Candidate verification method (untested):** the person states their &tag; Canopi calls `andee_read{tag}` with their token and checks that the returned andee id equals the token's `sub` (or that `connectionStatus` says self). `identity_read` would also work, but it needs `identity:read` and returns private facts, which fails the DP4 §13.1 purpose-binding test. **Partner ask:** an &tag claim in the token, or a minimal `whoami`.
- **Docs drift and possible exposure (report to &, owner's call):** `tools/list` for a token with public scopes (`profile:read signals:ask connections:read`) **lists** `identity_read`, `photo_evidence_read`, `place_evidence_read` and `suggestion_feedback_read`, which the docs say aren't registered for public clients. It also lists undocumented tools with **no security scheme**: `bibliography_ask`, `web_search`, `image_search`, `web_presence_adjudicate`. **None were called.** Whether their handlers refuse the call is unknown.
- **Leftovers:** a test client "Canopi tag-link test" (`2722d155-…`) is registered at &, and two grants were approved. There's no revocation endpoint, so the refresh tokens (which we didn't keep) stay valid on &'s side until & expires them. The owner can remove the grants in the & app if it lists them.

### Round 3: the tag-to-id check WORKS (2026-11-07)
- Scopes: `signals:ask connections:read`. `ask_question` ("What is my &tag?") answered `&daveed.benjamin`.
- `andee_read{tag:"daveed.benjamin"}` returned `andee.id` **equal to the token's `sub`**, and `connectionStatus: "self"`. Two independent signals that the token holder owns that &tag. It also returns name, photo and public signals; we printed none of them.
- **Verification recipe for Canopi (server side):** the person types their &tag → & sign-in (auth code + PKCE) asking **only `connections:read`** → `andee_read{tag}` → accept only if `andee.id == sub` (the HMAC signature can't be checked locally, but the token came straight from &'s token endpoint over TLS) and `connectionStatus == "self"` → store {canopi account, &tag, and `andee.id` as a stable key so renames can be detected, verifiedAt} → discard the token. `ask_question` isn't needed, since the person supplies the tag.
- Not tested: the negative case (another person's tag should give a different id and a status other than `self`). `connections_read` returned no tag in the shape the script looked for. Also not tested: what happens after an &tag rename. Re-verify periodically against the stored `andee.id`.
