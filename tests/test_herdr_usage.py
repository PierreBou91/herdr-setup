"""Fixture tests for bin/herdr-usage (made-up transcripts, no real data).

Run: python3 -m unittest discover -s tests
"""

import json
import os
import sqlite3
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "bin", "herdr-usage")
with open(os.path.join(ROOT, "usage", "prices.json")) as f:
    PRICES = json.load(f)["models"]

SESSION = "11111111-2222-3333-4444-555555555555"


def claude_line(mid, req, model="claude-opus-5-5", ts="2026-12-01T10:00:00.000Z", session=SESSION,
                agent_id=None, **usage):
    u = {"input_tokens": usage.get("input", 0), "cache_read_input_tokens": usage.get("read", 0),
         "cache_creation_input_tokens": usage.get("w5", 0) + usage.get("w1", 0),
         "cache_creation": {"ephemeral_5m_input_tokens": usage.get("w5", 0),
                            "ephemeral_1h_input_tokens": usage.get("w1", 0)},
         "output_tokens": usage.get("out", 0), "output_tokens_details": {"thinking_tokens": usage.get("think", 0)},
         "server_tool_use": {"web_search_requests": 0}, "speed": usage.get("speed", "standard"),
         "inference_geo": usage.get("geo", "global")}
    d = {"type": "assistant", "sessionId": session, "requestId": req, "timestamp": ts, "cwd": "/tmp/proj",
         "isSidechain": bool(agent_id), "message": {"id": mid, "model": model, "usage": u}}
    if agent_id:
        d["agentId"] = agent_id
    return json.dumps(d)


def codex_rec(rid, inp, cached, out, model="gpt-6.2-sol", ts="2026-12-01T11:00:00.000Z", session="cx-1", cw=0):
    return json.dumps({"timestamp": ts, "type": "token_usage_record", "payload": {
        "thread_id": session, "session_id": session, "turn_id": "t", "response_id": rid, "model": model,
        "usage": {"input_tokens": inp, "cached_input_tokens": cached, "cache_write_input_tokens": cw,
                  "output_tokens": out, "reasoning_output_tokens": 0, "total_tokens": inp + out}}})


def codex_count(total_in, total_cached, total_out, ts="2026-12-01T11:00:01.000Z", used5h=17.0):
    return json.dumps({"timestamp": ts, "type": "event_msg", "payload": {
        "type": "token_count",
        "info": {"total_token_usage": {"input_tokens": total_in, "cached_input_tokens": total_cached,
                                       "cache_write_input_tokens": 0, "output_tokens": total_out,
                                       "reasoning_output_tokens": 0, "total_tokens": total_in + total_out}},
        "rate_limits": {"primary": {"used_percent": used5h, "window_minutes": 300, "resets_at": 1800000000},
                        "secondary": {"used_percent": 3.0, "window_minutes": 10080, "resets_at": 1800500000},
                        "plan_type": "plus"}}})


def codex_head(session="cx-1", model="gpt-6.2-sol"):
    return [json.dumps({"timestamp": "2026-12-01T10:59:00.000Z", "type": "session_meta",
                        "payload": {"id": session, "cwd": "/tmp/proj"}}),
            json.dumps({"timestamp": "2026-12-01T10:59:01.000Z", "type": "turn_context",
                        "payload": {"model": model, "cwd": "/tmp/proj"}})]


def cost(model, input=0, read=0, w5=0, w1=0, out=0):
    p = PRICES[model]
    return (input * p["input"] + read * p["cache_read"] + w5 * p["cache_write_short"]
            + w1 * p["cache_write_long"] + out * p["output"]) / 1e6


