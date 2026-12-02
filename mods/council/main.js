// Council: a whole-tab view of a council run with `herdr-council` (see
// `herdr-council guide`). Members as coloured characters with their live
// status; the debate round by round in each member's colour; the stance board
// (who backs what, round by round, who moved); measures and audit; and a note
// box that queues Pierre's notes for the next round without stopping anything.
//
// Props: { dir }  the council folder (docs/council/<date>-<topic>)
// Opened by `herdr-council view <dir>` (and by `herdr-council start`).
import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, TextView, ScrollHandle } from "gpui-base";
import { props, theme, readTextFile, writeTextFile, watchFolder, hc, exec, terminals, checking, run, home } from "herdr";

const SEAT_COLORS = ["#b5e27c", "#8fd8cb", "#f3ad72", "#c8aef4", "#f49aa8", "#86c1f2", "#e8d97a", "#9fe0a6"];
const OPTION_COLORS = { a: "#86c1f2", b: "#b5e27c", c: "#f3ad72", d: "#c8aef4", e: "#f49aa8", f: "#e8d97a" };
const INK = "#1d2a22";
const MODELS = ["opus", "fable", "sonnet", "haiku"];
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];   // text and faces on the pastel colours
const oneLine = (s, n) => { const x = (s ?? "").replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1) + "…" : x; };
const tint = (c, a) => (/^#[0-9a-f]{6}$/i.test(c) ? c + a : c);

// "---\nkey: value\n---\nbody" -> { meta, body, sections: { [heading]: text } }
function parsePosition(text) {
  const meta = {};
  let body = text;
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (m) {
    for (const line of m[1].split("\n")) {
      const kv = line.match(/^(\w+):\s*(.*)$/);
      if (kv) meta[kv[1]] = kv[2].trim();
    }
    body = text.slice(m[0].length);
  }
  const sections = {};
  let cur = "";
  for (const line of body.split("\n")) {
    const h = line.match(/^## (.+)$/);
    if (h) { cur = h[1].trim().toLowerCase(); sections[cur] = ""; continue; }
    sections[cur] = (sections[cur] ?? "") + line + "\n";
  }
  const key = (meta.stance ?? "").toLowerCase().replace(/^[^a-z0-9]*/, "").replace(/[^a-z0-9].*$/, "");
  const conf = parseFloat(meta.confidence);
  return { meta, body: body.trim(), sections, key, confidence: Number.isFinite(conf) ? conf : null };
}

const bulletLines = (text) => (text ?? "").split("\n").map((l) => l.trim()).filter((l) => /^[-*]\s/.test(l)).map((l) => l.replace(/^[-*]\s+/, ""));

export default class Council extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.dir = p.dir ?? null;
    this.state = null;
    this.seats = [];
    this.brief = null;
    this.rounds = [];         // [{ n, chair, positions: { [seat]: parsed } }]
    this.notes = [];
    this.memo = null;
    this.measures = null;
    this.audit = null;
    this.audits = [];
    this.auditFile = null;
    this.error = null;
    this.open = {};           // expanded cards: "r1/s2" -> true
    this.panel = "debate";    // "debate" | "brief" | "memo" | "audit"
    this.noteTo = "all";
    this.result = null;
    this.scroll = ScrollHandle.new();
    this.lastCount = 0;
    this.library = { method: [], lens: [] };   // names from the library, for the setup
    this.convened = false;
    this.openText = {};                        // setup: expanded new method/lens text, by seat
    this.note = TextareaState.new({ placeholder: "A note for the council: it joins the next round, nobody waits for it…" });
    this.note.set_auto_grow(1, 4);
    this.note.on("change", (_e, cx) => cx.notify());

    if (!this.dir) return;
    cx.spawn(async (cx) => { await this.reload(); cx.notify(); });
    cx.spawn(async (cx) => {
      const r = await exec(`${home()}/.local/bin/herdr-council`, ["library", "--json"]).catch(() => null);
      try {
        const items = JSON.parse(r?.stdout ?? "[]");
        this.library = { method: items.filter((x) => x.kind === "method"), lens: items.filter((x) => x.kind === "lens") };
      } catch (_e) { /* the setup then only offers what the seats already use */ }
      cx.notify();
    });
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        let changed;
        try {
          this.watch = watchFolder(this.dir);
          if (await this.reload()) cx.notify();
          changed = await this.watch;
        } catch (_e) {
          cx.timer.every(4000, (cx) => { this.reload().then((c) => c && cx.notify()); });
          return;
        }
        if (changed.length === 0) return;
        if (await this.reload()) cx.notify();
      }
    });
  }

  async close() { this.watch?.cancel(); }

  async read(rel) {
    try { return await readTextFile(`${this.dir}/${rel}`); } catch (_e) { return null; }
  }

  // Reads everything; true when something changed.
  async reload() {
    const before = this.signature;
    const stateText = await this.read("state.json");
    const seatsText = await this.read("seats.json");
    try {
      this.state = stateText ? JSON.parse(stateText) : null;
      this.seatsText = seatsText;
      this.seatsDoc = seatsText ? JSON.parse(seatsText) : { seats: [] };
      this.seats = this.seatsDoc.seats ?? [];
      this.error = this.state ? null : `No council here: ${this.dir}`;
    } catch (e) {
      this.error = `Couldn't read the council files: ${e}`;
    }
    this.brief = await this.read("brief.md");
    const last = Math.max(this.state?.round ?? 0, 0);
    const rounds = [];
    for (let n = 1; n <= last; n++) {
      const positions = {};
      for (const s of this.seats) {
        const t = await this.read(`r${n}/${s.id}.md`);
        if (t) positions[s.id] = parsePosition(t);
      }
      rounds.push({ n, chair: await this.read(`r${n}/chair.md`), positions });
    }
    // A chair's questions written for the next round before it starts.
    const next = await this.read(`r${last + 1}/chair.md`);
    if (next) rounds.push({ n: last + 1, chair: next, positions: {}, upcoming: true });
    this.rounds = rounds;
    const notesText = await this.read("notes.jsonl");
    this.notes = (notesText ?? "").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_e) { return null; } }).filter(Boolean);
    this.memo = await this.read("memo.md");
    const m = await this.read("measures.json");
    try { this.measures = m ? JSON.parse(m) : null; } catch (_e) { this.measures = null; }
    // Audits: audit.md plus any others started with --out (state.auditors).
    const auditFiles = [...new Set(["audit.md", ...Object.keys(this.state?.auditors ?? {})])];
    this.audits = [];
    for (const f of auditFiles) { const t = await this.read(f); if (t) this.audits.push({ file: f, text: t }); }
    if (!this.audits.some((a) => a.file === this.auditFile)) this.auditFile = this.audits[0]?.file ?? null;
    this.audit = this.audits.find((a) => a.file === this.auditFile)?.text ?? null;
    this.signature = JSON.stringify([stateText, seatsText, rounds.map((r) => [r.chair, Object.keys(r.positions)]), notesText, this.memo?.length, m?.length, this.audits.map((a) => a.text.length),
      rounds.map((r) => Object.values(r.positions).map((x) => x.body.length))]);
    const count = rounds.reduce((k, r) => k + Object.keys(r.positions).length + (r.chair ? 1 : 0), 0);
    if (count > this.lastCount) { this.lastCount = count; this.scroll.scroll_to_item(Math.max(0, rounds.length - 1)); }
    return this.signature !== before;
  }

  color(seatId) {
    const i = this.seats.findIndex((s) => s.id === seatId);
    return SEAT_COLORS[(i < 0 ? 0 : i) % SEAT_COLORS.length];
  }

  // ---- Setup ------------------------------------------------------------------------

  // Changes seats.json (the chair proposed it; Pierre adjusts it here before convening).
  editSeats(change, cx) {
    if (this.state?.phase !== "setup" || this.convened) return;
    const doc = JSON.parse(JSON.stringify(this.seatsDoc ?? { seats: [] }));
    change(doc);
    const text = JSON.stringify(doc, null, 2) + "\n";
    const expected = this.seatsText ?? null;
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(`${this.dir}/seats.json`, text, expected);
        this.result = null;
      } catch (e) {
        this.result = { ok: false, text: `Couldn't save the seats (the chair may have changed them): ${oneLine(String(e), 100)}` };
      }
      await this.reload();
      cx.notify();
    });
  }

  setSeat(id, patch, cx) {
    this.editSeats((doc) => { const s = doc.seats.find((x) => x.id === id); if (s) Object.assign(s, patch); }, cx);
  }

  convene(cx) {
    const on = this.seats.filter((s) => !s.off);
    const chair = this.state?.chair;
    if (this.convened || on.length === 0) return;
    if (!chair) { this.result = { ok: false, text: "No chair recorded for this council: tell your agent to start it." }; cx.notify(); return; }
    this.convened = true;
    cx.notify();
    const list = on.map((s) => `${s.id} (${s.method}${s.lens ? "/" + s.lens : ""}, ${s.model} ${s.effort})`).join(", ");
    const kept = on.filter((s) => s.keep && (s.method_text || s.lens_text)).map((s) => s.id);
    cx.spawn(async (cx) => {
      const r = await hc(["send", chair, `Pierre convened the council in ${this.dir} from the Council view. Seats: ${list}.`
        + `${this.seats.length > on.length ? ` Left out: ${this.seats.filter((s) => s.off).map((s) => s.id).join(", ")}.` : ""}`
        + `${kept.length ? ` Keep the new method/lens of ${kept.join(", ")} in the library.` : ""}`
        + ` Fast lane: ${this.seatsDoc.fast ? "yes" : "no"}; max rounds: ${this.seatsDoc.max_rounds ?? 3}. Start it now: herdr-council start ${this.dir}`]);
      if (r.code === 0) this.result = { ok: true, text: "Sent to the chair: the council starts in a moment." };
      else { this.convened = false; this.result = { ok: false, text: `Couldn't reach the chair: ${oneLine(r.stderr, 120)}` }; }
      cx.notify();
    });
  }

  setupView() {
    const t = theme();
    const pill = (id, text, on, action, color) => div().id(id).px(8).h(22).flex().items_center().rounded(6).flex_none()
      .text_size(11.5).border_1().border_color(on ? (color ?? t.accent) : t.border).bg(on ? (color ?? t.accent) : t.background)
      .text_color(on ? (color ? INK : t.accent_foreground) : t.muted).cursor_pointer().hover((x) => x.border_color(t.accent))
      .on_click((_e, cx) => action(cx)).child(text);
    const names = (kind, current) => {
      const lib = this.library[kind].map((x) => x.name);
      return current && !lib.includes(current) ? [...lib, current] : lib;
    };
    const summary = (kind, name) => this.library[kind].find((x) => x.name === name)?.summary ?? "";
    const doc = this.seatsDoc ?? {};
    const row = (s, i) => {
      const on = !s.off;
      const c = SEAT_COLORS[i % SEAT_COLORS.length];
      const newParts = ["method", "lens"].filter((k) => s[`${k}_text`]);
      return v_flex().id(`seat-${s.id}`).gap(8).p(12).rounded(10).border_1().border_color(on ? tint(c, "88") : t.border).bg(t.background)
        .when(!on, (el) => el.opacity(0.55))
        .child(h_flex().gap(10).items_center()
          .child(div().id(`on-${s.id}`).w(18).h(18).flex_none().rounded(5).border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
            .text_color(t.accent_foreground).text_size(11).flex().items_center().justify_center().cursor_pointer()
            .on_click((_e, cx) => this.setSeat(s.id, { off: on }, cx)).child(on ? "✓" : ""))
          .child(this.blob(s.id, 28, null))
          .child(div().text_size(13).font_semibold().child(s.id))
          .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).truncate()
            .child((s.inputs ?? []).length ? `inputs: ${(s.inputs ?? []).join(", ")}` : "no specific inputs")))
        .child(h_flex().gap(6).items_center().flex_wrap()
          .child(div().w(54).text_size(11).text_color(t.dim).child("Method"))
          .children(names("method", s.method).map((n) => pill(`m-${s.id}-${n}`, n, s.method === n, (cx) => this.setSeat(s.id, { method: n }, cx)))))
        .child(h_flex().gap(6).items_center().flex_wrap()
          .child(div().w(54).text_size(11).text_color(t.dim).child("Lens"))
          .child(pill(`l-${s.id}-none`, "none", !s.lens, (cx) => this.setSeat(s.id, { lens: null }, cx)))
          .children(names("lens", s.lens).map((n) => pill(`l-${s.id}-${n}`, n, s.lens === n, (cx) => this.setSeat(s.id, { lens: n }, cx)))))
        .child(h_flex().gap(6).items_center().flex_wrap()
          .child(div().w(54).text_size(11).text_color(t.dim).child("Model"))
          .children(MODELS.map((m) => pill(`mo-${s.id}-${m}`, m, (s.model ?? "opus") === m, (cx) => this.setSeat(s.id, { model: m }, cx))))
          .child(div().w(16))
          .child(div().text_size(11).text_color(t.dim).child("Effort"))
          .children(EFFORTS.map((e) => pill(`ef-${s.id}-${e}`, e, (s.effort ?? "high") === e, (cx) => this.setSeat(s.id, { effort: e }, cx)))))
        .when(Boolean(summary("method", s.method) || summary("lens", s.lens)), (el) => el.child(div().text_size(11.5).text_color(t.muted)
          .child([summary("method", s.method), summary("lens", s.lens)].filter(Boolean).join(" · "))))
        .children(newParts.map((k) => v_flex().id(`new-${s.id}-${k}`).gap(6).p(10).rounded(8).bg(t.raised).border_1().border_color(t.accent)
          .child(h_flex().gap(8).items_center()
            .child(div().text_size(12).font_semibold().child(`New ${k}: ${s[k] ?? "(unnamed)"}`))
            .child(div().flex_1())
            .child(pill(`keep-${s.id}-${k}`, "Keep in the library", Boolean(s.keep), (cx) => this.setSeat(s.id, { keep: true }, cx), "#b5e27c"))
            .child(pill(`once-${s.id}-${k}`, "One-off", !s.keep, (cx) => this.setSeat(s.id, { keep: false }, cx), "#f3ad72")))
          .child(div().id(`newtxt-${s.id}-${k}`).text_size(11).text_color(t.accent).cursor_pointer()
            .on_click((_e, cx) => { this.openText[`${s.id}-${k}`] = !this.openText[`${s.id}-${k}`]; cx.notify(); })
            .child(this.openText[`${s.id}-${k}`] ? "Hide its text" : "Read its text"))
          .when(Boolean(this.openText[`${s.id}-${k}`]), (el) => el.child(div().text_size(12)
            .child(TextView.markdown(`newmd-${s.id}-${k}`, s[`${k}_text`]).raw_html(false).selectable(true))))));
    };
    const nOn = this.seats.filter((s) => !s.off).length;
    return v_flex().px(18).py(14).gap(12)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(13).font_semibold().child("Seats proposed by the chair"))
        .child(div().text_size(11.5).text_color(t.muted).child("Adjust them, then convene. 3–5 seats work best; strong models for every seat.")))
      .children(this.seats.map(row))
      .child(h_flex().gap(8).items_center().pt(4)
        .child(div().text_size(11.5).text_color(t.dim).child("Max rounds"))
        .children([1, 2, 3, 4].map((n) => pill(`mr-${n}`, String(n), (doc.max_rounds ?? 3) === n, (cx) => this.editSeats((d) => { d.max_rounds = n; }, cx))))
        .child(div().w(16))
        .child(pill("fast", doc.fast ? "Fast lane: on" : "Fast lane: off", Boolean(doc.fast), (cx) => this.editSeats((d) => { d.fast = !d.fast; }, cx)))
        .child(div().text_size(10.5).text_color(t.dim).child("(one blind round, then the memo)"))
        .child(div().flex_1())
        .child(div().id("convene").px(14).h(30).flex().items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium()
          .when(this.convened || nOn === 0, (el) => el.opacity(0.45))
          .when(!this.convened && nOn > 0, (el) => el.cursor_pointer().hover((x) => x.opacity(0.88)).on_click((_e, cx) => this.convene(cx)))
          .child(this.convened ? "Convened: waiting for the chair…" : `Convene ${nOn} seat${nOn === 1 ? "" : "s"}`)));
  }

  memberStatus(seatId) {
    const t = this.state?.members?.[seatId]?.terminal;
    if (!t) return null;
    const term = terminals().find((x) => x.address === t);
    if (!term) return "gone";
    if (term.state && term.state !== "live") return "gone";
    return term.status ?? "idle";
  }

  phaseText() {
    const s = this.state;
    if (!s) return "";
    if (s.phase === "setup") return "Setting up";
    if (s.phase === "closed") return this.audit ? "Closed · audited" : "Closed";
    const r = this.rounds.find((x) => x.n === s.round);
    const written = r ? Object.keys(r.positions).length : 0;
    const expected = (s.rounds?.[String(s.round)]?.seats ?? Object.keys(s.members ?? {})).length;
    if (this.memo) return "Memo written";
    return written < expected ? `Round ${s.round} · ${written}/${expected} positions` : `Round ${s.round} done`;
  }

  queueNote(cx) {
    const text = this.note.value().trim();
    if (!text) return;
    const args = ["note", this.dir, ...(this.noteTo !== "all" ? ["--to", this.noteTo] : []), text];
    cx.spawn(async (cx) => {
      const r = await exec(`${home()}/.local/bin/herdr-council`, args).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code === 0) {
        this.note.set_value("");
        this.result = { ok: true, text: `Note queued for ${this.noteTo === "all" ? "everyone" : this.noteTo}: it joins the next round.` };
        await this.reload();
      } else this.result = { ok: false, text: `Couldn't queue the note: ${oneLine(r.stderr, 120)}` };
      cx.notify();
    });
  }

  wrapUp(cx) {
    const chair = this.state?.chair;
    if (!chair) return;
    cx.spawn(async (cx) => {
      const r = await hc(["send", chair, `Pierre: wrap up the council in ${this.dir} now. Don't start another round; finish the current one, then write the memo.`]);
      this.result = r.code === 0 ? { ok: true, text: "Asked the chair to wrap up after this round." } : { ok: false, text: `Couldn't reach the chair: ${oneLine(r.stderr, 120)}` };
      cx.notify();
    });
  }

  // ---- Drawing -------------------------------------------------------------------

  blob(seatId, size, status) {
    const t = theme();
    const c = this.color(seatId);
    const ring = status === "working" ? t.working : status === "blocked" ? t.blocked : status === "gone" ? t.dim : null;
    const eye = Math.max(4, Math.round(size / 10));
    const mouth = status === "working"
      ? div().w(eye + 2).h(eye + 2).rounded(eye).bg(INK)                                     // talking
      : status === "blocked" ? div().w(size / 4).h(2).bg(INK)                                // waiting for someone
      : div().w(size / 3.5).h(eye / 1.4).rounded_b(eye).border_b_2().border_color(INK);    // content
    return v_flex().w(size).h(size * 0.92).flex_none().rounded(size * 0.38).bg(c)
      .when(Boolean(ring), (el) => el.border_2().border_color(ring))
      .when(status === "gone", (el) => el.opacity(0.5))
      .items_center().justify_center().gap(size / 12)
      .child(h_flex().gap(size / 5).child(div().w(eye).h(eye).rounded(eye).bg(INK)).child(div().w(eye).h(eye).rounded(eye).bg(INK)))
      .child(mouth);
  }

  render() {
    const t = theme();
    if (!this.dir || this.error) {
      return div().size_full().p(24).bg(t.background).text_color(t.muted).child(this.error ?? "No council folder was given to this view.");
    }
    if (!this.state) return div().size_full().p(24).bg(t.background).text_color(t.muted).child("Loading the council…");

    const STATUS_WORD = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle", gone: "Stopped" };
    const btn = (id, text, active, action) => div().id(id).px(10).h(26).flex().items_center().rounded(7).flex_none()
      .text_size(12).border_1().border_color(active ? t.accent : t.border).bg(active ? t.selected ?? t.raised : t.raised)
      .text_color(active ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => action(cx)).child(text);
    const md = (id, text, size = 12.5) => div().text_size(size).text_color(t.foreground)
      .child(TextView.markdown(id, text).raw_html(false).selectable(true));

    // Header.
    const header = h_flex().h(44).px(16).gap(12).items_center().flex_none().bg(t.chrome).border_b_1().border_color(t.border)
      .child(div().w(9).h(9).rounded(5).bg(this.state.phase === "closed" ? t.dim : t.working))
      .child(div().text_size(14).font_semibold().child("Council"))
      .child(div().text_size(13).text_color(t.muted).truncate().child(this.state.topic ?? ""))
      .child(div().flex_1())
      .child(div().px(10).h(22).flex().items_center().rounded(11).bg(t.raised).text_size(11.5).text_color(t.foreground).child(this.phaseText()))
      .child(btn("p-debate", "Debate", this.panel === "debate", (cx) => { this.panel = "debate"; cx.notify(); }))
      .child(btn("p-brief", "Brief", this.panel === "brief", (cx) => { this.panel = "brief"; cx.notify(); }))
      .when(Boolean(this.memo), (el) => el.child(btn("p-memo", "Memo", this.panel === "memo", (cx) => { this.panel = "memo"; cx.notify(); })))
      .when((this.audits ?? []).length > 0, (el) => el.child(btn("p-audit", "Audit", this.panel === "audit", (cx) => { this.panel = "audit"; cx.notify(); })))
      .when(this.state.phase === "debate", (el) => el.child(btn("wrap", "Wrap up now", false, (cx) => this.wrapUp(cx))));

    // Members.
    const lastRound = this.rounds.filter((r) => !r.upcoming).at(-1);
    const members = h_flex().flex_none().px(16).pt(18).pb(14).gap(14).justify_center().items_start().flex_wrap().bg(t.canvas ?? t.background)
      .children(this.seats.map((s) => {
        const status = this.memberStatus(s.id);
        const pos = lastRound?.positions?.[s.id];
        const term = this.state.members?.[s.id]?.terminal;
        return v_flex().id(`m-${s.id}`).w(170).gap(5).items_center().p(8).rounded(12)
          .when(Boolean(s.off), (el) => el.opacity(0.4))
          .when(Boolean(term), (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click(() => run("terminal.peek", { terminal: term })))
          .child(this.blob(s.id, 58, status))
          .child(div().text_size(13).font_semibold().child(`${s.id} · ${s.lens ?? s.method}`))
          .child(div().text_size(11).text_color(t.muted).child(`${s.method}${s.lens ? "" : ""} · ${s.model} ${s.effort}`))
          .child(h_flex().gap(5).items_center()
            .child(div().w(7).h(7).rounded(4).bg(t[status] ?? t.dim))
            .child(div().text_size(11).text_color(t.muted).child(STATUS_WORD[status] ?? "Not started")))
          .when(Boolean(pos), (el) => el.child(h_flex().gap(5).items_center()
            .child(div().px(6).h(18).flex().items_center().rounded(5).bg(OPTION_COLORS[pos.key] ?? t.raised).text_color(INK).text_size(11).font_semibold()
              .child((pos.key || "?").toUpperCase()))
            .when(pos.confidence !== null, (e2) => e2.child(div().text_size(11).text_color(t.muted).child(`${Math.round(pos.confidence * 100)}%`)))));
      }));

    // Debate timeline.
    const card = (r, s) => {
      const pos = r.positions[s.id];
      const c = this.color(s.id);
      const key = `r${r.n}/${s.id}`;
      const status = this.memberStatus(s.id);
      if (!pos) {
        const expected = (this.state.rounds?.[String(r.n)]?.seats ?? Object.keys(this.state.members ?? {})).includes(s.id);
        if (!expected) return null;
        return h_flex().gap(10).p(10).rounded(10).border_1().border_color(t.border).bg(t.background).items_center()
          .child(this.blob(s.id, 26, status))
          .child(div().text_size(12).text_color(t.muted).child(status === "working" ? `${s.id} is writing…` : `${s.id}: no position yet (${STATUS_WORD[status] ?? "waiting"})`));
      }
      const label = this.state.labels?.[String(r.n + 1)]?.[s.id];
      const changes = bulletLines(pos.sections["changes"]);
      const claims = bulletLines(pos.sections["claims"]);
      const expanded = Boolean(this.open[key]);
      return v_flex().id(`card-${key}`).gap(7).p(12).rounded(10).bg(t.background).border_1().border_color(tint(c, "55")).border_l_4()
        .child(h_flex().gap(9).items_center()
          .child(this.blob(s.id, 26, null))
          .child(div().text_size(12.5).font_semibold().child(`${s.id} · ${s.lens ?? s.method}`))
          .when(Boolean(label), (el) => el.child(div().text_size(10.5).text_color(t.dim).child(`shown to others as ${label}`)))
          .child(div().flex_1())
          .when(pos.confidence !== null, (el) => el.child(h_flex().gap(6).items_center()
            .child(div().w(60).h(5).rounded(3).bg(t.raised).child(div().h(5).rounded(3).bg(c).w(60 * Math.min(1, Math.max(0, pos.confidence)))))
            .child(div().text_size(11).text_color(t.muted).child(`${Math.round(pos.confidence * 100)}%`)))))
        .child(h_flex().gap(8).items_start()
          .child(div().px(7).h(20).flex().flex_none().items_center().rounded(5).bg(OPTION_COLORS[pos.key] ?? t.raised).text_color(INK).text_size(11.5).font_semibold()
            .child((pos.key || "?").toUpperCase()))
          .child(div().flex_1().min_w(0).text_size(13).font_medium().child(pos.meta.stance ?? "(no stance)")))
        .when(changes.length > 0, (el) => el.child(v_flex().gap(3).children(changes.map((ch, i) => {
          const changed = /^changed\b/i.test(ch);
          return h_flex().id(`ch-${key}-${i}`).gap(6).items_start()
            .child(div().text_size(11).flex_none().text_color(changed ? t.accent : t.dim).child(changed ? "↻" : "="))
            .child(div().flex_1().min_w(0).text_size(11.5).text_color(changed ? t.foreground : t.muted).child(oneLine(ch, 260)));
        }))))
        .when(!expanded && claims.length > 0, (el) => el.child(div().text_size(11.5).text_color(t.muted)
          .child(`${claims.length} claims · ${oneLine(claims[0], 140)}`)))
        .when(expanded, (el) => el.child(div().pt(4).border_t_1().border_color(t.border).child(md(`md-${key}`, pos.body))))
        .child(div().id(`more-${key}`).text_size(11).text_color(t.accent).cursor_pointer()
          .on_click((_e, cx) => { this.open[key] = !expanded; cx.notify(); })
          .child(expanded ? "Show less" : "Show the full position"));
    };
    const roundView = (r) => v_flex().id(`round-${r.n}`).gap(10)
      .child(h_flex().gap(8).items_center().pt(6)
        .child(div().text_size(13).font_semibold().child(`Round ${r.n}`))
        .child(div().text_size(11.5).text_color(t.muted).child(r.n === 1 ? "blind: nobody sees the others" : r.upcoming ? "next round (not started)" : "cross-examination: positions shown anonymously"))
        .child(div().flex_1().h(1).bg(t.border)))
      .when(Boolean(r.chair), (el) => el.child(v_flex().gap(4).p(12).rounded(10).bg(t.raised).border_1().border_color(t.border)
        .child(div().text_size(11.5).font_semibold().text_color(t.muted).child("The chair's questions"))
        .child(md(`chair-${r.n}`, r.chair, 12))))
      .children(this.seats.map((s) => card(r, s)).filter(Boolean));
    let main;
    if (this.panel === "brief") main = v_flex().p(18).child(md("brief", this.brief ?? "(no brief yet)", 13));
    else if (this.panel === "memo") main = v_flex().p(18).child(md("memo", this.memo ?? "", 13));
    else if (this.panel === "audit") main = v_flex().p(18).gap(10)
      .when(this.audits.length > 1, (el) => el.child(h_flex().gap(6).children(this.audits.map((a) => {
        const score = a.text.match(/\*\*Overall score:\*\*\s*([0-9.]+\s*\/\s*[0-9]+)/)?.[1];
        return btn(`aud-${a.file}`, `${a.file.replace(/\.md$/, "")}${score ? ` · ${score}` : ""}`, a.file === this.auditFile,
          (cx) => { this.auditFile = a.file; this.audit = a.text; cx.notify(); });
      }))))
      .child(md(`audit-${this.auditFile}`, this.audit ?? "", 13));
    else if (this.state.phase === "setup") main = this.setupView();
    else main = v_flex().px(18).py(12).gap(16)
      .children(this.rounds.length ? this.rounds.map(roundView)
        : [div().text_size(12.5).text_color(t.muted).child("The council hasn't started yet. Seats are ready above.")]);
    const timeline = v_flex().id("timeline").flex_1().min_w(0).min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).child(main);

    // Side: stance board, notes, measures.
    const done = this.rounds.filter((r) => !r.upcoming);
    const board = v_flex().gap(6)
      .child(div().text_size(12).font_semibold().child("Stance board"))
      .child(div().text_size(10.5).text_color(t.dim).child("Each member's stance by round; ↻ marks a change."))
      .child(h_flex().gap(6).pl(30).children(this.seats.map((s) => v_flex().w(38).items_center().child(this.blob(s.id, 20, null))
        .child(div().text_size(10).text_color(t.muted).child(s.id)))))
      .children(done.map((r, ri) => h_flex().gap(6).items_center()
        .child(div().w(24).text_size(10.5).text_color(t.muted).child(`R${r.n}`))
        .children(this.seats.map((s) => {
          const pos = r.positions[s.id];
          const prev = ri > 0 ? done[ri - 1].positions[s.id] : null;
          const moved = pos && prev && prev.key !== pos.key;
          return div().w(38).h(26).flex().items_center().justify_center().rounded(6)
            .bg(pos ? OPTION_COLORS[pos.key] ?? t.raised : t.background).border_1().border_color(moved ? t.foreground : t.border)
            .text_color(pos ? INK : t.dim).text_size(11.5).font_semibold()
            .child(pos ? `${moved ? "↻" : ""}${(pos.key || "?").toUpperCase()}` : "·");
        }))));
    const mz = this.measures;
    const measureLines = !mz ? [] : [
      `Round-1 majority: ${String(mz.round1_majority ?? "-").toUpperCase()}${mz.final_matches_round1_majority ? " (kept)" : " (final differs)"}`,
      `Disagreement collapsed: ${mz.collapse_round ? `round ${mz.collapse_round}` : "never"}`,
      `Stance changes: ${(mz.stance_changes ?? []).length}`,
      `Said "agree" without changing: ${(mz.stated_without_change ?? []).length}`,
    ];
    const auditScores = (this.audits ?? []).map((a) => ({ file: a.file, score: a.text.match(/\*\*Overall score:\*\*\s*([^\n]+)/)?.[1] })).filter((x) => x.score);
    const side = v_flex().id("side").w(300).flex_none().min_h(0).overflow_y_scrollbar().gap(16).p(14).border_l_1().border_color(t.border).bg(t.surface)
      .child(board)
      .child(v_flex().gap(5)
        .child(div().text_size(12).font_semibold().child("Your notes"))
        .children(this.notes.length ? this.notes.map((n, i) => v_flex().id(`note-${i}`).gap(2).p(8).rounded(7).bg(t.background)
          .child(div().text_size(10.5).text_color(t.dim).child(`to ${n.to === "all" ? "everyone" : n.to} · ${(n.delivered ?? []).length ? "delivered" : "queued for the next round"}`))
          .child(div().text_size(11.5).child(n.text)))
          : [div().text_size(11).text_color(t.dim).child("None yet. Write one below; it joins the next round.")]))
      .when(measureLines.length > 0, (el) => el.child(v_flex().gap(3)
        .child(div().text_size(12).font_semibold().child("Measures"))
        .children(measureLines.map((l) => div().text_size(11.5).text_color(t.muted).child(l)))))
      .when(auditScores.length > 0, (el) => el.child(v_flex().gap(3)
        .child(div().text_size(12).font_semibold().child(auditScores.length > 1 ? "Audits" : "Audit"))
        .children(auditScores.map((x) => div().text_size(11.5).text_color(t.muted)
          .child(`${auditScores.length > 1 ? x.file.replace(/\.md$/, "") + ": " : ""}${x.score}`)))));

    // Note composer.
    const targets = ["all", ...this.seats.map((s) => s.id)];
    const footer = v_flex().flex_none().px(16).py(10).gap(8).border_t_1().border_color(t.border).bg(t.chrome)
      .child(Textarea.new(this.note).px(10).py(6).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5))
      .child(h_flex().gap(6).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("To"))
        .children(targets.map((x) => btn(`to-${x}`, x === "all" ? "Everyone" : x, this.noteTo === x, (cx) => { this.noteTo = x; cx.notify(); })))
        .child(div().flex_1().min_w(0).text_size(11.5).truncate()
          .text_color(this.result ? (this.result.ok ? t.done : t.blocked) : t.dim).child(this.result?.text ?? ""))
        .child(div().id("queue").px(12).h(28).flex().items_center().rounded(7).bg(t.solid).text_color(t.solid_foreground).text_size(12).font_medium()
          .when(!this.note.value().trim() || this.state.phase === "closed", (el) => el.opacity(0.45))
          .when(Boolean(this.note.value().trim()) && this.state.phase !== "closed", (el) => el.cursor_pointer().on_click((_e, cx) => this.queueNote(cx)))
          .child("Queue note")));

    return v_flex().id("council-root").size_full().bg(t.background).text_color(t.foreground)
      .child(header)
      .child(members)
      .child(h_flex().flex_1().min_h(0).child(timeline).child(side))
      .child(footer);
  }
}
