"""Fixture tests for bin/herdr-projects (made-up projects and transcripts, no real data).

Run: python3 -m unittest discover -s tests
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "bin", "herdr-projects")
DAY = 86400
NOW = 1796500000.0           # a fixed "now" (Dec 2026)
SECRET = "sk-test-SECRET-do-not-show-0123456789"


def sh(*args, cwd=None):
    env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.invalid",
               GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.invalid")
    subprocess.run(args, cwd=cwd, check=True, capture_output=True, env=env)


class Fixture:
    def __init__(self):
        self.root = tempfile.mkdtemp(prefix="herdr-projects-test-")
        self.claude = os.path.join(self.root, "claude")
        self.codex = os.path.join(self.root, "codex")
        self.cache = os.path.join(self.root, "cache")
        self.work = os.path.join(self.root, "work")
        self.bin = os.path.join(self.root, "bin")
        for d in (self.claude, self.codex, self.work, self.bin):
            os.makedirs(d)
        self.projects = []
        self.config = os.path.join(self.root, "config.json")
        self.ledger_file = os.path.join(self.root, "ledger.json")
        with open(self.config, "w") as f:
            json.dump({"ledger": ["cat", self.ledger_file],
                       "search": [sys.executable, "-c", "import json,sys; print(json.dumps({'hits': sys.argv[1:]}))",
                                  "{words}"]}, f)
        # Fake agent programs so lib/agents.sh finds them.
        for name in ("claude", "codex"):
            p = os.path.join(self.bin, name)
            with open(p, "w") as f:
                f.write("#!/bin/sh\nexit 0\n")
            os.chmod(p, 0o755)

    def env(self, now=NOW):
        e = dict(os.environ, CLAUDE_CONFIG_DIR=self.claude, CODEX_HOME=self.codex,
                 HERDR_PROJECTS_CONFIG=self.config, HERDR_PROJECTS_CACHE=self.cache,
                 PATH=self.bin + os.pathsep + os.environ.get("PATH", ""))
        if now is not None:
            e["HERDR_PROJECTS_NOW"] = str(now)
        return e

    def folder(self, name):
        p = os.path.join(self.work, name)
        os.makedirs(p, exist_ok=True)
        return p

    def project(self, pid, folders, status="active", git=False):
        self.projects.append({
            "id": pid, "name": pid.title(), "kind": "experiment", "status": status,
            "summary": "made up", "last_activity": "2026-12-01",
            "folders": [{"path": f, "exists": True, "git": git, "last_activity": "2026-12-01", "summary": ""}
                        for f in folders]})
        self.write_ledger()

    def write_ledger(self):
        with open(self.ledger_file, "w") as f:
            json.dump({"generated_at": "2026-12-05T00:00:00", "schema": 1, "projects": self.projects}, f)

    def claude_conv(self, sid, cwd, mtime=NOW, titles=(), custom=None, extra_lines=()):
        d = os.path.join(self.claude, "projects", cwd.replace("/", "-"))
        os.makedirs(d, exist_ok=True)
        p = os.path.join(d, sid + ".jsonl")
        lines = [
            {"type": "file-history-snapshot", "messageId": "m0"},
            {"parentUuid": None, "cwd": cwd, "sessionId": sid, "type": "user",
             "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(mtime - 3600)),
             # Message text that looks like a title record and holds a secret: must never come out.
             "message": {"role": "user", "content": f'paste: {SECRET} {{"type":"ai-title","aiTitle":"{SECRET}"}}'}},
            {"type": "assistant", "cwd": cwd, "sessionId": sid, "message": {"content": [{"type": "text", "text": SECRET}]}},
        ]
        lines += [{"type": "ai-title", "aiTitle": t, "sessionId": sid} for t in titles]
        if custom:
            lines.append({"type": "custom-title", "customTitle": custom, "sessionId": sid})
        lines += list(extra_lines)
        with open(p, "w") as f:
            for l in lines:
                f.write(json.dumps(l, separators=(",", ":")) + "\n")
        os.utime(p, (mtime, mtime))
        return p

    def codex_conv(self, sid, cwd, mtime=NOW, title=None):
        d = os.path.join(self.codex, "sessions", "2026", "12", "01")
        os.makedirs(d, exist_ok=True)
        p = os.path.join(d, f"rollout-2026-12-01T10-00-00-{sid}.jsonl")
        with open(p, "w") as f:
            f.write(json.dumps({"timestamp": "2026-12-01T10:00:00.000Z", "type": "session_meta",
                                "payload": {"id": sid, "cwd": cwd, "timestamp": "2026-12-01T10:00:00.000Z",
                                            "instructions": "base instructions"}}) + "\n")
            f.write(json.dumps({"type": "response_item", "payload": {"content": SECRET}}) + "\n")
        os.utime(p, (mtime, mtime))
        if title:
            with open(os.path.join(self.codex, "session_index.jsonl"), "a") as f:
                f.write(json.dumps({"id": sid, "thread_name": title, "updated_at": "2026-12-01T10:00:00Z"}) + "\n")
        return p

    def run(self, *args, now=NOW):
        r = subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, env=self.env(now))
        self.last_stdout = r.stdout
        if r.returncode != 0:
            raise AssertionError(f"exit {r.returncode}: {r.stderr}\n{r.stdout}")
        return json.loads(r.stdout)

    def cleanup(self):
        shutil.rmtree(self.root, ignore_errors=True)


class Base(unittest.TestCase):
    def setUp(self):
        self.fx = Fixture()

    def tearDown(self):
        self.fx.cleanup()

    def convs(self, state, pid):
        return state["live"]["projects"][pid]["conversations"]


class TestConfig(Base):
    def test_not_configured(self):
        os.remove(self.fx.config)
        s = self.fx.run("state")
        self.assertEqual(s["error"], "not_configured")
        self.assertIsNone(s["ledger"])

    def test_ledger_failure_is_reported(self):
        with open(self.fx.config, "w") as f:
            json.dump({"ledger": ["false"]}, f)
        s = self.fx.run("state")
        self.assertTrue(s["error"].startswith("ledger:"))

    def test_ledger_passed_through(self):
        self.fx.project("alpha", [self.fx.folder("alpha")])
        s = self.fx.run("state")
        self.assertIsNone(s["error"])
        self.assertEqual(s["ledger"]["projects"][0]["id"], "alpha")

    def test_search_expands_words(self):
        self.assertEqual(self.fx.run("search", "boat", "rota")["hits"], ["boat", "rota"])


    def test_odd_ledger_and_cache(self):
        for bad in ("[]", '{"projects": null}', '{"projects": {"a": 1}}'):
            with open(self.fx.ledger_file, "w") as f:
                f.write(bad)
            s = self.fx.run("state")
            self.assertTrue(s["error"].startswith("ledger:"), bad)
        a = self.fx.folder("alpha")
        self.fx.projects = [None, {"id": 3}, {"id": "alpha", "folders": [{"path": a}, None, {"path": 5}]}]
        self.fx.write_ledger()
        s = self.fx.run("state")
        self.assertEqual([p["id"] for p in s["ledger"]["projects"]], ["alpha"])
        with open(os.path.join(self.fx.cache, "cache.json"), "w") as f:
            f.write('{"version": 1, "conversations": [], "gitlog": 3}')
        self.assertIsNone(self.fx.run("state")["error"])


class TestConversations(Base):
    def test_claude_and_codex(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        self.fx.claude_conv("c-1", a, titles=["First title", "Better title"])
        self.fx.claude_conv("c-2", a, mtime=NOW - 5 * DAY, titles=["Auto"], custom="Named by hand")
        self.fx.codex_conv("x-1", a, mtime=NOW - DAY, title="Codex thread")
        s = self.fx.run("state")
        cs = self.convs(s, "alpha")
        self.assertEqual([c["id"] for c in cs], ["c-1", "x-1", "c-2"])  # newest first
        by = {c["id"]: c for c in cs}
        self.assertEqual(by["c-1"]["title"], "Better title")       # last ai-title wins
        self.assertEqual(by["c-2"]["title"], "Named by hand")      # a custom title beats the ai title
        self.assertEqual(by["x-1"]["title"], "Codex thread")
        self.assertEqual(by["x-1"]["agent"], "codex")
        self.assertIsNone(by["x-1"]["days_left"])                  # Codex keeps sessions
        self.assertEqual(by["c-1"]["cwd"], a)
        self.assertEqual(s["live"]["retention"], {"claude_days": 30, "codex_days": None})

    def test_expiry_math(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        self.fx.claude_conv("d0", a, mtime=NOW)
        self.fx.claude_conv("d23", a, mtime=NOW - 7 * DAY)
        self.fx.claude_conv("d29", a, mtime=NOW - 29 * DAY)
        self.fx.claude_conv("d30", a, mtime=NOW - 30 * DAY)
        self.fx.claude_conv("d31", a, mtime=NOW - 31 * DAY)   # past due, not yet deleted
        by = {c["id"]: c for c in self.convs(self.fx.run("state"), "alpha")}
        self.assertEqual(by["d0"]["days_left"], 30)
        self.assertEqual(by["d23"]["days_left"], 23)
        self.assertEqual(by["d29"]["days_left"], 1)
        self.assertEqual(by["d30"]["days_left"], 0)
        self.assertEqual(by["d31"]["days_left"], 0)
        self.assertEqual(by["d29"]["expires_at"], NOW + DAY)

    def test_cleanup_period_setting(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        with open(os.path.join(self.fx.claude, "settings.json"), "w") as f:
            json.dump({"cleanupPeriodDays": 90}, f)
        self.fx.claude_conv("c", a, mtime=NOW - 40 * DAY)
        s = self.fx.run("state")
        self.assertEqual(self.convs(s, "alpha")[0]["days_left"], 50)
        self.assertEqual(s["live"]["retention"]["claude_days"], 90)

    def test_running_session(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        self.fx.claude_conv("live-1", a)
        self.fx.claude_conv("gone-1", a)
        d = os.path.join(self.fx.claude, "sessions")
        os.makedirs(d)
        with open(os.path.join(d, f"{os.getpid()}.json"), "w") as f:
            json.dump({"pid": os.getpid(), "sessionId": "live-1", "status": "busy"}, f)
        with open(os.path.join(d, "999999999.json"), "w") as f:
            json.dump({"pid": 999999999, "sessionId": "gone-1"}, f)
        by = {c["id"]: c for c in self.convs(self.fx.run("state"), "alpha")}
        self.assertTrue(by["live-1"]["running"])
        self.assertFalse(by["gone-1"]["running"])

    def test_privacy(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        self.fx.claude_conv("c", a, titles=["Safe title"])
        self.fx.codex_conv("x", a, title="Safe codex")
        self.fx.run("state")
        self.assertNotIn(SECRET, self.fx.last_stdout)
        with open(os.path.join(self.fx.cache, "cache.json")) as f:
            self.assertNotIn(SECRET, f.read())
        self.assertNotIn("ai-title", json.dumps(self.convs(json.loads(self.fx.last_stdout), "alpha")))

    def test_cwd_inside_a_tool_call_is_ignored(self):
        a, b = self.fx.folder("alpha"), self.fx.folder("beta")
        self.fx.project("alpha", [a])
        self.fx.projects.append({"id": "beta", "name": "Beta", "kind": "tooling", "status": "active",
                                 "folders": [{"path": b, "exists": True, "git": False}]})
        self.fx.write_ledger()
        d = os.path.join(self.fx.claude, "projects", "x")
        os.makedirs(d)
        with open(os.path.join(d, "tool.jsonl"), "w") as f:
            f.write(json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "input": {"cwd": b}}]}}) + "\n")
            f.write(json.dumps({"type": "user", "cwd": a, "message": {"content": "hi"}}) + "\n")
        s = self.fx.run("state")
        self.assertEqual([c["id"] for c in self.convs(s, "alpha")], ["tool"])
        self.assertEqual(self.convs(s, "beta"), [])

    def test_weeks(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        self.fx.claude_conv("c", a, mtime=NOW)
        self.fx.claude_conv("old", a, mtime=NOW - 400 * DAY)   # outside the timeline
        w = self.fx.run("state")["live"]["projects"]["alpha"]["weeks"]
        self.assertEqual(len(w), 26)
        self.assertEqual(w[-1], 1)
        self.assertEqual(sum(w), 1)


class TestMatching(Base):
    def test_longest_prefix(self):
        outer = self.fx.folder("outer")
        inner = self.fx.folder("outer/inner")
        sibling = self.fx.folder("outer-two")
        self.fx.project("outer", [outer])
        self.fx.project("inner", [inner])
        self.fx.claude_conv("in-deep", os.path.join(inner, "src", "deep"))
        self.fx.claude_conv("in-root", inner)
        self.fx.claude_conv("out", os.path.join(outer, "docs"))
        self.fx.claude_conv("sib", sibling)                         # a shared prefix is not a parent folder
        self.fx.claude_conv("home", self.fx.work)
        s = self.fx.run("state")
        self.assertEqual(sorted(c["id"] for c in self.convs(s, "inner")), ["in-deep", "in-root"])
        self.assertEqual([c["id"] for c in self.convs(s, "outer")], ["out"])
        self.assertEqual(s["live"]["unmatched_conversations"], 2)

    def test_trailing_slash_in_ledger(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a + "/"])
        self.fx.claude_conv("c", a)
        self.assertEqual(len(self.convs(self.fx.run("state"), "alpha")), 1)

    def test_symlinked_folder(self):
        real = self.fx.folder("real")
        link = os.path.join(self.fx.root, "link")
        os.symlink(real, link)
        self.fx.project("alpha", [link])
        self.fx.claude_conv("c", real)
        self.assertEqual(len(self.convs(self.fx.run("state"), "alpha")), 1)


@unittest.skipUnless(shutil.which("git"), "git not installed")
class TestGit(Base):
    def repo(self, name, remote=True):
        p = self.fx.folder(name)
        sh("git", "init", "-q", "-b", "main", cwd=p)
        with open(os.path.join(p, "a.txt"), "w") as f:
            f.write(name + "\n")   # distinct histories: the same one is counted once per project
        sh("git", "add", "a.txt", cwd=p)
        sh("git", "commit", "-q", "-m", "one", cwd=p)
        if remote:
            bare = os.path.join(self.fx.root, "remotes", name + ".git")
            sh("git", "init", "-q", "--bare", bare)
            sh("git", "remote", "add", "origin", bare, cwd=p)
            sh("git", "push", "-q", "-u", "origin", "main", cwd=p)
        return p

    def test_states(self):
        clean = self.repo("clean")
        dirty = self.repo("dirty")
        with open(os.path.join(dirty, "a.txt"), "a") as f:
            f.write("b\n")
        with open(os.path.join(dirty, "new.txt"), "w") as f:
            f.write("n\n")
        ahead = self.repo("ahead")
        with open(os.path.join(ahead, "a.txt"), "a") as f:
            f.write("c\n")
        sh("git", "commit", "-q", "-am", "two", cwd=ahead)
        branch = self.repo("branch")
        sh("git", "checkout", "-q", "-b", "feature", cwd=branch)
        with open(os.path.join(branch, "f.txt"), "w") as f:
            f.write("f\n")
        sh("git", "add", "f.txt", cwd=branch)
        sh("git", "commit", "-q", "-m", "feature", cwd=branch)   # no upstream, never pushed
        local = self.repo("local", remote=False)
        plain = self.fx.folder("plain")                            # not a repo, though the ledger says git
        self.fx.project("p", [clean, dirty, ahead, branch, local], git=True)
        self.fx.projects.append({"id": "q", "name": "Q", "kind": "tooling", "status": "active",
                                 "folders": [{"path": plain, "exists": True, "git": True}]})
        self.fx.write_ledger()
        s = self.fx.run("state", now=None)
        g = s["live"]["projects"]["p"]["git"]
        self.assertEqual((g[clean]["changed"], g[clean]["untracked"], g[clean]["unpushed"]), (0, 0, 0))
        self.assertEqual(g[clean]["branch"], "main")
        self.assertEqual((g[dirty]["changed"], g[dirty]["untracked"]), (1, 1))
        self.assertEqual((g[ahead]["ahead"], g[ahead]["unpushed"]), (1, 1))
        self.assertEqual((g[branch]["branch"], g[branch]["upstream"], g[branch]["unpushed"]), ("feature", None, 1))
        self.assertEqual((g[local]["has_remote"], g[local]["unpushed"]), (False, None))
        self.assertIn("error", s["live"]["projects"]["q"]["git"][plain])
        w = s["live"]["projects"]["p"]["weeks"]
        self.assertEqual(w[-1], 7)   # 5 first commits + "two" + "feature", all this week

    def test_dormant_checked_less_often(self):
        r = self.repo("sleepy")
        self.fx.project("sleepy", [r], status="dormant", git=True)
        t = time.time()
        s1 = self.fx.run("state", now=t)
        with open(os.path.join(r, "x.txt"), "w") as f:
            f.write("x\n")
        s2 = self.fx.run("state", now=t + 60)
        self.assertEqual(s2["live"]["projects"]["sleepy"]["git"][r]["untracked"], 0)   # cached
        s3 = self.fx.run("state", now=t + 700)
        self.assertEqual(s3["live"]["projects"]["sleepy"]["git"][r]["untracked"], 1)
        self.assertEqual(s1["live"]["projects"]["sleepy"]["git"][r]["untracked"], 0)


class TestBigTranscript(Base):
    def test_100mb_cached_and_incremental(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        p = self.fx.claude_conv("big", a, titles=["Before"])
        line = json.dumps({"type": "user", "cwd": a, "sessionId": "big",
                           "message": {"content": "x" * 100_000}}) + "\n"
        with open(p, "a") as f:
            for _ in range(1000):                                   # ~100 MB
                f.write(line)
        self.assertGreater(os.path.getsize(p), 100_000_000)
        t0 = time.time()
        s = self.fx.run("state", now=None)
        cold = time.time() - t0
        self.assertEqual(self.convs(s, "alpha")[0]["title"], "Before")
        t0 = time.time()
        self.fx.run("state", now=None)
        warm = time.time() - t0
        self.assertLess(warm, 0.3, f"cached refresh took {warm:.2f}s (cold {cold:.2f}s)")
        with open(p, "a") as f:
            f.write(json.dumps({"type": "ai-title", "aiTitle": "After", "sessionId": "big"}) + "\n")
            f.write('{"type":"user","cwd":"' + a + '","message":"half a line')   # still being written
        t0 = time.time()
        s = self.fx.run("state", now=None)
        inc = time.time() - t0
        self.assertEqual(self.convs(s, "alpha")[0]["title"], "After")
        self.assertLess(inc, 0.3, f"incremental read took {inc:.2f}s")
        with open(os.path.join(self.fx.cache, "cache.json")) as f:
            e = json.load(f)["conversations"][p]
        self.assertLess(e["offset"], os.path.getsize(p))            # stopped before the partial line

    def test_rewritten_file_is_read_again(self):
        a = self.fx.folder("alpha")
        self.fx.project("alpha", [a])
        p = self.fx.claude_conv("r", a, titles=["One"])
        self.fx.run("state")
        os.remove(p)
        self.fx.claude_conv("r", a, titles=["Two"])                # new inode
        self.assertEqual(self.convs(self.fx.run("state"), "alpha")[0]["title"], "Two")


class TestArgv(Base):
    def test_resume_and_fresh(self):
        r = self.fx.run("argv", "resume", "claude", "abc-123")
        self.assertEqual(r["argv"][-2:], ["--resume", "abc-123"])
        self.assertTrue(r["argv"][0].endswith("/claude"))
        r = self.fx.run("argv", "resume", "codex", "abc-123")
        self.assertEqual(r["argv"][-3:], ["resume", "--no-daemon", "abc-123"])
        r = self.fx.run("argv", "fresh", "codex")
        self.assertEqual(r["argv"][-1], "--no-daemon")

    def test_rejects_bad_input(self):
        for args in (["argv", "resume", "claude", "x; rm -rf ~"], ["argv", "resume", "claude", "--help"],
                     ["argv", "resume", "nope", "abc"],
                     ["argv", "fresh", "$(id)"]):
            r = subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, env=self.fx.env())
            self.assertNotEqual(r.returncode, 0, args)
            self.assertIn("error", json.loads(r.stdout))


if __name__ == "__main__":
    unittest.main()