class Env:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = self.tmp.name
        self.claude = os.path.join(t, "claude")
        self.codex = os.path.join(t, "codex")
        self.state = os.path.join(t, "state")
        self.env = dict(os.environ, CLAUDE_CONFIG_DIR=self.claude, CODEX_HOME=self.codex,
                        HERDR_USAGE_STATE=self.state, HERDR_RESUME_STATE=os.path.join(t, "resume"),
                        HERDR_USAGE_NAME="desktop")
        os.makedirs(os.path.join(self.claude, "projects", "-tmp-proj"))
        os.makedirs(os.path.join(self.codex, "sessions", "2026", "12", "01"))

    def claude_file(self, name):
        p = os.path.join(self.claude, "projects", "-tmp-proj", name)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        return p

    def codex_file(self, name):
        return os.path.join(self.codex, "sessions", "2026", "12", "01", name)

    def run(self, *args, stdin=None, state=None):
        env = dict(self.env)
        if state:
            env["HERDR_USAGE_STATE"] = state
        p = subprocess.run([SCRIPT, *args], env=env, input=stdin, capture_output=True, text=True, timeout=60)
        if p.returncode != 0:
            raise AssertionError(f"herdr-usage {' '.join(args)} failed: {p.stderr}")
        return p.stdout

    def rows(self, where="1=1", state=None):
        db = sqlite3.connect(os.path.join(state or self.state, "usage.db"))
        db.row_factory = sqlite3.Row
        try:
            return [dict(r) for r in db.execute(f"SELECT * FROM responses WHERE {where} ORDER BY ts, rid")]
        finally:
            db.close()

    def summary(self, *args):
        return json.loads(self.run("summary", "--range", "all", *args))


def write(path, lines, mode="w"):
    with open(path, mode) as f:
        f.write("".join(l + "\n" for l in lines))


class ClaudeTests(unittest.TestCase):
    def setUp(self):
        self.e = Env()

    def tearDown(self):
        self.e.tmp.cleanup()

    def test_duplicate_lines_count_once(self):
        line = claude_line("msg_1", "req_1", input=10, read=1000, w5=200, w1=300, out=50)
        write(self.e.claude_file(f"{SESSION}.jsonl"), [line, line, line])
        self.e.run("update")
        rows = self.e.rows()
        self.assertEqual(len(rows), 1)
        r = rows[0]
        self.assertEqual((r["input"], r["cache_read"], r["cache_w_short"], r["cache_w_long"], r["output"]),
                         (10, 1000, 200, 300, 50))
        self.assertAlmostEqual(r["cost"], cost("claude-opus-5-5", 10, 1000, 200, 300, 50), places=9)

    def test_growing_subagent_rows_keep_largest_values(self):
        sub = self.e.claude_file(f"{SESSION}/subagents/agent-abc.jsonl")
        write(sub, [claude_line("msg_2", "req_2", agent_id="abc", input=3, read=500, w5=100, out=5),
                    claude_line("msg_2", "req_2", agent_id="abc", input=3, read=500, w5=100, out=480, think=40),
                    claude_line("msg_2", "req_2", agent_id="abc", input=3, read=500, w5=100, out=5)])  # a stale copy
        self.e.run("update")
        rows = self.e.rows()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["output"], 480)
        self.assertEqual(rows[0]["reasoning"], 40)
        self.assertEqual(rows[0]["session"], SESSION)
        self.assertEqual(rows[0]["sub"], "abc")
        # Thinking is inside output: it is never charged twice.
        self.assertAlmostEqual(rows[0]["cost"], cost("claude-opus-5-5", 3, 500, 100, 0, 480), places=9)

    def test_partial_lines_and_nul_bytes(self):
        path = self.e.claude_file(f"{SESSION}.jsonl")
        full = claude_line("msg_1", "req_1", input=1, out=10)
        second = claude_line("msg_2", "req_2", input=2, out=20, ts="2026-12-01T10:01:00.000Z")
        with open(path, "wb") as f:
            f.write(full.encode() + b"\n" + b"\x00\x00{\"type\":\"assist\n" + second[:40].encode())
        self.e.run("update")
        self.assertEqual(len(self.e.rows()), 1)
        with open(path, "ab") as f:
            f.write(second[40:].encode() + b"\n")
        self.e.run("update")
        self.assertEqual([r["output"] for r in self.e.rows()], [10, 20])
        self.e.run("update")
        self.assertEqual(len(self.e.rows()), 2)

    def test_rerun_is_harmless(self):
        write(self.e.claude_file(f"{SESSION}.jsonl"), [claude_line("msg_1", "req_1", input=1, out=10)])
        self.e.run("update")
        seq = self.e.rows()[0]["seq"]
        # Rewriting the file (new inode, same content) rereads it without double counting.
        p = self.e.claude_file(f"{SESSION}.jsonl")
        os.rename(p, p + ".old")
        write(p, [claude_line("msg_1", "req_1", input=1, out=10)])
        os.remove(p + ".old")
        self.e.run("update")
        rows = self.e.rows()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["seq"], seq)

    def test_synthetic_skipped_and_unknown_model_unpriced(self):
        write(self.e.claude_file(f"{SESSION}.jsonl"), [
            claude_line("msg_s", "req_s", model="<synthetic>"),
            claude_line("msg_u", "req_u", model="claude-mystery-9-1-20270101", input=5, out=5),
            claude_line("msg_k", "req_k", input=5, out=5)])
        self.e.run("update")
        rows = self.e.rows()
        self.assertEqual(sorted(r["model"] for r in rows), ["claude-mystery-9-1", "claude-opus-5-5"])
        unk = [r for r in rows if r["model"] == "claude-mystery-9-1"][0]
        self.assertIsNone(unk["cost"])
        s = self.e.summary()
        self.assertEqual(s["totals"]["unpriced"], 1)
        self.assertEqual(s["totals"]["unpriced_models"], ["claude-mystery-9-1"])
        self.assertAlmostEqual(s["totals"]["cost"], round(cost("claude-opus-5-5", 5, 0, 0, 0, 5), 4), places=4)

    def test_price_variants(self):
        write(self.e.claude_file(f"{SESSION}.jsonl"), [
            claude_line("m1", "r1", model="claude-haiku-5-5", input=10, read=150000, out=100),  # long prompt
            claude_line("m2", "r2", model="claude-haiku-5-5", input=10, read=1000, out=100),
            claude_line("m3", "r3", input=1000, out=1000, speed="fast"),
            claude_line("m4", "r4", input=1000, out=1000, geo="us")])
        self.e.run("update")
        c = {r["rid"]: r["cost"] for r in self.e.rows()}
        lng = PRICES["claude-haiku-5-5"]["long"]
        self.assertAlmostEqual(c["m1/r1"], (10 * lng["input"] + 150000 * lng["cache_read"] + 100 * lng["output"]) / 1e6)
        self.assertAlmostEqual(c["m2/r2"], cost("claude-haiku-5-5", 10, 1000, 0, 0, 100))
        fast = PRICES["claude-opus-5-5"]["fast"]
        self.assertAlmostEqual(c["m3/r3"], (1000 * fast["input"] + 1000 * fast["output"]) / 1e6)
        self.assertAlmostEqual(c["m4/r4"], cost("claude-opus-5-5", 1000, 0, 0, 0, 1000) * 1.1)


