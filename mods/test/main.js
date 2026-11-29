// Test: a manual test sheet an agent wrote (see `herdr-test --spec`), beside
// the agent. Pierre marks each step Pass / Fail / Skip, adds notes and
// files (screenshots, logs, exports: any file), runs the sheet's commands, then sends the results: a message to
// the agent, and <sheet>.results.md next to the sheet. Then the view closes.
//
// Props: { file, terminal, cwd, preset? }
//   file      the sheet (Markdown); the view follows it as it changes
//   terminal  the agent's address (t11)
//   cwd       the folder commands run in (where the agent ran herdr-test)
//   preset    optional { steps: { [title]: { status } }, notes: { [title]: text }, overall }:
//             results to start with (testing), used when nothing is kept
// Key commands: test.send (Send results), test.later (Can't test now).
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, TextView } from "gpui-base";
import { props, theme, readTextFile, writeTextFile, watchFolder, hc, exec, agents, panes, checking, run, pickFiles, appHome, nextCommand } from "herdr";

const dirOf = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
const baseOf = (p) => p.slice(p.lastIndexOf("/") + 1);
const stem = (p) => p.replace(/\.md$/i, "");
const pause = (ms) => exec("sleep", [String(ms / 1000)]);
const oneLine = (s, n) => { const x = s.replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1) + "…" : x; };
const tint = (c, a) => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? c.slice(0, 7) + a : c);
const SHELL_LANGS = new Set(["sh", "bash", "zsh", "shell", "console"]);
const RESULT_WORD = { pass: "PASS", fail: "FAIL", skip: "SKIPPED" };
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;   // these get a thumbnail
// A step's label: its own number when the sheet gives one ("12. Login" stays
// "12. Login", so "see step 12" in the sheet still works), else its position.
const stepLabel = (title, i) => (/^\d+[.)]\s/.test(title) ? title : `${i + 1}. ${title}`);
const bareTitle = (title) => title.replace(/^test:\s*/i, "");     // "Test: export" -> "export"

// Runs a command block in a new terminal pane, then leaves a shell there.
const RUN_WRAPPER = `cd -- "$1" || exit 1
printf '\\033[2m── running in %s ──\\033[0m\\n' "$1"
bash -c "$2"
s=$?
printf '\\n\\033[2m── finished (exit %s). This is a shell now; close the pane when done. ──\\033[0m\\n' "$s"
exec "\${SHELL:-/bin/sh}" -i`;

// Copies $1 to the clipboard with whatever the system has.
const COPY = `if command -v wl-copy >/dev/null 2>&1; then printf %s "$1" | wl-copy
elif command -v pbcopy >/dev/null 2>&1; then printf %s "$1" | pbcopy
elif command -v xclip >/dev/null 2>&1; then printf %s "$1" | xclip -selection clipboard >/dev/null 2>&1
elif command -v xsel >/dev/null 2>&1; then printf %s "$1" | xsel -ib
else echo "no clipboard tool (wl-copy, pbcopy, xclip or xsel)" >&2; exit 3; fi`;

// The newest image in the screenshots folder (GNOME: Pictures/Screenshots; macOS: Desktop).
const LATEST_SHOT = `for d in "$(xdg-user-dir PICTURES 2>/dev/null || echo "$HOME/Pictures")/Screenshots" "$HOME/Pictures/Screenshots" "$HOME/Desktop"; do
  [ -d "$d" ] || continue
  f=$(ls -t "$d"/*.png "$d"/*.jpg "$d"/*.jpeg 2>/dev/null | head -n 1)
  [ -n "$f" ] && { printf '%s' "$f"; exit 0; }
done
exit 1`;

