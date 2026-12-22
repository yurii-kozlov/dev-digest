#!/usr/bin/env python3
"""Collect hard metrics about a Claude Code session and its subagents.

Reads the transcripts Claude Code writes under
~/.claude/projects/<project-key>/<session>.jsonl and <session>/subagents/agent-*.jsonl
(+ agent-*.meta.json) and prints one JSON document: per-agent tokens and API-equivalent
cost, timeline, tool usage, errors, duplicated reads/commands, each agent's final report
and its `## Retro` section, agent/skill file hashes, cheaper-model candidates and, with
--state, reviewer precision from an /implement state file.

Usage:
  collect.py [SESSION_ID|latest|PATH.jsonl ...] [--project DIR] [--since ISO] [--until ISO]
             [--state state.json] [--out FILE] [--history FILE --slug NAME]
  collect.py <same args> --agent N      # one agent's full block (errors, reads, final report)
  collect.py --current-session          # print the id of the newest session (= this chat)

Several session ids may be given (a workflow resumed in a new chat).
Tokens are de-duplicated by API message id: one response is written as several
JSONL lines (one per content block) that repeat the same usage.
"""
from __future__ import annotations

import argparse
import collections
import hashlib
import json
import os
import re
import statistics
import sys
from datetime import datetime
from pathlib import Path

FINAL_REPORT_CHARS = 6000
PROMPT_PREVIEW_CHARS = 400
WRITE_TOOLS = {"Edit", "Write", "NotebookEdit"}
SPAWN_TOOLS = {"Agent", "Task"}
PRICING_FILE = Path(__file__).resolve().parent.parent / "references" / "pricing.json"
BUCKETS = ("input", "cache_write_5m", "cache_write_1h", "cache_read", "output")

# cheaper-model candidates: an agent that finished cleanly in few requests
SMALL_TASK = {"claude-opus": 15, "claude-fable": 15, "claude-mythos": 15, "claude-sonnet": 6}
HAIKU_MAX_CONTEXT = 100_000


# ---------- helpers ----------

def project_dir(cwd: str) -> Path:
    key = re.sub(r"[^A-Za-z0-9]", "-", os.path.abspath(cwd))
    return Path.home() / ".claude" / "projects" / key