class CodexTests(unittest.TestCase):
    def setUp(self):
        self.e = Env()

    def tearDown(self):
        self.e.tmp.cleanup()

    def test_records_one_row_per_response(self):
        write(self.e.codex_file("rollout-a.jsonl"), codex_head() + [
            codex_rec("resp_1", 20000, 13000, 300), codex_count(20000, 13000, 300),
            codex_rec("resp_2", 300000, 290000, 50, ts="2026-12-01T11:05:00.000Z"),
            codex_count(320000, 303000, 350, ts="2026-12-01T11:05:01.000Z", used5h=21.0)])
        self.e.run("update")
        rows = self.e.rows()
        self.assertEqual([r["rid"] for r in rows], ["resp_1", "resp_2"])
        self.assertEqual((rows[0]["input"], rows[0]["cache_read"]), (7000, 13000))
        self.assertAlmostEqual(rows[0]["cost"], cost("gpt-6.2-sol", 7000, 13000, 0, 0, 300))
        lng = PRICES["gpt-6.2-sol"]["long"]  # 300k input > 272k
        self.assertAlmostEqual(rows[1]["cost"], (10000 * lng["input"] + 290000 * lng["cache_read"] + 50 * lng["output"]) / 1e6)
        lim = {l["window"]: l for l in self.e.summary()["limits"]}
        self.assertEqual(lim["5h"]["used"], 21.0)
        self.assertEqual(lim["7d"]["plan"], "plus")

    def test_old_file_without_records_uses_total_differences(self):
        write(self.e.codex_file("rollout-old.jsonl"), codex_head() + [
            codex_count(1000, 500, 10), codex_count(1000, 500, 10),  # a repeat
            codex_count(3000, 2000, 30, ts="2026-12-01T11:01:00.000Z")])
        self.e.run("update")
        rows = self.e.rows()
        self.assertEqual(len(rows), 2)
        self.assertEqual(sum(r["input"] + r["cache_read"] for r in rows), 3000)
        self.assertEqual(sum(r["output"] for r in rows), 30)

    def test_records_replace_fallback_rows(self):
        path = self.e.codex_file("rollout-b.jsonl")
        write(path, codex_head() + [codex_count(1000, 500, 10)])
        self.e.run("update")
        self.assertEqual(len(self.e.rows()), 1)
        write(path, [codex_rec("resp_9", 1000, 500, 10), codex_count(1000, 500, 10)], mode="a")
        self.e.run("update")
        self.assertEqual([r["rid"] for r in self.e.rows()], ["resp_9"])


