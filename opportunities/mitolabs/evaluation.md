# Mito (Mito Labs): Canopi opportunity evaluation

Link: https://mitolabs.ai/#how-it-works · Evaluated 2026-11-28 with the `canopi-opportunity` skill (Phase A only). **Re-run 2026-11-30 with skill v2**, which adds the partner inventory, what Mito would want to capture, a map of every Canopi surface, and right place and time. Source of the lead: the owner met Mito's founder on 2026-11-28; the founder is reported to be excited about the meta-layer (the meeting itself is **unverified** here, nothing from it was seen).

## Summary, verdict and recommended package: **Pilot, 22/30**

Mito is a work platform for impact groups: missions, teams, workspaces, tasks, goals, reusable "Activation Kits", a knowledge hub and an AI operator. It is where a community does the work. Canopi is where a community meets and talks on the pages of the web. The two overlap very little and each lacks what the other has.

The v2 pass adds two findings:
- **Mito has no events.** Its app has no event, calendar or meeting feature (no such routes or data in its public code, 2026-11-30). Missions still need kickoffs, weekly check-ins, office hours and demo days. Canopi Events (on the page, recurring, RSVP, calendar files, assistant-planned drafts) fills that gap with no code from Mito.
- **Mito's discovery pages are behind sign-in.** `/mission-discovery` redirects to the sign-up page (2026-11-30), so the "public discovery pages" noted on 2026-11-28 are not public to a signed-out reader. Whether a single `/mission/<slug>` page is public is **unverified**. That weakens "find the mission from the web" and strengthens the case for a tag that carries its own title, need and status.

**Recommended package, in order:**
1. **Two-connector assistant (no code).** The owner connects Mito's MCP next to Canopi's in his assistant and we record the tool list and one round trip (page discussion → Mito task with a link back; mission need → Canopi draft post). Needs the owner's Mito sign-in.
2. **`mito-mission` smart tag (under a day, no partner).** Missions, open needs and progress updates pinned to the pages they concern. Draft validates: `draft/mito-mission-tag.manifest.json`.
3. **Mission sessions as Canopi Events (no code, waits on Events reaching production).** A mission's weekly check-in or an incubator demo day held on the page the work is about, recurring, with the mission's community. Pilot now on staging with one Regenworld mission if the owner wants.
4. **Commercial conversation, later: Platform partner.** If Mito wants discussion on its public mission pages for outsiders, that is the Branded Embed; across its customers it is the Platform partner tier. Prices are DRAFT; the owner decides if and when to raise it.