// The sheet: title, intro segments, screenshot command, steps.
// A segment is { kind: "md", text } or { kind: "code", lang, code }.
function parseSheet(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  let title = null;
  let shot = null;
  const intro = [];
  const steps = [];
  let cur = intro;              // the lines being collected
  let fence = null;
  let started = false;
  for (const line of lines) {
    if (fence) { cur.push(line); if (line.trim().startsWith(fence)) fence = null; continue; }
    const f = line.match(/^\s*(```+|~~~+)/);
    if (f) { fence = f[1]; cur.push(line); continue; }
    if (!started && line.trim()) {
      started = true;
      const m = line.match(/^# (.+)$/);
      if (m) { title = m[1].trim(); continue; }
    }
    const h = line.match(/^## (.+)$/);
    if (h) { const s = { title: h[1].trim(), lines: [] }; steps.push(s); cur = s.lines; continue; }
    if (cur === intro) {
      const sc = line.match(/^Screenshot:\s*(.+)$/);
      if (sc) { shot = sc[1].trim(); continue; }
    }
    cur.push(line);
  }
  const segments = (ls) => {
    const out = [];
    const opens = [];
    let md = [];
    let code = null;
    const flush = () => { const t = md.join("\n").trim(); if (t) out.push({ kind: "md", text: t }); md = []; };
    for (const line of ls) {
      if (code) {
        if (line.trim().startsWith(code.fence)) { out.push({ kind: "code", lang: code.lang, code: code.lines.join("\n") }); code = null; }
        else code.lines.push(line);
        continue;
      }
      const f = line.match(/^\s*(```+|~~~+)\s*([\w+-]*)/);
      if (f) { flush(); code = { fence: f[1], lang: (f[2] || "").toLowerCase(), lines: [] }; continue; }
      const o = line.match(/^Open:\s*(.+)$/);
      if (o) { opens.push(o[1].trim()); continue; }
      md.push(line.replace(/^(Expected|Do|Setup):/, "**$1:**"));
    }
    if (code) out.push({ kind: "code", lang: code.lang, code: code.lines.join("\n") });
    flush();
    return { segments: out, opens };
  };
  return {
    title,
    shot,
    intro: segments(intro).segments,
    steps: steps.map((s) => ({ title: s.title, ...segments(s.lines) })),
  };
}

