// Ask: a questions sheet an agent wrote (see `herdr-ask --spec`), beside the
// agent. Each question has an answer type (text, choice, multi, file, image,
// link); every question also takes notes and attached files. Pierre answers,
// then sends: a message to the agent, and <sheet>.answers.md next to the sheet
// (attached files in <sheet>.files/). Then the view closes.
//
// Props: { file, terminal, cwd, preset? }
//   file      the sheet (Markdown); the view follows it as it changes
//   terminal  the agent's address (t11)
//   cwd       the agent's folder (relative paths in the sheet start there)
//   preset    optional { [title]: { choice?, multi?, text?, link?, note? } } (testing)
// Key commands: ask.send (Send answers), ask.later (Answer later).
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, InputState, Input, TextView } from "gpui-base";
import { props, theme, readTextFile, writeTextFile, watchFolder, hc, exec, agents, panes, checking, run, pickFiles, appHome, nextCommand } from "herdr";

const dirOf = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
const baseOf = (p) => p.slice(p.lastIndexOf("/") + 1);
const stem = (p) => p.replace(/\.md$/i, "");
const pause = (ms) => exec("sleep", [String(ms / 1000)]);
const oneLine = (s, n) => { const x = s.replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1) + "…" : x; };
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const TYPES = new Set(["text", "choice", "multi", "file", "image", "link"]);
const label = (title, i) => (/^\d+[.)]\s/.test(title) ? title : `${i + 1}. ${title}`);
const bareTitle = (title) => title.replace(/^ask:\s*/i, "");
const RECOMMENDED = /\s*\((recommended|default)\)\s*$/i;

// The newest image in the screenshots folder (GNOME: Pictures/Screenshots; macOS: Desktop).
const LATEST_SHOT = `for d in "$(xdg-user-dir PICTURES 2>/dev/null || echo "$HOME/Pictures")/Screenshots" "$HOME/Pictures/Screenshots" "$HOME/Desktop"; do
  [ -d "$d" ] || continue
  f=$(ls -t "$d"/*.png "$d"/*.jpg "$d"/*.jpeg 2>/dev/null | head -n 1)
  [ -n "$f" ] && { printf '%s' "$f"; exit 0; }
done
exit 1`;