class LiveTests(unittest.TestCase):
    def setUp(self):
        self.e = Env()

    def tearDown(self):
        self.e.tmp.cleanup()

    def test_live_terminal_cost_burn_and_helpers(self):
        import time
        now = time.time()
        iso = lambda t: time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(t))
        helper_session = "99999999-2222-3333-4444-555555555555"
        write(self.e.claude_file(f"{SESSION}.jsonl"), [
            claude_line("m1", "r1", ts=iso(now - 3000), input=1000, out=1000),
            claude_line("m2", "r2", ts=iso(now - 120), input=1000, out=1000)])
        write(self.e.claude_file(f"{helper_session}.jsonl"), [
            claude_line("m3", "r3", session=helper_session, ts=iso(now - 60), input=1000, out=1000)])
        os.makedirs(self.e.state, exist_ok=True)
        write(os.path.join(self.e.state, "sessions.jsonl"), [
            json.dumps({"session": SESSION, "terminal": "t1", "agent": "claude", "at": int(now - 3600), "space": "S"}),
            json.dumps({"session": helper_session, "terminal": "t2", "agent": "claude", "at": int(now - 100),
                        "parent": "t1"})])
        one = cost("claude-opus-5-5", 1000, 0, 0, 0, 1000)
        s = json.loads(self.e.run("summary", "--update", "--range", "today", "--live", "t1,t9"))
        t1 = s["live"]["t1"]
        self.assertAlmostEqual(t1["cost"], round(2 * one, 4), places=4)
        self.assertAlmostEqual(t1["burn10"], round(one, 4), places=4)
        self.assertEqual(len(t1["spark"]), 12)
        self.assertEqual([h["terminal"] for h in t1["helpers"]], ["t2"])
        self.assertAlmostEqual(t1["helpers_cost"], round(one, 4), places=4)
        self.assertIsNone(s["live"]["t9"])


class ReviewRegressionTests(unittest.TestCase):
    """Cases from the Codex review (docs/plans/usage-pane/review-codex.md)."""

    def setUp(self):
        self.e = Env()

    def tearDown(self):
        self.e.tmp.cleanup()

    def test_old_rollout_resumed_by_new_codex_keeps_old_usage(self):
        path = self.e.codex_file("rollout-mixed.jsonl")
        write(path, codex_head() + [codex_count(1000, 0, 10)])  # old Codex: totals only
        self.e.run("update")
        write(path, [codex_rec("resp_new", 2000, 0, 20, ts="2026-12-01T11:10:00.000Z"),
                     codex_count(3000, 0, 30, ts="2026-12-01T11:10:01.000Z")], mode="a")
        self.e.run("update")
        rows = self.e.rows()
        self.assertEqual(sum(r["input"] for r in rows), 3000)
        self.assertEqual(sum(r["output"] for r in rows), 30)
        # A fresh scan of the same file gives the same answer.
        fresh = os.path.join(self.e.tmp.name, "fresh")
        self.e.run("update", state=fresh)
        self.assertEqual(sum(r["input"] for r in self.e.rows(state=fresh)), 3000)

    def test_deleted_rows_reach_synced_machines(self):
        path = self.e.codex_file("rollout-del.jsonl")
        write(path, codex_head() + [codex_count(1000, 500, 10)])
        self.e.run("update")
        other = os.path.join(self.e.tmp.name, "desk")
        self.e.run("import", "--machine", "vps", stdin=self.e.run("export", "--since", "0"), state=other)
        self.assertEqual(len(self.e.rows(state=other)), 1)
        last = json.loads(self.e.run("export").strip().splitlines()[-1])["seq"]
        write(path, [codex_rec("resp_9", 1000, 500, 10)], mode="a")  # the same response, now recorded
        self.e.run("update")
        self.e.run("import", "--machine", "vps", stdin=self.e.run("export", "--since", str(last)), state=other)
        self.assertEqual([r["rid"] for r in self.e.rows(state=other)], ["resp_9"])

    def test_metadata_only_change_reprices(self):
        p = self.e.claude_file(f"{SESSION}.jsonl")
        write(p, [claude_line("m1", "r1", input=1000, out=1000)])
        self.e.run("update")
        write(p, [claude_line("m1", "r1", input=1000, out=1000, speed="fast")], mode="a")
        self.e.run("update")
        fast = PRICES["claude-opus-5-5"]["fast"]
        self.assertAlmostEqual(self.e.rows()[0]["cost"], (1000 * fast["input"] + 1000 * fast["output"]) / 1e6)