// The results file's verdicts: { [step title]: "PASS" | "FAIL" | ... }.
function parseResults(text) {
  const out = {};
  let step = null;
  for (const line of (text ?? "").split("\n")) {
    const h = line.match(/^## (.+)$/);
    if (h) { step = h[1].trim(); continue; }
    const r = line.match(/^Result:\s*([A-Z ]+)/);
    if (r && step) out[step] = r[1].trim();
  }
  return out;
}

export default class Test extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.file = p.file ?? null;
    this.terminal = p.terminal ?? null;
    this.cwd = p.cwd ?? (this.file ? dirOf(this.file) : null);
    this.text = null;
    this.sheet = null;
    this.missing = false;
    this.last = {};               // verdicts from the previous results file
    this.steps = {};              // [title]: { status, shots: [{ path, preview|null }] } (any file)
    this.notes = {};              // [title]: TextareaState
    this.busy = null;             // "send" | "later" | "shot:<title>"
    this.result = null;           // { ok, text }
    this.later = false;           // the "Can't test now" row is open
    this.shotN = 0;

    try {
      const kept = JSON.parse(localStorage.getItem("state") ?? "null");
      if (kept && typeof kept === "object") {
        this.steps = kept.steps ?? {};
        this.keptNotes = kept.notes ?? {};
        this.keptOverall = kept.overall ?? "";
      }
    } catch (_e) { /* nothing kept */ }
    if (!this.keptNotes && p.preset) {
      for (const [k, v] of Object.entries(p.preset.steps ?? {})) this.steps[k] = { status: v.status ?? null, shots: [] };
      this.keptNotes = p.preset.notes ?? {};
      this.keptOverall = p.preset.overall ?? "";
    }

    this.overall = TextareaState.new({ placeholder: "Overall notes (optional)…", value: this.keptOverall ?? "" });
    this.overall.set_auto_grow(1, 5);
    this.overall.on("change", (_e, cx) => { this.save(); cx.notify(); });
    this.reason = TextareaState.new({ placeholder: "Why not now? (optional)…" });
    this.reason.set_auto_grow(1, 3);
    this.reason.on("change", (_e, cx) => cx.notify());

    if (!this.file) return;
    cx.spawn(async (cx) => { await this.reload(); cx.notify(); });
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "send") { if (this.later) this.notNow(cx); else this.send(cx); }
        else if (c === "later") { this.later = true; cx.notify(); }
      }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        let changed;
        try {
          this.watch = watchFolder(dirOf(this.file));
          if (await this.reload()) cx.notify();
          changed = await this.watch;
        } catch (_e) {
          cx.timer.every(4000, (cx) => { this.reload().then((c) => c && cx.notify()); });
          return;
        }
        if (changed.length === 0) return;
        if (changed.some((c) => c === this.file || c === dirOf(this.file) || c === this.resultsFile())) {
          if (await this.reload()) cx.notify();
        }
      }
    });
  }

  async close() { this.watch?.cancel(); }

  resultsFile() { return `${stem(this.file)}.results.md`; }
  shotsDir() { return `${stem(this.file)}.files`; }

  // Reads the sheet (and the last results); true when what's shown changed.
  async reload() {
    let text = null;
    try { text = await readTextFile(this.file); } catch (_e) { text = null; }
    let results = null;
    try { results = await readTextFile(this.resultsFile()); } catch (_e) { results = null; }
    const last = parseResults(results);
    const lastChanged = JSON.stringify(last) !== JSON.stringify(this.last);
    this.last = last;
    if (text === null) { const was = this.missing; this.missing = true; return !was || lastChanged; }
    this.missing = false;
    if (text === this.text) return lastChanged;
    const first = this.text === null;
    this.text = text;
    this.sheet = parseSheet(text);
    for (const s of this.sheet.steps) {
      if (!this.notes[s.title]) {
        const st = TextareaState.new({ placeholder: "Observations (optional)…", value: this.keptNotes?.[s.title] ?? "" });
        st.set_auto_grow(1, 6);
        st.on("change", (_e, cx) => { this.save(); cx.notify(); });
        this.notes[s.title] = st;
      }
      if (!this.steps[s.title]) this.steps[s.title] = { status: null, shots: [] };
    }
    if (!first) this.result = { ok: true, text: "The sheet was updated." };
    return true;
  }

  save() {
    const notes = {};
    for (const [k, st] of Object.entries(this.notes)) { const v = st.value(); if (v.trim()) notes[k] = v; }
    localStorage.setItem("state", JSON.stringify({ steps: this.steps, notes, overall: this.overall.value() }));
  }

  agent() { return agents().find((a) => a.address === this.terminal) ?? null; }

  // This view's pane: the one Test pane in the agent's tab. Null if unsure.
  ownPane() {
    const all = panes();
    const tab = this.agent()?.tab ?? all.find((p) => p.terminal === this.terminal)?.tab;
    if (!tab) return null;
    const mine = all.filter((p) => p.mod === "test" && p.tab === tab);
    return mine.length === 1 ? mine[0].pane : null;
  }

  setStatus(title, status, cx) {
    const s = this.steps[title] ?? (this.steps[title] = { status: null, shots: [] });
    s.status = s.status === status ? null : status;
    if (s.status === "fail" || s.status === "skip") this.notes[title]?.focus();
    this.save();
    cx.notify();
  }

  // ---- Commands, links, clipboard -------------------------------------------------

  runCode(code, cx) {
    const pane = this.ownPane();
    const r = run("pane.split", { direction: "down", ...(pane ? { pane } : {}), argv: ["bash", "-c", RUN_WRAPPER, "herdr-test-run", this.cwd, code] });
    this.result = { ok: true, text: "Running in a new pane below." };
    cx.notify();
    return r;
  }

  copy(text, cx) {
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", COPY, "sh", text]).catch((e) => ({ code: 1, stderr: String(e) }));
      this.result = r.code === 0 ? { ok: true, text: "Copied." } : { ok: false, text: `Couldn't copy: ${oneLine(r.stderr ?? "", 120)}` };
      cx.notify();
    });
  }

  open(target, cx) {
    if (/^https?:\/\//i.test(target)) { cx.open_url(target); return; }
    const path = target.startsWith("/") ? target : target.startsWith("~/") ? target : `${this.cwd}/${target}`;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", 'p=$1; case $p in "~/"*) p=$HOME/${p#\\~/};; esac; if command -v xdg-open >/dev/null 2>&1; then xdg-open "$p" >/dev/null 2>&1 & else open "$p"; fi', "sh", path])
        .catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) { this.result = { ok: false, text: `Couldn't open ${target}` }; cx.notify(); }
    });
  }

  // ---- Attachments --------------------------------------------------------------

  // Copies a file into <sheet>.files/ (named step<N>-<its name>), and for an
  // image a preview under the app's folder (images can only be shown from
  // there). Returns the copy's path or throws.
  async keepShot(title, src, fromCommand) {
    const i = this.sheet.steps.findIndex((s) => s.title === title) + 1;
    const n = Date.now().toString(36) + (this.shotN++);
    const name = fromCommand ? `step${i}-screenshot-${n}.png`
      : `step${i}-${baseOf(src).replace(/[^\w.+-]+/g, "_").replace(/^\.+/, "") || "file"}`;
    const isImage = fromCommand || IMAGE_FILE.test(name);
    const preview = isImage ? `cache/test-shots/${n}-${name}` : null;
    // Never overwrite an earlier attachment with the same name.
    const script = fromCommand
      ? 'mkdir -p "$(dirname "$2")" "$(dirname "$3")" && cd -- "$4" && sh -c "$1" > "$2.part" && [ -s "$2.part" ] && mv "$2.part" "$2" && cp "$2" "$3" || { rm -f "$2.part"; exit 1; }'
      : '[ -f "$1" ] || { echo "not a file (folders can\'t be attached): $1" >&2; exit 1; }; d=$2; [ -e "$d" ] && d="${d%/*}/$5"; mkdir -p "$(dirname "$d")" && cp "$1" "$d" && { [ -z "$3" ] || { mkdir -p "$(dirname "$3")" && cp "$d" "$3"; }; } && printf %s "$d"';
    const dest = `${this.shotsDir()}/${name}`;
    const r = await exec("sh", ["-c", script, "sh", src, dest, preview ? `${appHome()}/${preview}` : "", this.cwd, name.replace(/^(step\d+)-/, `$1-${n}-`)], { timeout: 60000 });
    if (r.code !== 0) throw new Error(oneLine(r.stderr || `exit code ${r.code}`, 160));
    const path = fromCommand ? dest : (r.stdout || dest);
    const s = this.steps[title] ?? (this.steps[title] = { status: null, shots: [] });
    s.shots.push({ path, preview, name: fromCommand ? "screenshot.png" : baseOf(src) });
    this.save();
    return path;
  }

  addShots(title, how, cx, paths) {
    if (this.busy) return;
    this.busy = `shot:${title}`;
    this.result = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (how === "command") {
          await this.keepShot(title, this.sheet.shot, true);
          this.result = { ok: true, text: "Screenshot attached." };
        } else if (how === "latest") {
          const r = await exec("sh", ["-c", LATEST_SHOT]);
          if (r.code !== 0 || !r.stdout) throw new Error("no screenshot found in Pictures/Screenshots or on the Desktop");
          await this.keepShot(title, r.stdout, false);
          this.result = { ok: true, text: `Attached ${baseOf(r.stdout)}.` };
        } else {
          const files = paths ?? await pickFiles({ prompt: "Attach files", multiple: true }) ?? [];
          for (const f of files) await this.keepShot(title, f, false);
          if (files.length) this.result = { ok: true, text: files.length === 1 ? `Attached ${baseOf(files[0])}.` : `Attached ${files.length} files.` };
        }
      } catch (e) {
        this.result = { ok: false, text: `Couldn't attach: ${e.message ?? e}` };
      }
      this.busy = null;
      cx.notify();
    });
  }

  removeShot(title, i, cx) {
    const s = this.steps[title];
    if (!s) return;
    const [shot] = s.shots.splice(i, 1);
    this.save();
    cx.notify();
    if (shot) exec("rm", ["-f", shot.path, ...(shot.preview ? [`${appHome()}/${shot.preview}`] : [])]);
  }

  // ---- Sending ------------------------------------------------------------------

  counts() {
    const c = { pass: 0, fail: 0, skip: 0, none: 0 };
    for (const s of this.sheet?.steps ?? []) c[this.steps[s.title]?.status ?? "none"]++;
    return c;
  }

  canSend() {
    const c = this.counts();
    return Boolean(this.sheet) && (c.pass + c.fail + c.skip > 0 || Boolean(this.overall.value().trim()));
  }

  summary() {
    const c = this.counts();
    const parts = [];
    if (c.pass) parts.push(`${c.pass} passed`);
    if (c.fail) parts.push(`${c.fail} failed`);
    if (c.skip) parts.push(`${c.skip} skipped`);
    if (c.none) parts.push(`${c.none} not tested`);
    return parts.join(", ");
  }

  resultsMarkdown(when) {
    const lines = [`# Results: ${bareTitle(this.sheet.title ?? baseOf(this.file))}`, "", `${when} · ${this.summary()}`, ""];
    for (const s of this.sheet.steps) {
      const st = this.steps[s.title] ?? {};
      lines.push(`## ${s.title}`, `Result: ${RESULT_WORD[st.status] ?? "NOT TESTED"}`);
      const note = this.notes[s.title]?.value().trim();
      if (note) lines.push(`${st.status === "skip" ? "Reason" : "Notes"}: ${note.replace(/\n/g, "\n  ")}`);
      if (st.shots?.length) lines.push(`Files: ${st.shots.map((x) => x.path).join(", ")}`);
      lines.push("");
    }
    const overall = this.overall.value().trim();
    if (overall) lines.push("## Overall", overall, "");
    return lines.join("\n");
  }

  message() {
    const c = this.counts();
    const lines = [`Test results for ${this.file}: ${this.summary()}.`, ""];
    this.sheet.steps.forEach((s, i) => {
      const st = this.steps[s.title] ?? {};
      const note = this.notes[s.title]?.value().trim();
      const word = RESULT_WORD[st.status] ?? "NOT TESTED";
      lines.push(`${stepLabel(s.title, i)}: ${word}${note ? `. ${st.status === "skip" ? "Reason" : "Notes"}: ${note.replace(/\s*\n\s*/g, " / ")}` : ""}`);
      if (st.shots?.length) lines.push(`   Files: ${st.shots.map((x) => x.path).join(", ")}`);
    });
    const overall = this.overall.value().trim();
    if (overall) lines.push("", `Overall: ${overall}`);
    lines.push("", `Full results: ${this.resultsFile()}`);
    if (c.fail) lines.push("Please look into the failures. When fixed, update the sheet if needed and run herdr-test again for a retest.");
    return lines.join("\n");
  }

  async closeSoon() {
    await pause(900);
    const pane = this.ownPane();
    if (pane) run("pane.close", { pane });
  }

  send(cx) {
    if (this.busy || !this.terminal || !this.canSend()) return;
    this.busy = "send";
    this.result = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let done = false;
      try {
        const now = new Date();
        const when = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
        let old = null;
        try { old = await readTextFile(this.resultsFile()); } catch (_e) { old = null; }
        await writeTextFile(this.resultsFile(), this.resultsMarkdown(when), old);
        const r = await hc(["send", this.terminal, this.message()]);
        if (r.code === 0) {
          this.result = { ok: true, text: "Results sent to the agent." };
          localStorage.removeItem("state");
          done = true;
        } else {
          this.result = { ok: false, text: `Results saved, but couldn't send them: ${oneLine(r.stderr, 140)}` };
        }
      } catch (e) {
        this.result = { ok: false, text: `Couldn't send: ${e.message ?? e}` };
      }
      this.busy = null;
      cx.notify();
      if (done) await this.closeSoon();
    });
  }

  notNow(cx) {
    if (this.busy || !this.terminal) return;
    this.busy = "later";
    cx.notify();
    const reason = this.reason.value().trim();
    cx.spawn(async (cx) => {
      let done = false;
      try {
        const r = await hc(["send", this.terminal,
          `I can't do the manual test in ${this.file} now${reason ? `: ${reason}` : "."}\nCarry on without the results; don't open the sheet again until I ask.`]);
        if (r.code === 0) { this.result = { ok: true, text: "Told the agent." }; done = true; }
        else this.result = { ok: false, text: `Couldn't send: ${oneLine(r.stderr, 140)}` };
      } catch (e) {
        this.result = { ok: false, text: `Couldn't send: ${e.message ?? e}` };
      }
      this.busy = null;
      cx.notify();
      if (done) await this.closeSoon();
    });
  }

  // ---- Drawing ------------------------------------------------------------------

  render() {
    const t = theme();
    const a = this.agent();
    const button = (id, label, kind, enabled, action) => h_flex().id(id).h(28).px(12).items_center().rounded(7)
      .border_1().text_size(12).font_medium().flex_none()
      .border_color(kind === "primary" ? t.solid : t.input)
      .bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : t.foreground)
      .when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx)))
      .child(label);
    const small = (id, label, action) => div().id(id).px(8).h(22).flex().items_center().rounded(5).flex_none()
      .text_size(11.5).text_color(t.muted).bg(t.raised).border_1().border_color(t.border)
      .cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => action(cx)).child(label);
    const area = (state) => Textarea.new(state).px(10).py(6).rounded(7).border_1().border_color(t.input)
      .bg(t.background).text_size(12.5).text_color(t.foreground);
    const md = (id, text) => div().text_size(13).text_color(t.foreground)
      .child(TextView.markdown(id, text).raw_html(false).selectable(true));
    const codeBox = (id, seg) => v_flex().rounded(7).border_1().border_color(t.border).bg(t.surface)
      .child(h_flex().px(8).pt(6).gap(6).items_center()
        .child(div().flex_1().text_size(10.5).text_color(t.dim).child(seg.lang || "text"))
        .child(small(`${id}-copy`, "Copy", (cx) => this.copy(seg.code, cx)))
        .when(SHELL_LANGS.has(seg.lang), (el) => el.child(small(`${id}-run`, "▶ Run", (cx) => this.runCode(seg.code, cx)))))
      .child(div().px(10).pt(4).pb(8).text_size(12).font_family("monospace").text_color(t.foreground).child(seg.code));
    const segs = (prefix, list) => list.map((seg, j) => seg.kind === "code" ? codeBox(`${prefix}-c${j}`, seg) : md(`${prefix}-m${j}`, seg.text));

    const c = this.sheet ? this.counts() : null;
    const total = this.sheet?.steps.length ?? 0;
    const header = h_flex().h(40).px(14).gap(10).items_center().flex_none().bg(t.chrome)
      .border_b_1().border_color(t.border)
      .child(div().text_size(13).font_semibold().child("Test"))
      .when(Boolean(a), (el) => el.child(div().text_size(12).text_color(t.muted).truncate()
        .child(`${a.space_name}${a.tab_name && a.tab_name !== "1" ? " · " + a.tab_name : ""}`)))
      .child(div().flex_1())
      .when(Boolean(c), (el) => el.child(div().text_size(11.5).text_color(t.muted)
        .child(`${total - c.none}/${total} done${c.fail ? ` · ${c.fail} failed` : ""}`)))
      .when(Boolean(this.file), (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate().child(baseOf(this.file))));

    let body;
    if (!this.file) {
      body = div().p(20).text_color(t.muted).child("No test sheet was given to this view.");
    } else if (!this.sheet) {
      body = div().p(20).text_color(t.muted).child(this.missing ? `The test sheet isn't there: ${this.file}` : "Loading the test…");
    } else {
      const sh = this.sheet;
      const stepViews = sh.steps.map((s, i) => {
        const st = this.steps[s.title] ?? { status: null, shots: [] };
        const lastTime = this.last[s.title];
        const pill = (status, label, color) => {
          const on = st.status === status;
          return div().id(`st-${i}-${status}`).px(10).h(24).flex().items_center().rounded(6).flex_none()
            .text_size(11.5).font_medium().border_1()
            .border_color(on ? color : t.input).bg(on ? color : t.background)
            .text_color(on ? t.background : t.muted)
            .cursor_pointer().hover((x) => x.border_color(color))
            .on_click((_e, cx) => this.setStatus(s.title, status, cx)).child(label);
        };
        const edge = st.status === "pass" ? t.done : st.status === "fail" ? t.blocked : st.status === "skip" ? t.dim : t.border;
        return v_flex().id(`step-${i}`).gap(8).p(12).rounded(9).border_1().border_color(t.border).bg(t.background)
          .border_l_4().border_color(edge)
          .on_drop((e, cx) => this.addShots(s.title, "files", cx, e.paths ?? []))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).text_size(13.5).font_semibold().child(stepLabel(s.title, i)))
            .when(lastTime === "PASS" && !st.status, (el) => el.child(div().text_size(11).text_color(t.done).child("passed last time")))
            .when(Boolean(lastTime) && lastTime !== "PASS" && !st.status, (el) => el.child(div().text_size(11).text_color(t.blocked).child(`${lastTime.toLowerCase()} last time`)))
            .child(pill("pass", "Pass", t.done))
            .child(pill("fail", "Fail", t.blocked))
            .child(pill("skip", "Skip", t.muted)))
          .children(segs(`s${i}`, s.segments))
          .when(s.opens.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().children(s.opens.map((o, k) =>
            small(`open-${i}-${k}`, `Open ${oneLine(o, 60)}`, (cx) => this.open(o, cx))))))
          .child(area(this.notes[s.title]).when(st.status === "skip", (el) => el.border_color(t.muted)))
          .when(st.status === "skip" && !this.notes[s.title]?.value().trim(),
            (el) => el.child(div().text_size(11).text_color(t.dim).child("Say why it was skipped in the box above.")))
          .when(st.shots.length > 0, (el) => el.child(h_flex().gap(8).flex_wrap().children(st.shots.map((shot, k) =>
            v_flex().id(`shot-${i}-${k}`).gap(2).items_center()
              .child(shot.preview
                ? div().id(`shot-img-${i}-${k}`).w(120).h(80).rounded(5).overflow_hidden().border_1().border_color(t.border)
                  .cursor_pointer().on_click((_e, cx) => this.open(shot.path, cx))
                  .child(image(shot.preview).size_full())
                : v_flex().id(`shot-img-${i}-${k}`).w(120).h(80).p(8).gap(4).justify_center().items_center().rounded(5)
                  .border_1().border_color(t.border).bg(t.surface).cursor_pointer().hover((x) => x.bg(t.hover))
                  .on_click((_e, cx) => this.open(shot.path, cx))
                  .child(div().text_size(20).text_color(t.muted).child("📄"))
                  .child(div().w_full().text_size(11).text_color(t.foreground).truncate().text_center()
                    .child(shot.name ?? baseOf(shot.path))))
              .child(div().id(`shot-rm-${i}-${k}`).text_size(11).text_color(t.dim).cursor_pointer()
                .hover((x) => x.text_color(t.foreground)).on_click((_e, cx) => this.removeShot(s.title, k, cx)).child("remove"))))))
          .child(h_flex().gap(6).items_center()
            .when(Boolean(sh.shot), (el) => el.child(small(`shotcmd-${i}`, "📷 Screenshot", (cx) => this.addShots(s.title, "command", cx))))
            .child(small(`latest-${i}`, "Latest screenshot", (cx) => this.addShots(s.title, "latest", cx)))
            .child(small(`attach-${i}`, "Attach…", (cx) => this.addShots(s.title, "files", cx)))
            .when(this.busy === `shot:${s.title}`, (el) => el.child(div().text_size(11).text_color(t.dim).child("Attaching…")))
            .child(div().flex_1())
            .child(div().text_size(10.5).text_color(t.dim).child("or drop files here")));
      });
      body = v_flex().px(16).py(14).gap(12)
        .child(div().text_size(16).font_semibold().child(sh.title ?? baseOf(this.file)))
        .children(segs("intro", sh.intro))
        .children(stepViews);
    }
    const scroll = v_flex().id("test-scroll").flex_1().min_h(0).overflow_y_scrollbar().bg(t.canvas ?? t.background).child(body);

    const n = c ? total - c.none : 0;
    const footer = v_flex().flex_none().px(14).py(10).gap(8).border_t_1().border_color(t.border).bg(t.chrome)
      .when(!this.later, (el) => el.child(area(this.overall)))
      .when(this.later, (el) => el.child(area(this.reason)))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(12).truncate()
          .text_color(this.result ? (this.result.ok ? t.done : t.blocked) : t.dim)
          .child(this.busy === "send" ? "Sending…" : this.busy === "later" ? "Sending…" : this.result?.text ?? ""))
        .when(!this.later, (el) => el
          .child(button("test-later", "Can't test now…", "plain", !this.busy, (cx) => { this.later = true; this.reason.focus(); cx.notify(); }))
          .child(button("test-send", total ? `Send results (${n}/${total})` : "Send results", "primary",
            !this.busy && Boolean(this.terminal) && this.canSend(), (cx) => this.send(cx))))
        .when(this.later, (el) => el
          .child(button("test-later-cancel", "Back", "plain", !this.busy, (cx) => { this.later = false; cx.notify(); }))
          .child(button("test-later-send", "Tell the agent", "primary", !this.busy && Boolean(this.terminal), (cx) => this.notNow(cx)))));

    return v_flex().id("test-root").size_full().bg(t.background).text_color(t.foreground)
      .child(header).child(scroll).child(footer);
  }
}
