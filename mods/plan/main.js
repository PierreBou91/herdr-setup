// Plan: an agent's plan beside it, rendered as Markdown, with Approve and
// feedback made of comments on selected passages.
//
// Props: { file, terminal, mode }
//   file      the plan (Markdown); the view follows it as it changes
//   terminal  the agent's address (t11)
//   comments  optional [{ quote, note }]: comments to start with
//   mode      "planmode": Claude Code is showing its plan-approval prompt
//             (opened by ~/.claude/hooks/herdr-plan.sh); "file" (default): a
//             plan the agent wrote to a file, answered with a normal message.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { props, theme, readTextFile, watchFolder, hc, exec, agents, panes, shared, setShared, checking, run, nextCommand } from "herdr";

const dirOf = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
const baseOf = (p) => p.slice(p.lastIndexOf("/") + 1);
const tint = (c, a) => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? c.slice(0, 7) + a : c);
const pause = (ms) => exec("sleep", [String(ms / 1000)]);
const oneLine = (s, n) => { const x = s.replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1) + "…" : x; };

// Claude Code's plan-approval prompt, as `hc read --lines 0` shows it.
const PLAN_PROMPT = /would you like to proceed|ready to code/i;
// The highlighted option of a Claude Code menu.
const SELECTED = /^\s*[❯>]\s*1\.\s*yes/im;

const STATUS_TEXT = { working: "Working", blocked: "Waiting for you", done: "Done", idle: "Idle" };