def parse_ts(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        ts = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    return ts if ts.tzinfo else ts.astimezone()


def read_jsonl(path: Path):
    with path.open(encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                continue


def text_of(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        out = []
        for c in content:
            if isinstance(c, dict):
                if c.get("type") == "text":
                    out.append(c.get("text", ""))
                elif c.get("type") == "tool_result":
                    out.append(text_of(c.get("content")))
        return "\n".join(out)
    return ""


def norm_cmd(cmd: str) -> str:
    cmd = re.sub(r"\s+", " ", cmd.strip())
    cmd = re.sub(r"^cd \S+ && ", "", cmd)
    return cmd[:200]


def file_hash(p: Path) -> str | None:
    return hashlib.sha256(p.read_bytes()).hexdigest()[:10] if p.is_file() else None


def extract_retro(report: str) -> str | None:
    m = re.search(r"^## Retro\b[^\n]*\n(.*?)(?=^#{1,2} |\Z)", report, re.S | re.M)
    return m.group(1).strip().removesuffix("```").strip() if m else None


# ---------- pricing ----------

class Pricing:
    def __init__(self, path: Path):
        self.doc = json.loads(path.read_text()) if path.exists() else {"models": {}, "downgrade": {}}
        self.models = self.doc.get("models", {})
        self.geo = self.doc.get("us_geo_multiplier", 1.1)
        self.guessed: dict[str, str] = {}  # model without an own price -> the entry used instead

    def rates_for(self, model: str | None):
        if not model:
            return None
        m = re.sub(r"\[.*\]$", "", model.lower())
        best = max((k for k in self.models if m.startswith(k)), key=len, default=None)
        # A date suffix is the same model; a further version number ("-6") is another one.
        if best and re.match(r"-\d{1,2}(?!\d)", m[len(best):]):
            self.guessed[m] = best
        return self.models.get(best) if best else None

    def cost(self, model: str | None, req: dict) -> float | None:
        r = self.rates_for(model)
        if r is None:
            return None
        prompt = req["input"] + req["cache_write_5m"] + req["cache_write_1h"] + req["cache_read"]
        if "long" in r and prompt > r.get("long_prompt_over", 1 << 62):
            r = r["long"]
        usd = sum(req[b] * r[b] for b in BUCKETS) / 1e6
        return usd * (self.geo if req.get("geo") == "us" else 1)

    def cheaper(self, model: str | None) -> str | None:
        if not model:
            return None
        for prefix, target in self.doc.get("downgrade", {}).items():
            if model.startswith(prefix):
                return target
        return None


# ---------- one transcript ----------

def analyse_transcript(path: Path, pricing: Pricing, since=None, until=None):
    usage = {"input": 0, "cache_creation": 0, "cache_read": 0, "output": 0, "requests": 0,
             "peak_context": 0, "cost_usd": 0.0, "unpriced_requests": 0}
    requests = []  # per-request buckets, kept for repricing; dropped from the output
    models = collections.Counter()
    seen_msg = set()
    tools = collections.Counter()
    reads, writes, cmds, failed_cmds = (collections.Counter() for _ in range(4))
    tool_names_by_id, tool_input_by_id = {}, {}
    errors, spawns, skills = [], [], []
    first_ts = last_ts = None
    last_text = first_prompt = ""
    user_turns = compactions = 0

    for d in read_jsonl(path):
        ts = parse_ts(d.get("timestamp"))
        if ts and ((since and ts < since) or (until and ts > until)):
            continue
        typ = d.get("type")
        # Attachment records copied from the parent chat carry an older timestamp.
        if ts and typ != "attachment":
            first_ts = first_ts or ts
            last_ts = ts
        if d.get("isCompactSummary") or (typ == "system" and d.get("subtype") == "compact_boundary"):
            compactions += 1
        msg = d.get("message") or {}

        if typ == "assistant":
            mid = msg.get("id") or d.get("uuid")
            u = msg.get("usage") or {}
            if mid not in seen_msg and u:
                seen_msg.add(mid)
                cc = u.get("cache_creation") or {}
                cw = u.get("cache_creation_input_tokens", 0) or 0
                cw1h = cc.get("ephemeral_1h_input_tokens", 0) or 0
                req = {"input": u.get("input_tokens", 0) or 0, "cache_write_1h": cw1h,
                       "cache_write_5m": max(cw - cw1h, 0), "cache_read": u.get("cache_read_input_tokens", 0) or 0,
                       "output": u.get("output_tokens", 0) or 0, "geo": u.get("inference_geo"),
                       "model": msg.get("model")}
                requests.append(req)
                usage["input"] += req["input"]
                usage["cache_creation"] += cw
                usage["cache_read"] += req["cache_read"]
                usage["output"] += req["output"]
                usage["requests"] += 1
                usage["peak_context"] = max(usage["peak_context"], req["input"] + cw + req["cache_read"])
                c = pricing.cost(req["model"], req)
                if c is None:
                    usage["unpriced_requests"] += 1
                else:
                    usage["cost_usd"] += c
                if msg.get("model"):
                    models[msg["model"]] += 1
            for c in msg.get("content") or []:
                if not isinstance(c, dict):
                    continue
                if c.get("type") == "text" and c.get("text", "").strip():
                    last_text = c["text"]
                if c.get("type") != "tool_use":
                    continue
                name, inp, tid = c.get("name", "?"), c.get("input") or {}, c.get("id")
                if name == "SubagentHandback":  # the final report of a background agent
                    last_text = "\n".join(v for v in inp.values() if isinstance(v, str)) or last_text
                tools[name] += 1
                tool_names_by_id[tid] = name
                tool_input_by_id[tid] = inp
                if name == "Read" and inp.get("file_path"):
                    reads[inp["file_path"]] += 1
                elif name in WRITE_TOOLS and inp.get("file_path"):
                    writes[inp["file_path"]] += 1
                elif name == "Bash" and inp.get("command"):
                    cmds[norm_cmd(inp["command"])] += 1
                elif name == "Skill":
                    skills.append(inp.get("skill"))
                elif name in SPAWN_TOOLS:
                    spawns.append({
                        "tool_use_id": tid, "ts": d.get("timestamp"),
                        "subagent_type": inp.get("subagent_type") or "general-purpose",
                        "description": inp.get("description"),
                        "prompt_chars": len(inp.get("prompt") or ""),
                        "background": bool(inp.get("run_in_background")),
                    })

        elif typ == "user":
            content = msg.get("content")
            if not first_prompt:
                first_prompt = text_of(content)
            if (d.get("origin") or {}).get("kind") == "human" or d.get("promptSource") == "typed":
                user_turns += 1
            if isinstance(content, list):
                for c in content:
                    if not (isinstance(c, dict) and c.get("type") == "tool_result"):
                        continue
                    tid = c.get("tool_use_id")
                    name = tool_names_by_id.get(tid, "?")
                    body = text_of(c.get("content"))
                    if c.get("is_error"):
                        inp = tool_input_by_id.get(tid, {})
                        what = inp.get("command") or inp.get("file_path") or inp.get("pattern") or ""
                        errors.append({"tool": name, "input": str(what)[:200], "error": body[:300]})
                        if name == "Bash":
                            failed_cmds[norm_cmd(inp.get("command", ""))] += 1
                    for sp in spawns:
                        if sp["tool_use_id"] == tid:
                            sp["result_chars"] = len(body)

    usage["cost_usd"] = round(usage["cost_usd"], 4)
    usage["total"] = usage["input"] + usage["cache_creation"] + usage["cache_read"] + usage["output"]
    return {
        "file": str(path),
        "start": first_ts.isoformat() if first_ts else None,
        "end": last_ts.isoformat() if last_ts else None,
        "duration_s": int((last_ts - first_ts).total_seconds()) if first_ts and last_ts else None,
        "models": dict(models),
        "model": models.most_common(1)[0][0] if models else None,
        "tokens": usage,
        "tools": dict(tools.most_common()),
        "skills_loaded": skills,
        "files_read": dict(reads),
        "files_written": dict(writes),
        "bash_commands": dict(cmds),
        "repeated_commands": {k: v for k, v in cmds.items() if v > 1},
        "failed_commands": dict(failed_cmds),
        "errors": errors[:40],
        "error_count": len(errors),
        "spawns": spawns,
        "user_turns": user_turns,
        "compactions": compactions,
        "first_prompt_preview": first_prompt[:PROMPT_PREVIEW_CHARS],
        "first_prompt_chars": len(first_prompt),
        "final_report": last_text[-FINAL_REPORT_CHARS:],
        "self_retro": extract_retro(last_text),
        "_requests": requests,
    }


# ---------- derived metrics ----------

def model_candidates(agents, pricing: Pricing):
    """Agents that finished cleanly in few requests: a cheaper model may do. A hint, not a verdict."""
    out = []
    for a in agents:
        model = a["model"]
        target = pricing.cheaper(model)
        limit = next((v for k, v in SMALL_TASK.items() if model and model.startswith(k)), None)
        if not (target and limit) or a["finished"] is False or a["error_count"]:
            continue
        if a["tokens"]["requests"] > limit:
            continue
        if "haiku" in target and a["tokens"]["peak_context"] > HAIKU_MAX_CONTEXT:
            continue
        new_cost = sum(pricing.cost(target, r) or 0 for r in a["_requests"])
        out.append({
            "order": a["order"], "agent_type": a["agent_type"], "description": a["description"],
            "model": model, "candidate": target, "requests": a["tokens"]["requests"],
            "cost_usd": a["tokens"]["cost_usd"], "cost_usd_if_candidate": round(new_cost, 4),
        })
    by_type = collections.defaultdict(lambda: [0, 0])
    for a in agents:
        by_type[a["agent_type"]][1] += 1
    for c in out:
        by_type[c["agent_type"]][0] += 1
    return {
        "agents": out,
        "by_type": {t: f"{n}/{tot} runs qualify" for t, (n, tot) in by_type.items() if n},
        "note": "same tokens repriced; a smaller model may need more turns. A hint: check the report quality first.",
    }


def reviewer_precision(state: dict):
    """From /implement state.json findings: how many items each reviewer raised were real."""
    def source_of(f):
        if f.get("source"):
            return f["source"]
        fid = f.get("id", "")
        return "architecture-reviewer" if fid.startswith("AR-") else (fid.split("-")[0] or "unknown")

    stats = collections.defaultdict(collections.Counter)
    for f in state.get("findings", []):
        s = stats[source_of(f)]
        s["reported"] += 1
        s[f.get("status", "open")] += 1
        if f.get("downgraded"):
            s["downgraded"] += 1
        if (f.get("round") or 1) >= 2:
            s["found_in_round_2plus"] += 1
    out = {}
    for src, s in stats.items():
        rep = s["reported"]
        real = rep - s["dropped"]
        out[src] = {**dict(s), "precision": round(real / rep, 2) if rep else None,
                    "fixed_share": round(s["fixed"] / real, 2) if real else None}
    return {"by_source": out, "rounds": state.get("rounds", {}),
            "deferred": len(state.get("deferred", [])), "deviations": len(state.get("deviations", [])),
            "escalations": sum(1 for x in state.get("log", []) if str(x).startswith("G"))}


def versions(project: Path, agents, main_runs):
    """Hash the agent and skill files that drove this run, to compare runs across prompt changes."""
    agent_v, skill_v = {}, {}
    for t in {a["agent_type"] for a in agents}:
        h = file_hash(project / ".claude" / "agents" / f"{t}.md")
        if h:
            agent_v[t] = h
    names = {s for x in main_runs + agents for s in x["skills_loaded"] if s}
    names |= {"workflow-retro", "implement", "pr-self-review"}
    for n in sorted(names):
        d = project / ".claude" / "skills" / n.split(":")[-1]
        if (d / "SKILL.md").is_file():
            files = sorted(p for p in d.rglob("*") if p.is_file() and p.suffix in (".md", ".json", ".py", ".sh"))
            skill_v[n] = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()[:10]
    return {"agents": agent_v, "skills": skill_v}


# ---------- main ----------

def resolve_sessions(targets, pdir: Path) -> list[Path]:
    out = []
    for t in targets or ["latest"]:
        if t == "latest":
            files = sorted(pdir.glob("*.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True)
            if not files:
                sys.exit(f"no transcripts in {pdir}")
            out.append(files[0])
        elif t.endswith(".jsonl"):
            out.append(Path(t).expanduser())
        else:
            out.append(pdir / f"{t}.jsonl")
    for p in out:
        if not p.exists():
            sys.exit(f"transcript not found: {p}")
    return out


def overlap(a_start, a_end, b_start, b_end) -> bool:
    return bool(a_start and a_end and b_start and b_end and a_start < b_end and b_start < a_end)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sessions", nargs="*")
    ap.add_argument("--project", default=os.getcwd(), help="repo dir (default: cwd)")
    ap.add_argument("--since", help="ignore events before this ISO timestamp (workflow start)")
    ap.add_argument("--until", help="ignore events after this ISO timestamp (workflow end)")
    ap.add_argument("--state", help="/implement state.json: adds reviewer precision and rounds")
    ap.add_argument("--out", help="write the full JSON here; stdout gets summary + timeline only")
    ap.add_argument("--agent", type=int, help="print only the agent with this timeline order")
    ap.add_argument("--history", help="append one summary line to this JSONL file")
    ap.add_argument("--slug", help="name for the --history line")
    ap.add_argument("--current-session", action="store_true", help="print the newest session id and exit")
    args = ap.parse_args()

    project = Path(args.project).resolve()
    pdir = project_dir(str(project))
    if args.current_session:
        print(resolve_sessions(["latest"], pdir)[0].stem)
        return
    pricing = Pricing(PRICING_FILE)
    since, until = parse_ts(args.since), parse_ts(args.until)
    state = json.loads(Path(args.state).read_text()) if args.state and Path(args.state).exists() else None
    sessions = resolve_sessions(args.sessions, pdir)

    main_runs, agents = [], []
    for sp in sessions:
        m = analyse_transcript(sp, pricing, since, until)
        m["session_id"] = sp.stem
        main_runs.append(m)
        sub_dir = sp.with_suffix("") / "subagents"
        for af in sorted(sub_dir.glob("agent-*.jsonl")) if sub_dir.is_dir() else []:
            a = analyse_transcript(af, pricing, since, until)
            if a["start"] is None:
                continue  # entirely outside the window
            meta_p = af.with_suffix(".meta.json")
            meta = json.loads(meta_p.read_text()) if meta_p.exists() else {}
            a.update({
                "agent_id": af.stem.removeprefix("agent-"), "session_id": sp.stem,
                "agent_type": meta.get("agentType", "?"), "description": meta.get("description"),
                "model_alias": meta.get("model"), "spawn_depth": meta.get("spawnDepth", 1),
                "background": meta.get("requestShape") == "background",
                "finished": meta.get("finished"), "tool_use_id": meta.get("toolUseId"),
            })
            agents.append(a)

    # parent linkage: which transcript issued the Agent tool_use
    owner = {}
    for m in main_runs:
        for s in m["spawns"]:
            owner[s["tool_use_id"]] = ("main", s)
    for a in agents:
        for s in a["spawns"]:
            owner[s["tool_use_id"]] = (a["agent_id"], s)
    for a in agents:
        parent, sp = owner.get(a["tool_use_id"], (None, None))
        a["parent"] = parent
        if sp:
            a["spawn_prompt_chars"] = sp["prompt_chars"]
            a["result_chars"] = sp.get("result_chars")

    agents.sort(key=lambda a: a["start"] or "")
    for i, a in enumerate(agents, 1):
        a["order"] = i
    for a in agents:
        s, e = parse_ts(a["start"]), parse_ts(a["end"])
        a["ran_parallel_with"] = [b["order"] for b in agents
                                  if b is not a and overlap(s, e, parse_ts(b["start"]), parse_ts(b["end"]))]

    # cross-agent duplication
    read_by, cmd_by = collections.defaultdict(set), collections.defaultdict(set)
    for who, m in [("main", m) for m in main_runs] + [(f"#{a['order']} {a['agent_type']}", a) for a in agents]:
        for f in m["files_read"]:
            read_by[f].add(who)
        for c in m["bash_commands"]:
            cmd_by[c].add(who)
    dup_reads = {f: sorted(w) for f, w in read_by.items() if len(w) > 1}
    dup_cmds = {c: sorted(w) for c, w in cmd_by.items() if len(w) > 1}

    def tok_sum(runs):
        keys = ("input", "cache_creation", "cache_read", "output", "total", "requests", "unpriced_requests")
        out = {k: sum(r["tokens"][k] for r in runs) for k in keys}
        out["cost_usd"] = round(sum(r["tokens"]["cost_usd"] for r in runs), 2)
        return out

    by_type = collections.defaultdict(lambda: {"count": 0, "total_tokens": 0, "output_tokens": 0,
                                               "cost_usd": 0.0, "duration_s": 0, "tokens": []})
    for a in agents:
        t = by_type[a["agent_type"]]
        t["count"] += 1
        t["total_tokens"] += a["tokens"]["total"]
        t["output_tokens"] += a["tokens"]["output"]
        t["cost_usd"] = round(t["cost_usd"] + a["tokens"]["cost_usd"], 4)
        t["duration_s"] += a["duration_s"] or 0
        t["tokens"].append(a["tokens"]["total"])
    outliers = []
    for typ, t in by_type.items():
        med = statistics.median(t.pop("tokens"))
        outliers += [a["order"] for a in agents
                     if a["agent_type"] == typ and t["count"] > 1 and a["tokens"]["total"] > 2 * med]

    starts = [parse_ts(x["start"]) for x in main_runs + agents if x["start"]]
    ends = [parse_ts(x["end"]) for x in main_runs + agents if x["end"]]
    summary = {
        "sessions": [m["session_id"] for m in main_runs],
        "window": {"since": args.since, "until": args.until},
        "wall_clock_s": int((max(ends) - min(starts)).total_seconds()) if starts and ends else None,
        "agents_launched": len(agents),
        "agents_unfinished": [a["order"] for a in agents if a["finished"] is False],
        "max_spawn_depth": max([a["spawn_depth"] for a in agents], default=0),
        "tokens_main": tok_sum(main_runs),
        "tokens_agents": tok_sum(agents),
        "tokens_all": tok_sum(main_runs + agents),
        "by_agent_type": dict(by_type),
        "token_outliers": sorted(outliers),
        "tool_errors_total": sum(x["error_count"] for x in main_runs + agents),
        "duplicate_reads": dict(sorted(dup_reads.items(), key=lambda kv: -len(kv[1]))[:40]),
        "duplicate_commands": dict(sorted(dup_cmds.items(), key=lambda kv: -len(kv[1]))[:30]),
        "self_retros": {"present": sum(1 for a in agents if a["self_retro"]),
                        "missing": [a["order"] for a in agents if not a["self_retro"]]},
        "model_candidates": model_candidates(agents, pricing),
        "versions": versions(project, agents, main_runs),
        "pricing": {"source": pricing.doc.get("source"), "checked": pricing.doc.get("checked"),
                    "guessed_models": pricing.guessed},
        "note": "tokens.total = input + cache_creation + cache_read + output. cost_usd is the API-equivalent "
                "price from references/pricing.json (on a subscription it is not what you pay).",
    }
    if state is not None:
        summary["reviewers"] = reviewer_precision(state)

    timeline = [{
        "order": a["order"], "start": a["start"], "duration_s": a["duration_s"], "type": a["agent_type"],
        "description": a["description"], "parent": a["parent"], "depth": a["spawn_depth"],
        "background": a["background"], "parallel_with": a["ran_parallel_with"],
        "total_tokens": a["tokens"]["total"], "output_tokens": a["tokens"]["output"],
        "cost_usd": a["tokens"]["cost_usd"], "errors": a["error_count"],
        "model": a["model"] or a["model_alias"], "has_retro": bool(a["self_retro"]),
    } for a in agents]

    for x in main_runs + agents:
        x.pop("_requests", None)

    if args.history:
        rv = summary.get("reviewers") or {}
        line = {
            "date": datetime.now().astimezone().isoformat(timespec="seconds"), "slug": args.slug,
            "sessions": summary["sessions"], "agents": len(agents),
            "agents_by_type": {k: v["count"] for k, v in by_type.items()},
            "tokens_total": summary["tokens_all"]["total"], "tokens_output": summary["tokens_all"]["output"],
            "cost_usd": summary["tokens_all"]["cost_usd"], "cost_usd_agents": summary["tokens_agents"]["cost_usd"],
            "wall_clock_s": summary["wall_clock_s"], "tool_errors": summary["tool_errors_total"],
            "fix_rounds": rv.get("rounds"),
            "precision": {k: v["precision"] for k, v in rv.get("by_source", {}).items()} or None,
            "versions": summary["versions"],
        }
        hp = Path(args.history)
        hp.parent.mkdir(parents=True, exist_ok=True)
        with hp.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(line, ensure_ascii=False) + "\n")

    doc = {"summary": summary, "timeline": timeline, "main": main_runs, "agents": agents}
    if args.agent:
        hit = [a for a in agents if a["order"] == args.agent]
        if not hit:
            sys.exit(f"no agent #{args.agent} (have 1..{len(agents)})")
        print(json.dumps(hit[0], ensure_ascii=False, indent=1))
        return
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
        print(json.dumps({"written": args.out, "summary": summary, "timeline": timeline},
                         ensure_ascii=False, indent=1))
    else:
        print(json.dumps(doc, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