class SyncAndStatusTests(unittest.TestCase):
    def setUp(self):
        self.e = Env()

    def tearDown(self):
        self.e.tmp.cleanup()

    def test_export_import_roundtrip_is_idempotent(self):
        write(self.e.claude_file(f"{SESSION}.jsonl"), [claude_line("msg_1", "req_1", input=1, out=10),
                                                      claude_line("msg_2", "req_2", input=2, out=20)])
        self.e.run("update")
        dump = self.e.run("export", "--since", "0")
        other = os.path.join(self.e.tmp.name, "desk")
        self.e.run("import", "--machine", "vps", stdin=dump, state=other)
        self.e.run("import", "--machine", "vps", stdin=dump, state=other)
        rows = self.e.rows(state=other)
        self.assertEqual(len(rows), 2)
        self.assertEqual({r["machine"] for r in rows}, {"vps"})
        # Nothing new after the last seq.
        last = json.loads(dump.strip().splitlines()[-1])["seq"]
        self.assertEqual(self.e.run("export", "--since", str(last)).strip().splitlines()[-1],
                         json.dumps({"t": "end", "seq": last}))

    def test_cut_export_saves_nothing(self):
        write(self.e.claude_file(f"{SESSION}.jsonl"), [claude_line("msg_1", "req_1", input=1, out=10)])
        self.e.run("update")
        dump = "\n".join(self.e.run("export").splitlines()[:-1])  # no end line
        other = os.path.join(self.e.tmp.name, "desk")
        p = subprocess.run([SCRIPT, "import", "--machine", "vps"], env=dict(self.e.env, HERDR_USAGE_STATE=other),
                           input=dump, capture_output=True, text=True)
        self.assertNotEqual(p.returncode, 0)
        db = os.path.join(other, "usage.db")
        self.assertTrue(not os.path.exists(db) or self.e.rows(state=other) == [])

    def test_statusline_saves_json_and_feeds_limits(self):
        payload = {"session_id": SESSION, "model": {"display_name": "Opus 5.5"},
                   "context_window": {"used_percentage": 38.2},
                   "rate_limits": {"five_hour": {"used_percentage": 72, "resets_at": 1800000000},
                                   "seven_day": {"used_percentage": 31, "resets_at": 1800400000}}}
        out = self.e.run("statusline", stdin=json.dumps(payload))
        self.assertEqual(out.strip(), "Opus 5.5 · ctx 38% · 5h 72% · wk 31%")
        self.assertTrue(os.path.exists(os.path.join(self.e.state, "claude-status", f"{SESSION}.json")))
        self.e.run("update")
        lim = {(l["agent"], l["window"]): l["used"] for l in self.e.summary()["limits"]}
        self.assertEqual(lim[("claude", "5h")], 72)
        # Garbage in: still a line out.
        self.assertTrue(self.e.run("statusline", stdin="not json").strip())


if __name__ == "__main__":
    unittest.main()