export default class Plan extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.file = p.file ?? null;
    this.terminal = p.terminal ?? null;
    this.mode = p.mode === "planmode" ? "planmode" : "file";
    this.text = null;
    this.missing = false;
    // { start, end, quote, raw, note }. Kept in localStorage (per file and
    // terminal), so a reload of the view doesn't lose them.
    this.comments = [];
    try {
      const kept = JSON.parse(localStorage.getItem("comments") ?? "null");
      if (Array.isArray(kept)) this.comments = kept.map((c) => ({ ...c, start: -1, end: -1 }));
    } catch (_e) { /* none kept */ }
    if (this.comments.length === 0 && Array.isArray(p.comments)) {
      this.comments = p.comments.filter((c) => c && c.quote && c.note)
        .map((c) => ({ quote: c.quote, raw: c.quote, note: c.note, start: -1, end: -1 }));
    }
    this.pick = null;     // the selected passage waiting for a comment
    this.busy = null;     // "approve" | "send"
    this.result = null;   // { ok, text }

    this.note = InputState.new({ placeholder: "Your comment on this passage…" });
    this.note.on("submit", (_e, cx) => this.addComment(cx));
    this.note.on("change", (_e, cx) => cx.notify());
    this.general = InputState.new({ placeholder: "Overall feedback (optional)…" });
    this.general.on("change", (_e, cx) => cx.notify());
    this.general.on("submit", (_e, cx) => this.requestChanges(cx));

    if (!this.file) return;
    cx.spawn(async (cx) => { await this.reload(); cx.notify(); });
    if (checking()) return;

    // Key commands (keys.json "mod:plan" or `herdr-app do plan.approve`): the buttons.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "approve") this.approve(cx);
        else if (c === "request") this.requestChanges(cx);
      }
    });

    if (this.mode === "planmode" && this.terminal) {
      this.register(true);
      cx.timer.every(300000, () => this.register(true));
    }
    cx.spawn(async (cx) => {
      for (;;) {
        let changed;
        try {
          this.watch = watchFolder(dirOf(this.file));
          // Idle watches can be reclaimed: read again whenever a watch starts.
          if (await this.reload()) cx.notify();
          changed = await this.watch;
        } catch (_e) {
          // No watch possible (a huge tree): look every few seconds instead.
          cx.timer.every(4000, (cx) => { this.reload().then((c) => c && cx.notify()); });
          return;
        }
        if (changed.length === 0) return; // cancelled: the view is closing
        if (changed.some((c) => c === this.file || c === dirOf(this.file))) {
          if (await this.reload()) cx.notify();
        }
      }
    });
  }

  async close() {
    this.watch?.cancel();
    if (this.mode === "planmode" && this.terminal) this.register(false);
  }

  // Tells the hook a view is open for this terminal (it then doesn't open another).
  register(open) {
    const m = { ...(shared("plan.open") ?? {}) };
    if (open) m[this.terminal] = { at: Date.now(), file: this.file };
    else delete m[this.terminal];
    setShared("plan.open", m);
  }

  // Reads the plan; true when what's shown changed.
  async reload() {
    let text = null;
    try { text = await readTextFile(this.file); } catch (_e) { text = null; }
    if (text === null) { const was = this.missing; this.missing = true; return !was; }
    this.missing = false;
    if (text === this.text) return false;
    const first = this.text === null;
    this.text = text;
    // A new version of the plan: re-anchor comments on their passages.
    this.comments = this.comments.map((c) => {
      const at = text.indexOf(c.raw);
      return { ...c, start: at, end: at < 0 ? -1 : at + c.raw.length };
    });
    this.pick = null;
    if (!first) this.result = { ok: true, text: "The plan was updated." };
    return true;
  }

  agent() { return agents().find((a) => a.address === this.terminal) ?? null; }

  onSelect(s, cx) {
    if (s && s.range && s.range.end > s.range.start && s.text.trim()) {
      const raw = this.text.slice(s.range.start, s.range.end);
      this.pick = { start: s.range.start, end: s.range.end, quote: s.text.trim(), raw };
      this.note.focus();
      cx.notify();
    }
  }

  addComment(cx) {
    const note = this.note.value().trim();
    if (!this.pick || !note) return;
    this.comments.push({ ...this.pick, note });
    this.save();
    this.pick = null;
    this.note.set_value("");
    this.result = null;
    cx.notify();
  }

  save() {
    const keep = this.comments.map(({ quote, raw, note }) => ({ quote, raw, note }));
    if (keep.length) localStorage.setItem("comments", JSON.stringify(keep));
    else localStorage.removeItem("comments");
  }

  // This view's pane: the one Plan pane in the agent's tab. Null if unsure.
  ownPane() {
    const tab = this.agent()?.tab;
    if (!tab) return null;
    const mine = panes().filter((p) => p.mod === "plan" && p.tab === tab);
    return mine.length === 1 ? mine[0].pane : null;
  }

  // Once answered, the view goes (after a moment to read the result).
  async closeSoon() {
    await pause(900);
    const pane = this.ownPane();
    if (pane) run("pane.close", { pane });
  }

  // The comments and overall text, as numbered lines (empty if there are none).
  notesLines() {
    const lines = [];
    this.comments.forEach((c, i) => {
      lines.push(`${i + 1}. On "${oneLine(c.quote, 300)}":`);
      lines.push(`   ${c.note}`);
      lines.push("");
    });
    const general = this.general.value().trim();
    if (general) { lines.push(`Overall: ${general}`); lines.push(""); }
    return lines;
  }

  hasNotes() { return this.comments.length > 0 || Boolean(this.general.value().trim()); }

  clearNotes() {
    this.comments = [];
    this.save();
    this.general.set_value("");
  }

  feedbackMessage() {
    return [`Feedback on your plan (${this.file}):`, "", ...this.notesLines(),
      "Please revise the plan with these changes and present it again."].join("\n");
  }

  // Approval with notes: go ahead, applying them; no need to present the plan again.
  approvalNotesMessage(intro) {
    return [intro, "", ...this.notesLines(),
      "Apply these as you implement; otherwise go ahead as planned, including your recommended choices. No need to present the plan again unless a note changes it substantially."].join("\n");
  }

  // The agent's screen right now, or null if it can't be read.
  async screen() {
    const r = await hc(["read", this.terminal, "--lines", "0"]);
    return r.code === 0 ? r.stdout : null;
  }

  // Waits (briefly) until the agent no longer shows a blocking prompt.
  async settle() {
    for (let i = 0; i < 20; i++) {
      const r = await hc(["get", this.terminal, "--json"]);
      try {
        const s = JSON.parse(r.stdout).status;
        if ((s?.state ?? s) !== "blocked") return true;
      } catch (_e) { /* retry */ }
      await pause(250);
    }
    return false;
  }

  approve(cx) {
    if (this.busy || !this.terminal) return;
    this.busy = "approve";
    this.result = null;
    this.done = false;
    const notes = this.hasNotes();
    const n = this.comments.length + (this.general.value().trim() ? 1 : 0);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (this.mode === "planmode") {
          const screen = await this.screen();
          if (!screen || !PLAN_PROMPT.test(screen)) {
            this.result = { ok: false, text: "The agent isn't showing its plan prompt right now. Answer in its terminal." };
            run("pane.focus", { terminal: this.terminal });
          } else if (!SELECTED.test(screen)) {
            this.result = { ok: false, text: "The prompt's highlighted choice isn't “Yes”, so I didn't press anything. Answer in its terminal." };
            run("pane.focus", { terminal: this.terminal });
          } else {
            const r = await hc(["keys", this.terminal, "enter"]);
            if (r.code !== 0) {
              this.result = { ok: false, text: `Couldn't approve: ${oneLine(r.stderr, 160)}` };
            } else if (!notes) {
              this.result = { ok: true, text: "Approved. The agent is going ahead." };
              this.done = true;
            } else {
              // Approved; now hand over the notes (Claude queues them while it works).
              await this.settle();
              const s = await hc(["send", this.terminal,
                this.approvalNotesMessage(`I approved your plan (${this.file}), with these notes:`)]);
              if (s.code === 0) {
                this.result = { ok: true, text: `Approved, with ${n} note${n > 1 ? "s" : ""}.` };
                this.clearNotes();
                this.done = true;
              } else {
                this.result = { ok: false, text: `Approved, but the notes didn't go through (${oneLine(s.stderr, 120)}). They're kept here: try Approve again once the agent is free, or paste them.` };
                this.mode = "file";   // the plan prompt is gone; a retry sends the notes as a message
              }
            }
          }
        } else {
          const msg = notes
            ? this.approvalNotesMessage(`I've read the plan in ${this.file} and approve it, with these notes:`)
            : `I've read the plan in ${this.file} and approve it as written, including your recommended choices. Go ahead.`;
          const r = await hc(["send", this.terminal, msg]);
          if (r.code === 0) {
            this.result = { ok: true, text: notes ? `Approval sent, with ${n} note${n > 1 ? "s" : ""}.` : "Approval sent to the agent." };
            if (notes) this.clearNotes();
            this.done = true;
          } else {
            this.result = { ok: false, text: `Couldn't send: ${oneLine(r.stderr, 160)}` };
          }
        }
      } catch (e) {
        this.result = { ok: false, text: `Couldn't reach the agent: ${e}` };
      }
      this.busy = null;
      cx.notify();
      if (this.done) await this.closeSoon();
    });
  }

  requestChanges(cx) {
    if (this.busy || !this.terminal) return;
    if (!this.hasNotes()) return;
    this.busy = "send";
    this.result = null;
    this.done = false;
    cx.notify();
    const message = this.feedbackMessage();
    cx.spawn(async (cx) => {
      try {
        let ready = true;
        if (this.mode === "planmode") {
          const screen = await this.screen();
          if (screen && PLAN_PROMPT.test(screen)) {
            // Decline the plan (Esc keeps the agent planning), then say why.
            await hc(["keys", this.terminal, "esc"]);
            ready = await this.settle();
          }
        }
        if (!ready) {
          this.result = { ok: false, text: "The agent is still waiting on a prompt. Answer in its terminal." };
          run("pane.focus", { terminal: this.terminal });
        } else {
          const r = await hc(["send", this.terminal, message]);
          if (r.code === 0) {
            const n = this.comments.length;
            this.result = { ok: true, text: n ? `Sent ${n} comment${n > 1 ? "s" : ""} to the agent.` : "Feedback sent to the agent." };
            this.clearNotes();
            this.done = true;
          } else {
            this.result = { ok: false, text: `Couldn't send: ${oneLine(r.stderr, 160)}` };
          }
        }
      } catch (e) {
        this.result = { ok: false, text: `Couldn't reach the agent: ${e}` };
      }
      this.busy = null;
      cx.notify();
      if (this.done) await this.closeSoon();
    });
  }

  render() {
    const t = theme();
    const a = this.agent();
    const status = a?.status ?? null;
    const waiting = this.mode === "planmode" && status === "blocked";

    const button = (id, label, kind, enabled, action) => h_flex().id(id).h(30).px(14).items_center().rounded(7)
      .border_1().text_size(12.5).font_medium()
      .border_color(kind === "primary" ? t.solid : t.input)
      .bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : t.foreground)
      .when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx)))
      .child(label);
    const field = (state, focused) => Input.new(state).h(32).px(10).rounded(7).border_1()
      .border_color(focused ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground);

    // Header: what this is and whose it is.
    const header = h_flex().h(40).px(14).gap(10).items_center().flex_none().bg(t.chrome)
      .border_b_1().border_color(t.border)
      .child(div().text_size(13).font_semibold().child("Plan"))
      .when(Boolean(a), (el) => el.child(div().text_size(12).text_color(t.muted).truncate()
        .child(`${a.space_name}${a.tab_name && a.tab_name !== "1" ? " · " + a.tab_name : ""}`)))
      .child(div().flex_1())
      .when(Boolean(status), (el) => el.child(h_flex().gap(6).items_center().px(8).h(22).rounded(11)
        .bg(tint(t[status] ?? t.muted, "22"))
        .child(div().w(7).h(7).rounded(4).bg(t[status] ?? t.muted))
        .child(div().text_size(11.5).text_color(t.foreground)
          .child(waiting ? "Waiting for your approval" : STATUS_TEXT[status] ?? status))))
      .when(Boolean(this.file), (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate().child(baseOf(this.file))));

    // Body: the plan.
    let body;
    if (!this.file) {
      body = div().p(20).text_color(t.muted).child("No plan file was given to this view.");
    } else if (this.text === null) {
      body = div().p(20).text_color(t.muted).child(this.missing ? `The plan file isn't there: ${this.file}` : "Loading the plan…");
    } else {
      let md = TextView.markdown("plan-md", this.text).raw_html(false).selectable(true)
        .on_selection_change((s, cx) => this.onSelect(s, cx));
      for (const c of this.comments) if (c.start >= 0) md = md.highlight_range(c.start, c.end, tint(t.accent, "38"));
      if (this.pick) md = md.highlight_range(this.pick.start, this.pick.end, tint(t.blocked, "40"));
      body = div().px(22).py(18).text_size(13.5).text_color(t.foreground).child(md);
    }
    const scroll = v_flex().id("plan-scroll").flex_1().min_h(0).overflow_y_scrollbar().bg(t.background).child(body);

    // Comments so far.
    // A fixed-height box (grows with the first few comments, then stays at
    // 200 px) whose list scrolls: a scroll area needs a definite height.
    const n = this.comments.length;
    const comments = n === 0 ? null : v_flex().flex_none().h(Math.min(200, 36 + n * 48))
      .border_t_1().border_color(t.border).bg(t.surface)
      .child(div().flex_none().px(14).pt(8).pb(4).text_size(11).text_color(t.dim).child(`Comments (${n})`))
      .child(v_flex().id("plan-comments").flex_1().min_h(0).overflow_y_scrollbar().mode("always")
        .px(14).pb(8).gap(6)
      .children(this.comments.map((c, i) => h_flex().flex_none().gap(8).items_start()
        .child(div().w(3).h(30).rounded(2).flex_none().bg(c.start >= 0 ? t.accent : t.dim))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(11.5).text_color(t.muted).truncate().child(`“${oneLine(c.quote, 140)}”`))
          .child(div().text_size(12.5).text_color(t.foreground).child(c.note)))
        .child(div().id(`plan-del-${i}`).px(6).text_size(13).text_color(t.dim).cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.comments.splice(i, 1); this.save(); cx.notify(); })
          .child("×")))));

    // Composer: a comment on the selected passage, overall feedback, the answers.
    const canSend = !this.busy && this.hasNotes();
    const nComments = this.comments.length;
    const nNotes = nComments + (this.general.value().trim() ? 1 : 0);
    const composer = v_flex().flex_none().px(14).py(10).gap(8).border_t_1().border_color(t.border).bg(t.chrome)
      .child(this.pick
        ? v_flex().gap(6)
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).truncate().child(`On “${oneLine(this.pick.quote, 160)}”`))
            .child(div().id("plan-pick-cancel").px(6).text_size(13).text_color(t.dim).cursor_pointer()
              .hover((s) => s.text_color(t.foreground))
              .on_click((_e, cx) => { this.pick = null; this.note.set_value(""); cx.notify(); })
              .child("×")))
          .child(h_flex().gap(8)
            .child(div().flex_1().child(field(this.note, true)))
            .child(button("plan-add", "Add", "plain", Boolean(this.note.value().trim()), (cx) => this.addComment(cx))))
        : div().text_size(11.5).text_color(t.dim).child("Select a passage in the plan to comment on it."))
      .child(field(this.general, false))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(12).truncate()
          .text_color(this.result ? (this.result.ok ? t.done : t.blocked) : t.dim)
          .child(this.busy === "approve" ? "Approving…" : this.busy === "send" ? "Sending…" : this.result?.text ?? ""))
        .child(button("plan-changes", nComments ? `Request changes (${nComments})` : "Request changes", "plain", canSend,
          (cx) => this.requestChanges(cx)))
        .child(button("plan-approve", nNotes ? `Approve with ${nNotes} note${nNotes > 1 ? "s" : ""}` : "Approve", "primary", !this.busy && Boolean(this.terminal) && this.text !== null,
          (cx) => this.approve(cx))));

    return v_flex().id("plan-root").size_full().bg(t.background).text_color(t.foreground)
      .child(header).child(scroll).when(Boolean(comments), (el) => el.child(comments)).child(composer);
  }
}
