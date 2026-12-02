# Opportunities

Every evaluation of an outside company, community, API or protocol as a Canopi opportunity lives here, made with the `canopi-opportunity` skill (`.claude/skills/canopi-opportunity/SKILL.md`). Each one explores every Canopi surface (smart tags, tablications, Canopi Events, meta-domains, communities, white-label, the extension, assistants), places each offer at the right page and moment, and maps it to the Desirable Properties.

Each folder holds:
- `evaluation.md`: verdict, recommended package, partner inventory, what they'd want to capture (and the consent verdict on each), surface map, right place and time, integration points × DPs, scores, blockers, owner decisions, partner asks.
- `registry-entry.json`: the searchable summary. It is also registered in the knowledge graph (estate memory, collection `canopi-opportunities`, node `canopi-opportunity:<slug>`).
- `draft/*.manifest.json`: manifest sketches, validated with `@canopi-sdk/manifest`. Drafts, not modules; they move to `modules/` only after the owner says go.

Search: `python3 .claude/skills/canopi-opportunity/register.py search "<words>"` (graph, then this folder on `master`), or `register.py list`.

| Opportunity | Evaluated | Verdict | Surfaces | Status | PR |
|---|---|---|---|---|---|
| [& (The & Company) MCP](and-company/evaluation.md) | 2026-11-07 | Pilot 19/30 | tablication, smart-tag | evaluated | |
| [Lumina CASA + OASIS + Enlightened Nations](lumina-casa-oasis/evaluation.md) | 2026-11-24 | Park 17/30 | community | parked | [#6](https://github.com/Bridgit-DAO/canopi-sdk/pull/6) |
| [Mito (Mito Labs)](mitolabs/evaluation.md) | 2026-11-28 (v2 2026-11-30) | Pilot 22/30 | assistant, smart-tag, events, community, white-label, tablication | evaluated | [#7](https://github.com/Bridgit-DAO/canopi-sdk/pull/7) |

The Mito evaluation itself arrives with PR #7; its registry entry is here already.