Not now: the side-panel tablication (Mito's sign-in is redirect-only), a meta-domain (no subject Mito stewards yet), carrying reputation out of Mito (fails DP18).

The score is unchanged: Events adds value but no person is known to use both products yet, and Events is off on production.

## What it is

- Self-description: "Connect people, knowledge and goals to get real work done together"; "the AI-powered operating partner for impact-driven entrepreneurs". Page title: "Connected Work Platform for Teams & AI Agents". [/, /llms.txt]
- Capabilities listed: Teams, Missions, Business Hub (clients, CRM), Activation Kits, Workspaces, Processes (scheduled repeatable workflows), Knowledge Hub, Mito AI, Goals, Progress, Performance, Invoices. [/]
- Mito AI: builds activation kits, searches for partners, creates and updates tasks by conversation, searches knowledge, onboarding. [/]
- "Mito Agent" / agent mode: a workspace setting; process steps carry an editable "recipe" (goal, deliverable, constraints, success criteria) that the agent runs. [app code: `AgentRecipeEditor` chunk]
- Public surfaces: public mission pages, share tokens for guests, a public business directory, public discovery pages for missions, teams, kits, processes and goals. [/compare/community-platforms, /pricing, app routes `/mission/:slug`, `/team/:slug`, `/business/:slug`, `/mission-discovery`, `/kit-discovery`] **Correction 2026-11-30:** the discovery pages redirect a signed-out reader to sign-up; single mission pages are **unverified**.
- Audiences it sells to: startups, incubators and accelerators, non-profits. [/for-startups, /for-incubators, /for-nonprofits]
- Pricing: Collaborator free (join work led by others) · Contributor $22/month (create missions, kits, use Mito AI) · Steward $47/month (business CRM, invoicing, sponsored seats). [/pricing]
- Import: CSV for projects and tasks, documents into the Knowledge Hub. Export: **nothing stated.** [/compare/task-management, /compare/knowledge-tools]
- Runs alongside other community tools: "many programs use Mito alongside their existing chat platform during transition." [/compare/community-platforms FAQ]
- Stack: a single-page app on Supabase, built with Lovable; payments by Stripe; AI by OpenAI / Anthropic. [/privacy, page source]
- No public docs, API reference, webhooks page or changelog. `/docs` and `/api` return the app shell. [probe]
- Users, communities, revenue, team size, funding: **not published; unverified.** Footer years differ between pages (2024 and 2026). The only contact is a first-name address at mitolabs.ai; the founder's full name is **unverified**.

## Partner inventory (v2, 2026-11-30)

| Kind | What Mito has | Where / how | Source |
|---|---|---|---|
| Services | **Collaborator**, free: join missions and teams, read shared knowledge | sign-up | /auth plan picker |
| | **Contributor**, $22/month (14-day trial, no card): create missions, teams, goals, processes, kits; Mito AI; time and progress tracking; guest share links | sign-up | /auth, /pricing |
| | **Steward**, $47/month: business workspace, client CRM, invoices from tracked work, member roles, **sponsored seats**, listing in the public business directory | sign-up | /auth, app code (`business_memberships.sponsored_tier`) |
| | **Activation Kits**: reusable program templates | in app | / |
| | **Processes**: scheduled, repeatable workflows; agent "recipes" per step | in app | / , `AgentRecipeEditor` |
| Interactions | join a mission or team; contribute; requests; mission and team conversations; invite guests; invite clients (`/invite/client/<token>`); sponsor a seat | in app | app routes |
| Information | missions, teams, goals, kits, processes, people profiles, projects, businesses | routes `/mission/…`, `/team/…`, `/profile/…`, `/project/…`, `/business/…`, `*-discovery`; discovery needs sign-in, single pages **unverified** | app routes, /mission-discovery probe |
| | Knowledge Hub documents | members only | / |
| Events | **None.** No event, calendar or meeting feature found | | App bundle 2026-11-30 (`App-BjZ4Lno5.js`: no event routes or tables) |
| Places | mitolabs.ai; mission pages; and, more important, **the pages each mission is about** (a grant call, a partner's site, a place, a policy, a product) | | |
| People and roles | impact entrepreneurs, incubators and accelerators, non-profits; mission leads, collaborators, sponsors (Stewards), clients; Mito AI and agent mode | | /for-startups, /for-incubators, /for-nonprofits |
| Machine surface | MCP server with OAuth (auth code + PKCE, self-registration), open CORS; no device-code grant; no public docs or webhooks | `lzqgcspuwnfenyrtczxv.supabase.co/functions/v1/mcp` | 2026-11-28 probes |

Size (users, missions, revenue): **not published; unverified.**

## What Mito would want to capture

| What Mito would want | Why it's valuable to Mito | Who it's about | Consent mechanism | Where it lives | Verdict |
|---|---|---|---|---|---|
| How many people saw or opened a mission from the web | proof of reach for mission leads and sponsors | readers | none needed if it's a count | Mito's own counter on a `?ref=canopi` link the tag carries (the tag sketch has the field; Canopi keeps no click data) | **ok as aggregate** |
| New collaborators for an open need | the core of a mission | the person who wants to help | the person follows the link and joins on Mito, signed in there | Mito | **ok with opt-in** (the join is the opt-in) |
| Questions and feedback about a mission from outsiders | improve the mission, find partners | the people who write them | they post publicly on the page in Canopi; Mito reads them like anyone else, or through a member's assistant | Canopi (public posts) | **ok** for reading public posts; **drop** bulk copying of discussions into Mito workspaces (link, don't copy) |
| Attendance at mission sessions | progress and engagement reports | attendees | RSVP is the person's own act | Canopi keeps only whether a person attended and the RSVP note they chose to write | **ok as aggregate**; a named attendee list goes to Mito only if each person opts in (product gap: no such export exists) |
| Sign-ups that came from Canopi | paid conversion | new users | Mito already records plan conversions (`record_plan_conversion_event`) | Mito | **ok as aggregate** |
| What pages mission members read, where they go next | targeting | members | none would be meaningful | | **drop**: browsing history never leaves Canopi |
| Testimonials from the people a mission serves | funding reports | those people | they post the words themselves, on the page | Canopi, public | **ok with opt-in** |
| Contribution score or reputation carried out of Mito | portable credibility | members | | | **drop** (DP18 §15: needs scoped reputation, published logic and appeal; neither side has them) |

What people get back: a way to help that sits where they already read; a session they can join on the page; their own question answered by the mission team.

## Surface map

Every Canopi surface considered; sources as in the skill (SDK docs, `01-events-fact-brief.md`, `META_DOMAIN_REGISTRATION.md`, `pricing.json`).

| Surface | Fit | Why | Concrete idea | Dependency |
|---|---|---|---|---|
| Assistant / MCP | **strong** | Both sides already run MCP; a person's assistant can carry work across today | Two-connector demo (step 0) | Owner signs in to Mito |
| Smart tag | **strong** | A mission, need or update is a small, public, durable record that belongs on a page | `mito-mission` (validated draft) | none |
| Canopi Events | **strong** | Mito has no events; missions run on meetings | Weekly mission check-in, recurring, on the page the mission is about; incubator demo day as one event per startup's site, all in the cohort's constellation; "Meet here" on a need tag's page | Events is off on production; recurring and alerts are staging only; a **public** event needs a community admin; timed events are made through an assistant, the CLI or the API, not a sidebar form |
| Community / constellation | **strong** | Mito's customers are communities (incubators, non-profits) | An incubator = a constellation, each startup = a community; Mito's own user community on Canopi | No code; the partner's agreement |
| White-label | **possible** | Mito has public mission pages and many customer organisations | Branded Embed on public mission pages (outsiders talk without a Mito seat); Platform partner across Mito's customers | Prices DRAFT, owner's call; Mito not on the white-label target list (`orgs-index.json`) |
| Tablication | **possible, blocked** | "My tasks for this page" is useful | Side panel with my tasks and my missions' needs | A sign-in that works in a sandboxed frame (device code or personal token) |
| Extension | **possible** | Members could be told when a page they visit has a need on one of their missions | A quiet dot on the toolbar | **Product gap:** Canopi can follow a page, not a tag or a mission |
| Meta-domain | **no, for now** | Registry labels group tags into a knowledge space; Mito stewards no subject of its own | Revisit if a Mito mission becomes a long-lived topic space (e.g. a regional food mission) | DP5 §21.3 state signals (verified, disputed…) are not shown by Canopi's registry today |
| Their surface | **possible** | Mito could call Canopi's MCP from its agent: `list_communities`, `read_page_discussion`, `plan_event` drafts | A Mito Process step "schedule the weekly check-in" that saves a Canopi event draft for the person to confirm | Mito builds an MCP client into its agent |

## Right place, right time

| Offer | Who | Where | When | Surface | How it shows up | What the person gets | Captured |
|---|---|---|---|---|---|---|---|
| Open need on a mission | someone reading about the subject | pages the need concerns (grant call, partner site, place, policy) | arriving on the page | `mito-mission` tag, kind `need` | a quiet pill in Discuss; hover shows the need and a link | a concrete way to help, where they already are | join on Mito (opt-in); a count via `?ref=canopi` |
| Weekly mission check-in | mission members | the page the mission is about | every week at the same local time | recurring Canopi event (Room or Discuss) | "Events on this page" in the sidebar; calendar file; reminder an hour before for people who said going | a standing place to meet, next to the work | attendance count |
| Demo day | an incubator cohort, its funders | each startup's own site | one afternoon | a set of public events in the cohort's constellation | `/e/` links shared by the incubator; RSVP | see the startup where it lives, ask in public | RSVP notes the person writes |
| "Make a task from this page" | a mission member researching | any page | when something needs doing | two-connector assistant | the person asks their own assistant | a task with a link back and their own summary | nothing new; the person chose it |
| Progress update | the mission lead | the page the work concerns | when something changes | `mito-mission` tag, kind `progress` | the pill's status changes to in-progress or done | the public record survives Mito (DP22) | none |
| Questions from outsiders | a visitor without a Mito seat | the public mission page on mitolabs.ai | reading the mission | Branded Embed (white-label) | a discussion sidebar on Mito's page | ask without signing up to Mito | public posts |

Nothing here interrupts: no popups, alerts only for people who followed a page or said going. Two gaps are named, not claimed: following a tag or a mission, and a per-person attendee export with consent.

## Live probe results (unauthenticated, 2026-11-28)

| Probe | Result |
|---|---|
| `mitolabs.ai/llms.txt` | 200. Lists marketing pages only; no API or MCP |
| `mitolabs.ai/.well-known/*` (oauth, openid, mcp.json) | 404 |
| App route `/oauth/authorize` | Exists. Text: "This page should only be accessed through the OAuth flow. Please start the authorization process from your AI tool." and "Sign in to authorize this application to access your Mito data." |
| `GET <supabase-project>/functions/v1/mcp` | 200, OAuth metadata: `authorization_endpoint …/mcp-oauth/authorize`, `token_endpoint …/mcp-oauth/token`, `registration_endpoint …/mcp-oauth/register`; grants `authorization_code`, `refresh_token`; PKCE `S256`; public clients allowed (`none`) |
| `POST …/functions/v1/mcp` `tools/list`, no token | 401, JSON-RPC `-32001 "Authentication required"` |
| `OPTIONS …/functions/v1/mcp`, `Origin: null` | 200, `access-control-allow-origin: *`, headers allowed include `authorization`, `content-type`, `mcp-session-id` |
| Supabase auth `/.well-known/openid-configuration` | 200; `authorization_code` and `refresh_token` only |
| Device-code grant | **Not offered** by either metadata document |

The Supabase project host is `lzqgcspuwnfenyrtczxv.supabase.co`. Not done: no sign-in, no client registered, no tool called. **The tool list is unknown** until someone signs in.

Docs vs. live: there are no docs, so the live metadata is the only record. The server could change without notice.

## Fit check against Canopi SDK rules

| Constraint | Result |
|---|---|
| Sandboxed frame (opaque origin, no popups, no redirects) | **Needs partner.** Mito's OAuth is redirect-based only. A device-code grant, or a personal token the person creates in Mito and pastes into the module, would clear it |
| `network.connect` ≤ 10 https hosts | Pass: one host. It is a raw Supabase project hostname, which would change if they migrate. Ask for a stable name |
| CORS preflight for `Origin: null` with `Authorization` | **Pass** |
| Bridge never passes Canopi tokens | Pass: Mito auth would be the module's own |
| Partner tokens in `storage:module` on the device | Pass |
| `tags.compose` opens the composer; the person posts | Pass. "Share this mission here" and "ask for help on this page" both end in the person posting |
| Smart tags are declarative | **Pass, and needs nothing from Mito.** A `mito-mission` tag is a link to a public mission page plus a few typed fields |
| Unique ids | `live.canopi.mitolabs`, tag type `mito-mission` |
| Submission is people-only | Owner submits |

## Integration points × Desirable Properties

Meta-layer primitive named in brackets (from `docs/meta_layer_rag.md`).

| # | Integration point | Canopi surface | DPs advanced | DPs at risk | Needs from partner |
|---|---|---|---|---|---|
| 1 | **Two-connector assistant**: a person's AI tool holds both the Canopi and the Mito MCP connection and carries work across (discussion → task; mission → draft post) | Agent (existing Canopi MCP, drafts need approval) [AI Containment] | DP11 – Safe and Ethical AI: the assistant acts as a named person and Canopi posts stay drafts until approved. DP7 – Simplicity and Interoperability: open protocol, no custom glue | DP4: text from a community discussion lands in a Mito workspace whose members may differ. DP13: Mito-side tool scopes are unknown | Tool list; nothing else |
| 2 | **`mito-mission` smart tag**: pin a mission, an open need or a progress update to the page it concerns | Smart tag [Smart Tags] | DP8 – Collaborative Environment and Meta-Communities: work becomes visible where the subject lives. DP19 – Amplifying Presence and Community Engagement. DP15 – Security and Provenance: the tag has an author and a source link | DP22: the tag points at a page Mito controls; if Mito goes away the link is dead (keep title, need and status in the tag itself) | None |
| 3 | **Mito side panel**: my tasks and my missions' open needs for this page; "make a task from this thread" | Tablication [On-Page Presence] | DP2 – Participant Agency and Empowerment. DP8 | DP4 §13.1–13.2: purpose and consent must travel with a thread turned into a task. DP13: least-privilege scopes | Sign-in that works in a frame; tool list; stable host |
| 4 | **Discussion on public mission pages**: Canopi's embed on `mitolabs.ai/mission/…` so outsiders can talk about a mission without a Mito seat | Embed [Safe Digital Space] | DP19. DP8. DP1 – Federated Authentication & Accountability: one Canopi identity across missions | DP4: a second sign-in and a second data holder on Mito's page, must be disclosed | One script tag in the page head; their agreement |
| 5 | **Missions as constellations**: a cross-organization mission maps to a Canopi constellation of the member communities | Communities directory, constellations [Meta-Communities] | DP8 §16.3 and §16.6: roles and context should carry across the member spaces. DP3 – Adaptive Governance | DP8 §16.6: Mito roles and Canopi roles are separate; the break must be signalled, not hidden | Mission membership readable via MCP |
| 6 | **Mito Agent as a Canopi participant**: Mito's agent reads page discussions and drafts posts for its operator | Agent token, drafts [AI Containment] | DP11 §14: disclosed AI, bound to an accountable person. DP12 – Community-based AI Governance: the community's rules apply to it | DP13 §14: needs a tool allowlist and a kill switch on our side (both exist) | Mito builds an MCP client into its agent |
| 7 | **Activation Kit with a layer**: a kit that also creates the Canopi community, pinned questions and tag set | Agent + admin setup [Composable Governance] | DP10 – Education. DP9 – Developer and Community Incentives | DP20 – Community Ownership: a kit author must not own the community it seeds | Kit format; a hook when a kit is deployed |
| 8 | **Mission sessions as Canopi Events**: recurring check-ins and demo days on the page the work concerns | Canopi Events [On-Page Presence] | DP19 – Amplifying Presence and Community Engagement: meetings happen where the subject is. DP8 §16.3: the mission's community and constellation carry into the event. DP11 §14: an assistant-planned event says so on the card, in the calendar file and in the sidebar | DP4: RSVP notes are visible to other attendees, so the form must say so (it does: "shown to the other attendees"). DP19 §17.2: copy must say Events is in preview | None (a Mito agent that plans events needs an MCP client) |
| 9 | **Platform partner / Branded Embed** on Mito's public mission pages | White-label [Safe Digital Space] | DP17 – Financial Sustainability: a revenue source tied to a visible service. DP19 | DP6 §13: itemized pricing before commitment and exit with history intact; prices are DRAFT. DP20 §13: discussion on a mission page belongs to its participants, not to Mito or Canopi; export must exist before this is sold | Interest; one script tag |
| 10 | **Aggregate reach for a mission** (`?ref=canopi` on the tag link) | Smart tag field + Mito's own counter | DP17: honest numbers for sponsors | DP4 §13.2: only a count crosses; Canopi keeps no click data. DP19 §17.2: no "reach" claims Canopi can't measure | Mito reports what it counts |
| – | **Meta-domain for a mission** | none for now | DP5 – Decentralized Namespace | DP5 §21.3: names must expose state (verified, disputed…); Canopi's registry does not show it today. DP20: the label would belong to the community, not Mito | Dropped for now |
| – | Contribution records / reputation carried out of Mito | none for now | DP18 – Feedback Loops and Reputation | DP18 §15: needs scoped reputation, published logic, appeal. Neither side has this | Dropped |

Consent test on rows 1 and 3: a discussion post was written for a community's audience. Turning it into a Mito task shows it to a workspace. The design keeps the post as a **link back to the thread plus the person's own summary**, not a copy of other people's words, and the person doing it is the one who acts.

## Knowledge-base check

- **DP4 §13.2 consent propagation** (MUST travel with data): mitigated by linking, not copying (above). **§13.4 meaningful portability**: Mito states import, not export. Unmet on their side; a partner ask.
- **DP7 §15** (export with structure, import with lossiness disclosure, no undisclosed asymmetry between import and export): Mito's public pages show the asymmetry. Not a blocker for a pilot; it is the main thing to raise if this becomes a deeper partnership.
- **DP11 §14** (disclose AI presence, bind actions to accountable entities, human escalation): rows 1 and 6 pass on the Canopi side because agent posts are drafts under a named person.
- **DP13 §14** (tool allowlists, human confirmation for high-risk actions, kill switch): Canopi side passes. Mito side unknown until the tool list and scopes are seen.
- **DP8 §16.6** (signal when governance context is lost across a boundary): row 5 must say plainly that a constellation and a Mito mission are two memberships.
- **DP22 §30**: the smart tag carries its own title, need and status so the record survives the partner.
- **DP18 §15**: reputation portability dropped; nothing here meets it.
- Related community submissions (`allstructured.json`, 47 entries): "Navigator User Interfaces (NUI) as a Coordination Layer" (DP4 clarification: "selectively sharing, subscribing, or encrypting shared paths and posts", which supports link-not-copy) and "Walking the Narrow Path" (DP13 extension: tiered containment, which fits drafts-then-approval). No submission proposes a task or execution layer; this would be new ground.
- **v2 additions (2026-11-30):** **DP19 §17.2** maturity labels: anything said about Events to Mito says "in preview", per `01-events-fact-brief.md` "Do not claim". **DP6 §13** and **DP20 §13** hold the white-label row back until export and exit exist for embed discussions. **DP5 §21.3** is why the meta-domain row is dropped. Every capture row was tested against **DP4 §13.2** (consent travels with data): only counts and the person's own acts cross.

## Scores

| | Score | Evidence |
|---|---|---|
| Value to Canopi people | 3 | Canopi communities talk but have nowhere to run the work; Mito is that. No known person uses both yet (**unverified**) |
| DP alignment | 3 | Strong on DP8, DP11, DP19; weak on DP4/DP7 portability on Mito's side |
| Feasibility now | 4 | MCP live with open CORS; two of seven points need nothing from Mito; one blocker for the tablication |
| Build cost | 4 | Smart tag under a day; tablication about a week once sign-in is solved |
| Strategic value | 4 | Founder is keen (reported); same audience (impact communities, incubators, non-profits); gives Canopi an execution story without building one. Size of Mito unknown |
| Risk | 4 | Ordinary paid software, no token sale. Early-stage product on an undocumented server that can change |

v2: unchanged. Events and the community fit raise value, but nobody is known to use both products and Events is off on production; white-label is a later conversation, not strategy yet.

## Proposed shape

**Step 0, no build:** the owner signs in to Mito and adds its MCP server to his own assistant next to Canopi's, and we record the tool list and what a round trip looks like.

**`mito-mission-tag` (smart tag, buildable now).** The 2026-11-30 draft `draft/mito-mission-tag.manifest.json` validates with `@canopi-sdk/manifest` (ok, no warnings) and adds an `update` field and a link block. Earlier sketch, for reference:

```json
{
  "id": "live.canopi.mitolabs.mission-tag",
  "tag": {
    "type": "mito-mission",
    "schema": {
      "type": "object",
      "required": ["title", "url", "kind"],
      "properties": {
        "title":  { "type": "string", "maxLength": 120, "x-canopi-index": true },
        "url":    { "type": "string", "format": "uri" },
        "kind":   { "enum": ["mission", "need", "progress"], "x-canopi-index": true },
        "need":   { "type": "string", "maxLength": 280 },
        "status": { "enum": ["open", "in-progress", "done"], "x-canopi-index": true }
      }
    },
    "summary": "{{kind}}: {{title}}"
  }
}
```

**`mitolabs` (tablication, after the sign-in blocker):** `network.connect: ["lzqgcspuwnfenyrtczxv.supabase.co"]` (or a stable host), permissions `page.read`, `storage:module`, `tags.compose`. Views: my open tasks; needs on my missions; "new task from this page" (title, link back, my summary).

**Mission sessions (Canopi Events, no code):** one recurring event per mission, weekly on the mission's day, in the organizer's time zone, Room mode, community visibility, agents `listen`, `target_url` = the page the mission is about. Created by the lead's assistant with `plan_event` and `repeat` (a draft the lead confirms) or with `canopi events create --repeat …`. Demo day: one public event per startup site, made by the incubator's community admin, all in the cohort's constellation.

**White-label:** Branded Embed on `mitolabs.ai/mission/*` if public mission pages exist; Platform partner if Mito wants it across its customers. Tier only; prices are DRAFT.

## Product gaps (found on this run)

1. Follow a tag or a mission, not only a page (for the extension "need on your mission" dot).
2. A per-person attendee export that each attendee opts in to.
3. Meta-domain state signals (DP5 §21.3) before meta-domains are offered to partners.
4. Export of embed discussions for a partner leaving (DP20 §13, DP6 §13) before white-label is sold to a platform.

## Blockers

1. Sign-in inside the sandboxed frame (tablication only).
2. Tool list and scopes unknown.
3. No one has confirmed Mito wants outside clients on this server; it is undocumented.
4. Events is off on production (staging only for recurring events and alerts).

## Owner decisions

1. Go on the package (step 0 assistant demo, the smart tag, sessions as Events), or change it.
2. Step 0 needs your Mito account: will you sign in and connect its MCP to your assistant?
3. Pilot community: Regenworld (constellation and embedded pages already live) or Desirable Properties V1.1?
4. Raise white-label (Embed on mission pages / Platform partner) with the founder now, or later?
5. Which partner asks to send, and by whom.

## Partner asks (not sent)

1. The MCP tool list, scopes, and whether third-party clients are welcome.
2. A device-code grant or a personal access token, for use inside a sandboxed panel.
3. A stable hostname for the MCP server.
4. Would they put Canopi's embed on public mission pages (one script tag)?
5. What export exists today (tasks, knowledge, mission membership)?
6. Can mission membership and open needs be read by a member's assistant?
7. Are single mission pages public, and would mission leads use a `?ref=canopi` count?
8. Would Mito's agent call Canopi's MCP (`plan_event` drafts, `read_page_discussion`) from a Process step?
9. Interest in discussion on public mission pages (Branded Embed) for outsiders.

## Sources

mitolabs.ai: `/`, `/llms.txt`, `/sitemap.xml`, `/pricing`, `/for-startups`, `/for-incubators`, `/for-nonprofits`, `/compare`, `/compare/task-management`, `/compare/community-platforms`, `/compare/knowledge-tools`, `/terms`, `/privacy`, `/aup` (rendered 2026-11-28) · app code chunks `App`, `OAuthAuthorize`, `AgentRecipeEditor`, `Compare*` (public JavaScript) · live probes listed above · `~/repos/desirable-properties`: `dp1, dp4, dp7, dp8, dp11, dp13, dp15, dp18, dp22` (Minimum Alignment sections), `docs/meta_layer_rag.md`, `data/compiled/allstructured.json` · `~/repos/canopi/docs-site/sdk/` rules as summarised in the skill. · v2 2026-11-30: `mitolabs.ai/llms.txt`, `/sitemap.xml`, `/assets/App-BjZ4Lno5.js` (routes, tables), `/mission-discovery` rendered in Chrome (redirects to sign-up) · `~/canopi-events-opportunity/01-events-fact-brief.md` · `~/repos/canopi/docs/current/META_DOMAIN_REGISTRATION.md` · `~/canopi-white-label/site-src/pricing.json`, `orgs-index.json` · DP book `dp5` §21, `dp6` §13, `dp17` §14, `dp19` §17, `dp20` §13.