// The sheet: { title, intro, questions: [{ title, type, text, options, recommended, def }] }.
function parseSheet(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  let title = null;
  const intro = [];
  const qs = [];
  let cur = null;
  let fence = null;
  let started = false;
  let inOptions = false;
  for (const line of lines) {
    const target = cur ? cur.lines : intro;
    if (fence) { target.push(line); if (line.trim().startsWith(fence)) fence = null; continue; }
    const f = line.match(/^\s*(```+|~~~+)/);
    if (f) { fence = f[1]; target.push(line); inOptions = false; continue; }
    if (!started && line.trim()) {
      started = true;
      const m = line.match(/^# (.+)$/);
      if (m) { title = m[1].trim(); continue; }
    }
    const h = line.match(/^## (.+)$/);
    if (h) { cur = { title: h[1].trim(), type: "text", lines: [], options: [], recommended: [], def: "" }; qs.push(cur); inOptions = false; continue; }
    if (cur) {
      const ty = line.match(/^Type:\s*(\w+)/i);
      if (ty) { cur.type = ty[1].toLowerCase(); continue; }
      const df = line.match(/^Default:\s*(.*)$/i);
      if (df) { cur.def = df[1].trim(); continue; }
      if (/^Options:\s*$/i.test(line)) { inOptions = true; continue; }
      if (inOptions) {
        const o = line.match(/^\s*[-*]\s+(.+)$/);
        if (o) {
          const raw = o[1].trim();
          const opt = raw.replace(RECOMMENDED, "");
          cur.options.push(opt);
          if (RECOMMENDED.test(raw)) cur.recommended.push(opt);
          continue;
        }
        if (!line.trim()) continue;
        inOptions = false;
      }
    }
    target.push(line);
  }
  return {
    title,
    intro: intro.join("\n").trim(),
    questions: qs.map((q) => ({ ...q, type: TYPES.has(q.type) ? q.type : "text", text: q.lines.join("\n").trim() })),
  };
}

export default class Ask extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.file = p.file ?? null;
    this.terminal = p.terminal ?? null;
    this.cwd = p.cwd ?? (this.file ? dirOf(this.file) : null);
    this.text = null;
    this.sheet = null;
    this.missing = false;
    this.answers = {};            // [title]: { choice, multi: [], files: [{ path, preview, name }] }
    this.inputs = {};             // [title]: { text: TextareaState?, link: InputState?, note: TextareaState }
    this.busy = null;             // "send" | "later" | "file:<title>"
    this.result = null;
    this.later = false;
    this.fileN = 0;

    try {
      const kept = JSON.parse(localStorage.getItem("state") ?? "null");
      if (kept && typeof kept === "object") { this.answers = kept.answers ?? {}; this.keptText = kept.text ?? {}; }
    } catch (_e) { /* nothing kept */ }
    if (!this.keptText && p.preset) {
      this.keptText = {};
      for (const [k, v] of Object.entries(p.preset)) {
        this.answers[k] = { choice: v.choice ?? null, multi: v.multi ?? [], files: [] };
        this.keptText[k] = { text: v.text, link: v.link, note: v.note };
      }
    }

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
        if (changed.some((c) => c === this.file || c === dirOf(this.file))) {
          if (await this.reload()) cx.notify();
        }
      }
    });
  }

  async close() { this.watch?.cancel(); }

  answersFile() { return `${stem(this.file)}.answers.md`; }
  filesDir() { return `${stem(this.file)}.files`; }

  async reload() {
    let text = null;
    try { text = await readTextFile(this.file); } catch (_e) { text = null; }
    if (text === null) { const was = this.missing; this.missing = true; return !was; }
    this.missing = false;
    if (text === this.text) return false;
    const first = this.text === null;
    this.text = text;
    this.sheet = parseSheet(text);
    for (const q of this.sheet.questions) {
      const kept = this.keptText?.[q.title] ?? {};
      if (!this.answers[q.title]) {
        this.answers[q.title] = {
          choice: q.type === "choice" ? (q.recommended[0] ?? null) : null,
          multi: q.type === "multi" ? [...q.recommended] : [],
          files: [],
        };
      }
      if (!this.inputs[q.title]) {
        const ins = {};
        const onChange = (_e, cx) => { this.save(); cx.notify(); };
        if (q.type === "text") {
          ins.text = TextareaState.new({ placeholder: "Your answer…", value: kept.text ?? q.def ?? "" });
          ins.text.set_auto_grow(2, 10);
          ins.text.on("change", onChange);
        }
        if (q.type === "link") {
          ins.link = InputState.new({ placeholder: "https://…", value: kept.link ?? q.def ?? "" });
          ins.link.on("change", onChange);
        }
        ins.note = TextareaState.new({ placeholder: q.type === "text" ? "Anything else (optional)…" : "Notes, or another answer (optional)…", value: kept.note ?? "" });
        ins.note.set_auto_grow(1, 5);
        ins.note.on("change", onChange);
        this.inputs[q.title] = ins;
      }
    }
    if (!first) this.result = { ok: true, text: "The questions were updated." };
    return true;
  }

  save() {
    const text = {};
    for (const [k, ins] of Object.entries(this.inputs)) {
      text[k] = { text: ins.text?.value(), link: ins.link?.value(), note: ins.note?.value() };
    }
    localStorage.setItem("state", JSON.stringify({ answers: this.answers, text }));
  }

  agent() { return agents().find((a) => a.address === this.terminal) ?? null; }

  ownPane() {
    const all = panes();
    const tab = this.agent()?.tab ?? all.find((p) => p.terminal === this.terminal)?.tab;
    if (!tab) return null;
    const mine = all.filter((p) => p.mod === "ask" && p.tab === tab);
    return mine.length === 1 ? mine[0].pane : null;
  }

  pick(q, opt, cx) {
    const a = this.answers[q.title];
    if (q.type === "choice") a.choice = a.choice === opt ? null : opt;
    else a.multi = a.multi.includes(opt) ? a.multi.filter((x) => x !== opt) : [...a.multi, opt];
    this.save();
    cx.notify();
  }

  open(target, cx) {
    if (/^https?:\/\//i.test(target)) { cx.open_url(target); return; }
    const path = target.startsWith("/") || target.startsWith("~/") ? target : `${this.cwd}/${target}`;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", 'p=$1; case $p in "~/"*) p=$HOME/${p#\\~/};; esac; if command -v xdg-open >/dev/null 2>&1; then xdg-open "$p" >/dev/null 2>&1 & else open "$p"; fi', "sh", path])
        .catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) { this.result = { ok: false, text: `Couldn't open ${target}` }; cx.notify(); }
    });
  }

  // ---- Attachments (as in the Test view) ----------------------------------------

  async keepFile(title, src) {
    const i = this.sheet.questions.findIndex((q) => q.title === title) + 1;
    const n = Date.now().toString(36) + (this.fileN++);
    const name = `q${i}-${baseOf(src).replace(/[^\w.+-]+/g, "_").replace(/^\.+/, "") || "file"}`;
    const preview = IMAGE_FILE.test(name) ? `cache/test-shots/${n}-${name}` : null;
    const script = '[ -f "$1" ] || { echo "not a file (folders can\'t be attached): $1" >&2; exit 1; }; d=$2; [ -e "$d" ] && d="${d%/*}/$4"; mkdir -p "$(dirname "$d")" && cp "$1" "$d" && { [ -z "$3" ] || { mkdir -p "$(dirname "$3")" && cp "$d" "$3"; }; } && printf %s "$d"';
    const dest = `${this.filesDir()}/${name}`;
    const r = await exec("sh", ["-c", script, "sh", src, dest, preview ? `${appHome()}/${preview}` : "", name.replace(/^(q\d+)-/, `$1-${n}-`)], { timeout: 60000 });
    if (r.code !== 0) throw new Error(oneLine(r.stderr || `exit code ${r.code}`, 160));
    this.answers[title].files.push({ path: r.stdout || dest, preview, name: baseOf(src) });
    this.save();
  }

  addFiles(title, how, cx, paths) {
    if (this.busy) return;
    this.busy = `file:${title}`;
    this.result = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (how === "latest") {
          const r = await exec("sh", ["-c", LATEST_SHOT]);
          if (r.code !== 0 || !r.stdout) throw new Error("no screenshot found in Pictures/Screenshots or on the Desktop");
          await this.keepFile(title, r.stdout);
          this.result = { ok: true, text: `Attached ${baseOf(r.stdout)}.` };
        } else {
          const files = paths ?? await pickFiles({ prompt: "Attach files", multiple: true }) ?? [];
          for (const f of files) await this.keepFile(title, f);
          if (files.length) this.result = { ok: true, text: files.length === 1 ? `Attached ${baseOf(files[0])}.` : `Attached ${files.length} files.` };
        }
      } catch (e) {
        this.result = { ok: false, text: `Couldn't attach: ${e.message ?? e}` };
      }
      this.busy = null;
      cx.notify();
    });
  }

  removeFile(title, k, cx) {
    const [f] = this.answers[title].files.splice(k, 1);
    this.save();
    cx.notify();
    if (f) exec("rm", ["-f", f.path, ...(f.preview ? [`${appHome()}/${f.preview}`] : [])]);
  }

  // ---- Answers -------------------------------------------------------------------

  // The answer to one question as text ("" when unanswered), its notes and files.
  answerOf(q) {
    const a = this.answers[q.title] ?? { multi: [], files: [] };
    const ins = this.inputs[q.title] ?? {};
    let answer = "";
    if (q.type === "text") answer = ins.text?.value().trim() ?? "";
    else if (q.type === "link") {
      answer = ins.link?.value().trim() ?? "";
      if (/^(https?:\/\/)?$/i.test(answer)) answer = "";   // just the prefilled scheme: no answer
    }
    else if (q.type === "choice") answer = a.choice ?? "";
    else if (q.type === "multi") answer = a.multi.join("; ");
    else if (a.files.length) answer = `${a.files.length} file${a.files.length > 1 ? "s" : ""} attached`;
    return { answer, note: ins.note?.value().trim() ?? "", files: a.files.map((f) => f.path) };
  }

  counts() {
    let answered = 0;
    for (const q of this.sheet?.questions ?? []) {
      const x = this.answerOf(q);
      if (x.answer || x.note || x.files.length) answered++;
    }
    return { answered, total: this.sheet?.questions.length ?? 0 };
  }

  answersMarkdown(when) {
    const c = this.counts();
    const lines = [`# Answers: ${bareTitle(this.sheet.title ?? baseOf(this.file))}`, "", `${when} · ${c.answered} of ${c.total} answered`, ""];
    for (const q of this.sheet.questions) {
      const x = this.answerOf(q);
      lines.push(`## ${q.title}`, `Answer: ${x.answer || "(none)"}`);
      if (x.note) lines.push(`Notes: ${x.note.replace(/\n/g, "\n  ")}`);
      if (x.files.length) lines.push(`Files: ${x.files.join(", ")}`);
      lines.push("");
    }
    return lines.join("\n");
  }

  message() {
    const c = this.counts();
    const lines = [`Answers to ${this.file}: ${c.answered} of ${c.total} answered.`, ""];
    this.sheet.questions.forEach((q, i) => {
      const x = this.answerOf(q);
      const ans = x.answer ? x.answer.replace(/\s*\n\s*/g, " / ") : "(no answer)";
      lines.push(`${label(q.title, i)}: ${ans}`);
      if (x.note) lines.push(`   Notes: ${x.note.replace(/\s*\n\s*/g, " / ")}`);
      if (x.files.length) lines.push(`   Files: ${x.files.join(", ")}`);
    });
    lines.push("", `Full answers: ${this.answersFile()}`);
    return lines.join("\n");
  }

  async closeSoon() {
    await pause(900);
    const pane = this.ownPane();
    if (pane) run("pane.close", { pane });
  }

  send(cx) {
    if (this.busy || !this.terminal || !this.sheet || this.counts().answered === 0) return;
    this.busy = "send";
    this.result = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let done = false;
      try {
        const now = new Date();
        const p2 = (n) => String(n).padStart(2, "0");
        const when = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}`;
        let old = null;
        try { old = await readTextFile(this.answersFile()); } catch (_e) { old = null; }
        await writeTextFile(this.answersFile(), this.answersMarkdown(when), old);
        const r = await hc(["send", this.terminal, this.message()]);
        if (r.code === 0) { this.result = { ok: true, text: "Answers sent to the agent." }; localStorage.removeItem("state"); done = true; }
        else this.result = { ok: false, text: `Answers saved, but couldn't send them: ${oneLine(r.stderr, 140)}` };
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
          `I can't answer the questions in ${this.file} now${reason ? `: ${reason}` : "."}\nCarry on with what you can, or wait; don't open the sheet again until I ask.`]);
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

  // ---- Drawing -------------------------------------------------------------------

  render() {
    const t = theme();
    const a = this.agent();
    const button = (id, text, kind, enabled, action) => h_flex().id(id).h(28).px(12).items_center().rounded(7)
      .border_1().text_size(12).font_medium().flex_none()
      .border_color(kind === "primary" ? t.solid : t.input)
      .bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : t.foreground)
      .when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx)))
      .child(text);
    const small = (id, text, action) => div().id(id).px(8).h(22).flex().items_center().rounded(5).flex_none()
      .text_size(11.5).text_color(t.muted).bg(t.raised).border_1().border_color(t.border)
      .cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => action(cx)).child(text);
    const area = (state) => Textarea.new(state).px(10).py(6).rounded(7).border_1().border_color(t.input)
      .bg(t.background).text_size(12.5).text_color(t.foreground);
    const field = (state) => Input.new(state).h(30).px(10).rounded(7).border_1().border_color(t.input)
      .bg(t.background).text_size(12.5).text_color(t.foreground);
    const md = (id, text) => div().text_size(13).text_color(t.foreground)
      .child(TextView.markdown(id, text).raw_html(false).selectable(true));
    const TYPE_WORD = { text: "Text", choice: "One choice", multi: "Several choices", file: "File", image: "Image", link: "Link" };

    const c = this.sheet ? this.counts() : null;
    const header = h_flex().h(40).px(14).gap(10).items_center().flex_none().bg(t.chrome)
      .border_b_1().border_color(t.border)
      .child(div().text_size(13).font_semibold().child("Questions"))
      .when(Boolean(a), (el) => el.child(div().text_size(12).text_color(t.muted).truncate()
        .child(`${a.space_name}${a.tab_name && a.tab_name !== "1" ? " · " + a.tab_name : ""}`)))
      .child(div().flex_1())
      .when(Boolean(c), (el) => el.child(div().text_size(11.5).text_color(t.muted).child(`${c.answered}/${c.total} answered`)))
      .when(Boolean(this.file), (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate().child(baseOf(this.file))));

    let body;
    if (!this.file) {
      body = div().p(20).text_color(t.muted).child("No questions sheet was given to this view.");
    } else if (!this.sheet) {
      body = div().p(20).text_color(t.muted).child(this.missing ? `The questions sheet isn't there: ${this.file}` : "Loading the questions…");
    } else {
      const sh = this.sheet;
      const cards = sh.questions.map((q, i) => {
        const ans = this.answers[q.title] ?? { choice: null, multi: [], files: [] };
        const ins = this.inputs[q.title] ?? {};
        const x = this.answerOf(q);
        const done = Boolean(x.answer || x.note || x.files.length);
        const optionRow = (opt, k) => {
          const on = q.type === "choice" ? ans.choice === opt : ans.multi.includes(opt);
          const rec = q.recommended.includes(opt);
          return h_flex().id(`opt-${i}-${k}`).gap(10).px(10).py(6).items_center().rounded(7).border_1()
            .border_color(on ? t.accent : t.border).bg(on ? t.selected ?? t.raised : t.background)
            .cursor_pointer().hover((s) => s.border_color(t.accent)).on_click((_e, cx) => this.pick(q, opt, cx))
            .child(div().w(16).h(16).flex_none().rounded(q.type === "choice" ? 8 : 4).border_1()
              .border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
              .text_color(t.accent_foreground).text_size(11).flex().items_center().justify_center()
              .child(on ? (q.type === "choice" ? "●" : "✓") : ""))
            .child(div().flex_1().min_w(0).text_size(12.5).child(opt))
            .when(rec, (el) => el.child(div().text_size(10.5).text_color(t.done).child("recommended")));
        };
        const filesRow = ans.files.length === 0 ? null : h_flex().gap(8).flex_wrap().children(ans.files.map((f, k) =>
          v_flex().id(`file-${i}-${k}`).gap(2).items_center()
            .child(f.preview
              ? div().id(`file-img-${i}-${k}`).w(120).h(80).rounded(5).overflow_hidden().border_1().border_color(t.border)
                .cursor_pointer().on_click((_e, cx) => this.open(f.path, cx)).child(image(f.preview).size_full())
              : v_flex().id(`file-img-${i}-${k}`).w(120).h(80).p(8).gap(4).justify_center().items_center().rounded(5)
                .border_1().border_color(t.border).bg(t.surface).cursor_pointer().hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => this.open(f.path, cx))
                .child(div().text_size(20).text_color(t.muted).child("📄"))
                .child(div().w_full().text_size(11).truncate().text_center().child(f.name ?? baseOf(f.path))))
            .child(div().id(`file-rm-${i}-${k}`).text_size(11).text_color(t.dim).cursor_pointer()
              .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.removeFile(q.title, k, cx)).child("remove"))));
        const link = q.type === "link" ? ins.link?.value().trim() : "";
        return v_flex().id(`q-${i}`).gap(8).p(12).rounded(9).border_1().bg(t.background)
          .border_color(done ? t.accent : t.border)
          .on_drop((e, cx) => this.addFiles(q.title, "files", cx, e.paths ?? []))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).text_size(13.5).font_semibold().child(label(q.title, i)))
            .child(div().text_size(10.5).text_color(t.dim).child(TYPE_WORD[q.type])))
          .when(Boolean(q.text), (el) => el.child(md(`q-${i}-md`, q.text)))
          .when(q.type === "choice" || q.type === "multi", (el) => el.child(v_flex().gap(4).children(q.options.map(optionRow))))
          .when(q.type === "text" && Boolean(ins.text), (el) => el.child(area(ins.text)))
          .when(q.type === "link" && Boolean(ins.link), (el) => el.child(h_flex().gap(6).items_center()
            .child(div().flex_1().child(field(ins.link)))
            .when(/^https?:\/\/\S+$/i.test(link ?? ""), (e2) => e2.child(small(`open-${i}`, "Open", (cx) => this.open(link, cx))))))
          .when((q.type === "file" || q.type === "image") && ans.files.length === 0, (el) => el.child(
            div().text_size(11.5).text_color(t.dim).child(q.type === "image" ? "Attach an image below (or drop one here)." : "Attach a file below (or drop one here).")))
          .when(Boolean(ins.note), (el) => el.child(area(ins.note)))
          .when(Boolean(filesRow), (el) => el.child(filesRow))
          .child(h_flex().gap(6).items_center()
            .child(small(`attach-${i}`, "Attach…", (cx) => this.addFiles(q.title, "files", cx)))
            .child(small(`latest-${i}`, "Latest screenshot", (cx) => this.addFiles(q.title, "latest", cx)))
            .when(this.busy === `file:${q.title}`, (el) => el.child(div().text_size(11).text_color(t.dim).child("Attaching…")))
            .child(div().flex_1())
            .child(div().text_size(10.5).text_color(t.dim).child("or drop files here")));
      });
      body = v_flex().px(16).py(14).gap(12)
        .child(div().text_size(16).font_semibold().child(sh.title ?? baseOf(this.file)))
        .when(Boolean(sh.intro), (el) => el.child(md("intro", sh.intro)))
        .children(cards);
    }
    const scroll = v_flex().id("ask-scroll").flex_1().min_h(0).overflow_y_scrollbar().bg(t.canvas ?? t.background).child(body);

    const footer = v_flex().flex_none().px(14).py(10).gap(8).border_t_1().border_color(t.border).bg(t.chrome)
      .when(this.later, (el) => el.child(area(this.reason)))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(12).truncate()
          .text_color(this.result ? (this.result.ok ? t.done : t.blocked) : t.dim)
          .child(this.busy === "send" || this.busy === "later" ? "Sending…" : this.result?.text ?? ""))
        .when(!this.later, (el) => el
          .child(button("ask-later", "Answer later…", "plain", !this.busy, (cx) => { this.later = true; this.reason.focus(); cx.notify(); }))
          .child(button("ask-send", c ? `Send answers (${c.answered}/${c.total})` : "Send answers", "primary",
            !this.busy && Boolean(this.terminal) && Boolean(c?.answered), (cx) => this.send(cx))))
        .when(this.later, (el) => el
          .child(button("ask-later-cancel", "Back", "plain", !this.busy, (cx) => { this.later = false; cx.notify(); }))
          .child(button("ask-later-send", "Tell the agent", "primary", !this.busy && Boolean(this.terminal), (cx) => this.notNow(cx)))));

    return v_flex().id("ask-root").size_full().bg(t.background).text_color(t.foreground)
      .child(header).child(scroll).child(footer);
  }
}
