#!/usr/bin/env python3
"""Register and search Canopi opportunity analyses.

  register.py add <registry-entry.json>   write/update the knowledge-graph node, print the README row
  register.py search "<words>"            search the graph, then registry entries on origin/master
  register.py list                        every registered analysis in the graph

Graph: estate memory (Neo4j on box #1) through the 127.0.0.1:8791 tunnel,
collection `canopi-opportunities`, node id `canopi-opportunity:<slug>`.
Token: ~/.config/estate-memory/token (never printed).
"""
import json, os, subprocess, sys, urllib.request

API = os.environ.get("ESTATE_MEMORY_URL", "http://127.0.0.1:8791")
COLLECTION = "canopi-opportunities"
SDK = os.path.expanduser(os.environ.get("CANOPI_SDK", "~/repos/canopi-sdk"))
REQUIRED = ["slug", "name", "links", "evaluated", "verdict", "summary", "surfaces", "status", "evaluation_path"]
SURFACES = {"smart-tag", "tablication", "events", "meta-domain", "community", "white-label", "extension", "assistant"}
STATUSES = {"evaluated", "go", "building", "built", "parked", "passed"}


def token():
    t = os.environ.get("ESTATE_MEMORY_TOKEN")
    if t:
        return t.strip()
    with open(os.path.expanduser("~/.config/estate-memory/token")) as f:
        return f.read().strip()


def call(path, body=None):
    req = urllib.request.Request(API + path, method="POST" if body is not None else "GET")
    req.add_header("Authorization", "Bearer " + token())
    data = None
    if body is not None:
        req.add_header("Content-Type", "application/json")
        data = json.dumps(body).encode()
    with urllib.request.urlopen(req, data, timeout=30) as r:
        return json.load(r)


def body_text(e):
    lines = [
        f"Canopi opportunity: {e['name']} ({e['slug']})",
        f"Verdict: {e['verdict']}" + (f" {e['score']}/30" if e.get("score") is not None else ""),
        f"Status: {e['status']}",
        f"Evaluated: {e['evaluated']}",
        f"Links: {' '.join(e['links'])}",
        "",
        e["summary"],
        "",
        f"Surfaces: {', '.join(e['surfaces'])}",
    ]
    for key, label in [("package", "Recommended package"), ("dps_advanced", "DPs advanced"),
                       ("dps_at_risk", "DPs at risk"), ("blockers", "Blockers"),
                       ("owner_decisions", "Owner decisions pending")]:
        if e.get(key):
            lines.append(f"{label}: " + "; ".join(e[key]))
    if e.get("source_lead"):
        lines.append(f"Lead: {e['source_lead']}")
    lines.append(f"Record: Bridgit-DAO/canopi-sdk {e['evaluation_path']}" + (f" ({e['pr']})" if e.get("pr") else ""))
    return "\n".join(lines)


def add(path):
    with open(path) as f:
        e = json.load(f)
    missing = [k for k in REQUIRED if not e.get(k)]
    if missing:
        sys.exit(f"missing fields: {', '.join(missing)}")
    bad = set(e["surfaces"]) - SURFACES
    if bad:
        sys.exit(f"unknown surfaces: {', '.join(sorted(bad))} (allowed: {', '.join(sorted(SURFACES))})")
    if e["status"] not in STATUSES:
        sys.exit(f"unknown status {e['status']} (allowed: {', '.join(sorted(STATUSES))})")
    tags = ["canopi-opportunity", e["slug"], "verdict-" + e["verdict"].lower(), "status-" + e["status"]]
    tags += ["surface-" + s for s in e["surfaces"]]
    tags += [d.lower() for d in e.get("dps_advanced", []) + e.get("dps_at_risk", [])]
    out = call("/remember", {
        "id": f"canopi-opportunity:{e['slug']}",
        "title": f"Canopi opportunity: {e['name']}: {e['verdict']} ({e['status']})",
        "body": body_text(e),
        "tags": sorted(set(tags)),
        "collections": [COLLECTION],
    })
    m = out.get("memory", {})
    print(f"graph: {m.get('id')} in {m.get('collections')}")
    score = f"{e['score']}/30" if e.get("score") is not None else ""
    pr = e.get("pr", "")
    pr_cell = f"[#{pr.rstrip('/').split('/')[-1]}]({pr})" if pr else ""
    print("README row:")
    print(f"| [{e['name']}]({e['slug']}/evaluation.md) | {e['evaluated']} | {e['verdict']} {score} | "
          f"{', '.join(e['surfaces'])} | {e['status']} | {pr_cell} |")


def show(hits):
    for h in hits:
        print(f"- {h.get('title')}  [{h.get('id')}]  updated {str(h.get('updated_at',''))[:10]}")


def search(q):
    try:
        res = call("/recall", {"query": q, "collections": [COLLECTION], "limit": 10})
        print(f"graph ({res.get('count', 0)} hits):")
        show(res.get("hits", []))
    except Exception as err:  # tunnel down: still search git
        print(f"graph unavailable: {err}")
    print("registry on origin/master:")
    subprocess.run(["git", "-C", SDK, "fetch", "-q", "origin"], check=False)
    pats = [a for w in q.split() for a in ("-e", w)]
    r = subprocess.run(["git", "-C", SDK, "grep", "-i", "-l", "--all-match", *pats, "origin/master", "--", "opportunities/"],
                       capture_output=True, text=True)
    print(r.stdout.strip() or "  (no match)")


def list_all():
    res = call("/recall", {"query": "canopi-opportunity", "collections": [COLLECTION], "limit": 40})
    show(res.get("hits", []))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd = sys.argv[1]
    if cmd == "add" and len(sys.argv) == 3:
        add(sys.argv[2])
    elif cmd == "search" and len(sys.argv) >= 3:
        search(" ".join(sys.argv[2:]))
    elif cmd == "list":
        list_all()
    else:
        sys.exit(__doc__)
