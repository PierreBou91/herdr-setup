// Projects: every project at a glance (what it is, where it stands), with one
// click to open its space, wake a conversation, pick up a handoff or focus a
// running agent.
// Data: `herdr-projects state` (bin/herdr-projects): a project ledger read
// through local configuration, plus this machine's live state (conversations,
// git, weekly activity). Running agents come from Herdr's live data.
// Privacy: only conversation metadata (titles, dates) is ever shown.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Popover, HoverCard, InputState, Input, TextView } from "gpui-base";
import { exec, home, checking, nextCommand, props as paneProps, settings, agents, panes, terminals, spaces, run, readTextFile, window as appWindow } from "herdr";
import { palette, alpha, KINDS, KIND_LABEL, kindGroup } from "./palette.js";
import { ring } from "./chart.js";

const MONO = "Geist Mono";
const REFRESH_MS = 30000;
const WIDE = 760;
const DAY_MS = 86400000;
const AGENT_OF_APP = { "claude-code": "claude", codex: "codex" };
const AGENT_LABEL = { claude: "Claude", codex: "Codex" };
const AGENT_ICON = { claude: "icons/claude.svg", codex: "icons/codex.svg" };
const PICKUP_TASK = { claude: "/pickup", codex: "$pickup" };
const STATUS_WORD = { working: "working", blocked: "needs you", done: "done", idle: "idle" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GROUPS = [
  ["now", "Now", "agent running or active in the last 7 days"],
  ["month", "This month", ""],
  ["earlier", "Last 6 months", ""],
  ["dormant", "Dormant", "no activity for 6 months or more"],
];
const STATUS_FILTERS = [["any", "Any status"], ["agent", "Agent running"], ["handoff", "Handoff"], ["expiring", "Expiring"]];

// ---------------------------------------------------------------- helpers

function bin() {
  return `${home()}/.local/bin/herdr-projects`;
}

function dateMs(ymd) {
  if (!ymd) return 0;
  const [y, m, d] = String(ymd).split("-").map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1).getTime() : 0;
}

function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function when(ms) {
  if (!ms) return "never";
  const today = startOfToday();
  if (ms >= today) return "today";
  const days = Math.ceil((today - ms) / DAY_MS);
  if (days <= 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const d = new Date(ms);
  return d.getFullYear() === new Date().getFullYear() ? MONTHS[d.getMonth()] : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function shortAgo(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} d`;
}

function dayMonth(ms) {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function size(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + " GB";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + " MB";
  if (n >= 1e3) return Math.round(n / 1e3) + " KB";
  return n + " B";
}

function tilde(path) {
  const h = home();
  return path && path.startsWith(h + "/") ? "~" + path.slice(h.length) : path;
}

function expandHome(p) {
  return p && (p === "~" || p.startsWith("~/")) ? home() + p.slice(1) : p;
}

function within(path, folder) {
  if (!path || !folder) return false;
  const f = expandHome(folder).replace(/\/+$/, "");
  return path === f || path.startsWith(f + "/");
}

function chunk(list, n) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

function plural(n, word, many) {
  return `${n} ${n === 1 ? word : many || word + "s"}`;
}

/** Git state of a folder -> warning text, or null when clean. */
function gitWarning(s) {
  if (!s || s.error) return null;
  const bits = [];
  const dirty = (s.changed || 0) + (s.untracked || 0);
  if (dirty) bits.push(`${dirty} uncommitted`);
  if (s.unpushed) bits.push(`${s.unpushed} unpushed`);
  return bits.length ? bits.join(" · ") : null;
}

// ---------------------------------------------------------------- view

export default class Projects extends View {
  init(props, cx) {
    this.data = null;
    this.error = null;
    this.loading = false;
    this.width = 1200;
    this.query = "";
    this.hits = null;           // project ids from the ledger's full-text search, for this.query
    this.searchSeq = 0;
    this.kind = localStorage.getItem("kind") || null;
    this.status = localStorage.getItem("status") || "any";
    this.showDormant = false;
    this.selected = paneProps()?.project || props?.project || null;   // project id shown in the drawer (props.project opens on it)
    this.reading = null;        // file shown in the drawer instead of its sections: {path, title, text}
    this.menu = null;           // open Wake/Start menu id
    this.focus = cx.focus_handle();
    this.search = InputState.new({ placeholder: "Search projects, tags, people, folders…" });
    this.search.on("change", (_e, cx) => this.onQuery(cx));
    this.search.on("submit", (_e, cx) => {
      const first = this.filtered()[0];
      if (first) { this.selected = first.id; cx.notify(); }
    });
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") { this.focus.focus(); cx.notify(); }
      }
    });
    this.refresh(cx);
    cx.timer.every(REFRESH_MS, (cx) => {
      if (appWindow()?.visible === false) return;
      this.refresh(cx);
    });
  }

  close() {
    this.search?.release();
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(bin(), ["state"], { timeout: 120000 });
        const d = JSON.parse(r.stdout || "{}");
        if (r.code !== 0 && !d.error) throw new Error(r.stderr.trim() || `exit code ${r.code}`);
        if (d.error && !d.ledger) { this.error = d.error; this.config = d.config; if (d.error === "not_configured") this.data = null; }
        else { this.data = d; this.error = null; this.receivedAt = Date.now(); }
      } catch (e) {
        this.error = String(e?.message || e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  onQuery(cx) {
    const q = this.search.value().trim();
    if (q === this.query) return;
    this.query = q;
    this.hits = null;
    const seq = ++this.searchSeq;
    cx.notify();
    if (q.length < 3) return;
    // Full-text hits from the ledger, once typing pauses.
    cx.timer.after(300, (cx) => {
      if (seq !== this.searchSeq) return;
      cx.spawn(async (cx) => {
        try {
          const r = await exec(bin(), ["search", ...q.split(/\s+/)], { timeout: 20000 });
          if (seq !== this.searchSeq) return;
          const d = JSON.parse(r.stdout || "[]");
          const list = Array.isArray(d) ? d : d.hits || [];
          this.hits = new Set(list.map((h) => h.project).filter(Boolean));
          cx.notify();
        } catch (_e) { /* the name filter still works */ }
      });
    });
  }

  // ------------------------------------------------------------ model

  /** Running coding agents on this machine, each with its folder: the ones in panes, then
   *  helpers (started with `hc run --bg`, no pane), placed by their own folder and named
   *  after the pane agent that started them. */
  liveAgents() {
    const paneCwd = new Map(panes().map((p) => [p.pane, p.cwd]));
    const terms = terminals();
    const termCwd = new Map(terms.map((t) => [t.address, t.cwd]));
    const shown = agents()
      .filter((a) => AGENT_OF_APP[a.app] && !a.address.includes("/"))
      .map((a) => ({ ...a, agent: AGENT_OF_APP[a.app], cwd: paneCwd.get(a.pane) || termCwd.get(a.address) || null }));
    const byAddr = new Map(terms.map((t) => [t.address, t]));
    const inPane = new Map(shown.map((a) => [a.address, a]));
    // The pane agent a helper reports to: up its parents until one has a pane.
    const owner = (t) => {
      for (let p = t.parent, n = 0; p && n < 10; n++) {
        if (inPane.has(p)) return inPane.get(p);
        p = byAddr.get(p)?.parent;
      }
      return null;
    };
    const helpers = terms
      .filter((t) => !inPane.has(t.address) && !String(t.address).includes("/") && t.state === "live")
      .map((t) => ({ t, agent: AGENT_OF_APP[t.agent || t.report?.app || t.status_app] }))
      .filter(({ t, agent }) => agent && STATUS_WORD[t.status])
      .map(({ t, agent }) => {
        const of = owner(t);
        return {
          address: t.address, agent, app: t.agent, program: t.program, status: t.status, cwd: t.cwd || null,
          since: t.status_ms ?? null, helper: true, name: t.name || null, of,
          space_name: of?.space_name || "helper", tab_name: of?.tab_name || "", tab_index: of?.tab_index,
        };
      });
    return [...shown, ...helpers];
  }

  /** How a running agent is named on cards: its space and tab, or "helper x of <space>". */
  agentWhere(a) {
    const tab = (b) => `${b.space_name}${b.tab_name && !/^\d+$/.test(b.tab_name) ? " · " + b.tab_name : ""}`;
    if (!a.helper) return tab(a);
    return `helper ${a.name || a.address}${a.of ? " of " + tab(a.of) : ""}`;
  }

  /** Ledger projects joined with live state, newest first. Cached per data + agents. */
  projects() {
    const d = this.data;
    if (!d?.ledger) return [];
    const live = this.liveAgents();
    const key = d.generated_at + "|" + live.map((a) => `${a.address}:${a.status}:${a.since}:${a.cwd}`).join(",");
    if (this._key === key) return this._projects;
    const list = d.ledger.projects || [];
    const folders = [];
    for (const p of list) for (const f of p.folders || []) if (f.path) folders.push([expandHome(f.path).replace(/\/+$/, ""), p.id]);
    folders.sort((a, b) => b[0].length - a[0].length);
    const owner = (cwd) => folders.find(([f]) => within(cwd, f))?.[1] || null;
    const byProject = {};
    for (const a of live) {
      // A helper working in a folder no project claims (a spike, a scratch clone) counts
      // for the project of the agent that started it.
      const pid = owner(a.cwd) || (a.helper && a.of ? owner(a.of.cwd) : null);
      if (pid) (byProject[pid] ||= []).push(a);
    }
    const out = list.map((p) => {
      const L = d.live?.projects?.[p.id] || { conversations: [], git: {}, weeks: [] };
      const running = byProject[p.id] || [];
      const convs = L.conversations || [];
      const lastConv = convs.length ? Math.max(...convs.map((c) => (c.last_used || 0) * 1000)) : 0;
      // Last activity: its newest conversation (a running one's transcript is written at
      // every message) or the last status change of an agent there.
      const lastAgent = Math.max(0, ...running.map((a) => a.since || 0));
      const last = Math.max(dateMs(p.last_activity), lastConv, lastAgent);
      const busy = running.some((a) => a.status === "working" || a.status === "blocked");
      const age = (startOfToday() - last) / DAY_MS;
      const group = running.length || age < 7 ? "now" : age <= 30 ? "month" : age <= 183 ? "earlier" : "dormant";
      const waiting = convs.filter((c) => !c.running);
      const expiring = waiting.filter((c) => c.days_left != null && c.days_left <= 7);
      const soonest = waiting.filter((c) => c.days_left != null).sort((a, b) => a.days_left - b.days_left)[0] || null;
      const gitWarn = Object.entries(L.git || {}).map(([path, s]) => [path, gitWarning(s)]).filter(([, w]) => w);
      return { ...p, L, running, convs, waiting, expiring, soonest, gitWarn, last, busy, group, handoffs: p.open_handoffs || [] };
    });
    // Projects with an agent working or waiting for Pierre first, then the most recent activity.
    out.sort((a, b) => (b.busy - a.busy) || (b.last - a.last));
    this._key = key;
    this._projects = out;
    return out;
  }

  matches(p) {
    if (this.kind && kindGroup(p.kind) !== this.kind) return false;
    if (this.status === "agent" && !p.running.length) return false;
    if (this.status === "handoff" && !p.handoffs.length) return false;
    if (this.status === "expiring" && !p.expiring.length) return false;
    const q = this.query.toLowerCase();
    if (!q) return true;
    const hay = [p.name, p.id, p.kind, p.summary, ...(p.tags || []), ...(p.people || []), ...(p.stack || []),
      ...(p.folders || []).map((f) => f.path)].join(" ").toLowerCase();
    if (q.split(/\s+/).every((w) => hay.includes(w))) return true;
    return !!this.hits?.has(p.id);
  }

  filtered() {
    return this.projects().filter((p) => this.matches(p));
  }

  // ------------------------------------------------------------ actions

  /** The project's space here: most panes inside its folders, else its usual name. */
  spaceOf(p) {
    const local = spaces().filter((s) => !s.machine);
    const tabSpace = new Map();
    for (const s of local) for (const t of s.tabs || []) tabSpace.set(t.id, s.id);
    const count = {};
    for (const pn of panes()) {
      const sid = tabSpace.get(pn.tab);
      if (sid && pn.cwd && (p.folders || []).some((f) => within(pn.cwd, f.path))) count[sid] = (count[sid] || 0) + 1;
    }
    const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    if (best) return local.find((s) => s.id === best[0]);
    const name = (p.herdr_space || p.name || "").toLowerCase();
    return local.find((s) => s.name.toLowerCase() === name) || null;
  }

  spaceName(p) {
    return p.herdr_space || p.name;
  }

  /** Where new terminals of the project start: its main folder, else its first existing one. */
  mainFolder(p) {
    const fs = p.folders || [];
    const ok = (path) => path && fs.some((f) => f.path === path && f.exists !== false);
    const f = ok(p.main_folder) ? p.main_folder : fs.find((x) => x.path && x.exists !== false)?.path || p.main_folder || null;
    return expandHome(f);
  }

  openSpace(p) {
    const s = this.spaceOf(p);
    if (s) run("space.select", { id: s.id });
    else run("space.new", { name: this.spaceName(p), folder: this.mainFolder(p), machine: "" });
  }

  /** A new tab running argv in the project's space (the space is made if missing). */
  startIn(p, { folder, argv, task, name }) {
    const s = this.spaceOf(p);
    const args = { folder, argv };
    if (task) args.task = task;
    if (s) run("tab.new", { ...args, space: s.id, name });
    else run("space.new", { ...args, name: this.spaceName(p), tab: name, machine: "" });
  }

  async argv(kind, agent, session) {
    const args = ["argv", kind, agent];
    if (session) args.push(session);
    const r = await exec(bin(), args, { timeout: 15000 });
    const d = JSON.parse(r.stdout || "{}");
    if (!d.argv) throw new Error(d.error || r.stderr || "no argv");
    return d.argv;
  }

  act(cx, what, fn) {
    this.menu = null;
    this.flash = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await fn(); }
      catch (e) { this.flash = `${what} failed: ${String(e?.message || e).slice(0, 200)}`; }
      cx.notify();
      cx.timer.after(4000, (cx) => this.refresh(cx));
    });
  }

  wake(p, c, cx) {
    this.act(cx, "Wake", async () => {
      const argv = await this.argv("resume", c.agent, c.id);
      const name = (c.title || AGENT_LABEL[c.agent]).slice(0, 28);
      this.startIn(p, { folder: c.cwd, argv, name });
    });
  }

  /** A fresh agent whose first message is the pickup skill, for that handoff when one is named. */
  pickUp(p, agent, cx, slug = null) {
    this.act(cx, "Pick up", async () => {
      const argv = await this.argv("fresh", agent);
      const task = PICKUP_TASK[agent] + (slug && /^[\w.-]+$/.test(slug) ? ` ${slug}` : "");
      this.startIn(p, { folder: this.mainFolder(p), argv, task, name: "pick up" });
    });
  }

  startFresh(p, agent, cx) {
    this.act(cx, "Start agent", async () => {
      const argv = await this.argv("fresh", agent);
      this.startIn(p, { folder: this.mainFolder(p), argv, name: AGENT_LABEL[agent] });
    });
  }

  focusAgent(a) {
    run("agent.focus", { terminal: a.address });
  }

  /** Shows a handoff or lesson in the drawer, in place of its sections (one scroll, no nested one). */
  readFile(path, title, cx) {
    const r = { path, title, text: null };
    this.reading = r;
    this.menu = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { r.text = (await readTextFile(path)) ?? "(file not found)"; }
      catch (e) { r.text = `(cannot read: ${e?.message || e})`; }
      cx.notify();
    });
  }

  select(id, cx) {
    this.selected = this.selected === id ? null : id;
    this.reading = null;
    this.menu = null;
    cx.notify();
  }

  // ------------------------------------------------------------ small pieces

  dot(color, size = 8) {
    return div().w(size).h(size).rounded(size / 2).bg(color).flex_none();
  }

  agentIcon(agent, size = 13) {
    return image(AGENT_ICON[agent] || "icons/agent.svg").w(size).h(size).flex_none();
  }

  programIcon(a, size = 13) {
    const pr = a.program;
    if (!pr?.icon) return this.agentIcon(a.agent, size);
    return pr.tint ? svg(pr.icon).size(size).flex_none().text_color(this.p.t.foreground) : image(pr.icon).w(size).h(size).flex_none();
  }

  statusDot(status, size = 7) {
    const t = this.p.t;
    const color = { working: t.working, blocked: t.blocked, done: t.done, idle: t.idle }[status] || t.idle;
    return this.dot(color, size).when(status === "working", (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1400 }));
  }

  warnIcon(crit = false) {
    return div().text_size(9.5).text_color(crit ? this.p.crit : this.p.warn).child("▲");
  }

  handoffIcon(size = 12, color = null) {
    return svg("mods/projects/handoff.svg").size(size).flex_none().text_color(color || this.p.t.foreground);
  }

  countdown(days, size = 16) {
    const p = this.p, t = p.t;
    const color = days <= 2 ? p.crit : days <= 7 ? p.warn : t.muted;
    const keep = this.data?.live?.retention?.claude_days || 30;
    return ring(size, days / keep, color, alpha(t.foreground, 0.1), size >= 16 ? 2.6 : 2.2);
  }

  badge(id, children, tip) {
    const t = this.p.t;
    return h_flex().id(id).gap(5).items_center().px(7).py(2).rounded(6).bg(t.hover).text_size(11.5).text_color(t.muted)
      .whitespace_nowrap().children(children).when(!!tip, (el) => el.tooltip(tip));
  }

  button(id, label, onClick, { primary = false, ghost = false, icon = null, tip = null } = {}) {
    const t = this.p.t;
    return h_flex().id(id).gap(6).items_center().px(10).py(4).rounded(7).text_size(12).cursor_pointer().whitespace_nowrap()
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_weight(500).hover((s) => s.opacity(0.88)))
      .when(!primary && !ghost, (el) => el.border(1).border_color(t.input).bg(t.surface).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .when(ghost, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .when(!!icon, (el) => el.child(icon))
      .child(label)
      .when(!!tip, (el) => el.tooltip(tip))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); });
  }

  /** "Wake ▾" / "Start agent ▾": a menu of choices. items: [{key, label, sub, icon, on(cx)}] */
  menuButton(id, label, items, { primary = false } = {}) {
    const t = this.p.t;
    const open = this.menu === id;
    const trigger = h_flex().id(`${id}-t`).gap(6).items_center().px(10).py(4).rounded(7).text_size(12).cursor_pointer()
      .whitespace_nowrap()
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_weight(500))
      .when(!primary, (el) => el.border(1).border_color(open ? t.foreground : t.input).bg(t.surface).text_color(t.foreground)
        .hover((s) => s.bg(t.hover)))
      .child(label).child(div().text_size(9).text_color(primary ? t.solid_foreground : t.dim).child("▼"));
    const list = v_flex().id(`${id}-l`).min_w(280).max_w(420).max_h(360).p(4).bg(t.popover).border(1).border_color(t.border)
      .rounded(9).shadow_lg().overflow_y_scroll()
      .children(items.length ? items.map((it) =>
        h_flex().id(`${id}-${it.key}`).gap(9).items_center().px(8).py(6).rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); it.on(cx); })
          .when(!!it.icon, (el) => el.child(it.icon))
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().text_size(12.5).text_color(t.foreground).child(it.label))
            .when(!!it.sub, (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child(it.sub))))
          .when(!!it.right, (el) => el.child(it.right)))
        : [div().px(8).py(6).text_size(12).text_color(t.dim).child("Nothing to wake: no conversation is kept for this project.")]);
    return Popover.new(id).trigger(trigger).content(list).open(open)
      .on_open_change((o, cx) => { this.menu = o ? id : this.menu === id ? null : this.menu; cx.notify(); });
  }

  wakeItems(p) {
    const t = this.p.t;
    return p.waiting.slice(0, 20).map((c) => ({
      key: c.id,
      icon: this.agentIcon(c.agent, 14),
      label: c.title || `${AGENT_LABEL[c.agent]} conversation`,
      sub: `${when(c.last_used * 1000)} · ${tilde(c.cwd)}`,
      right: c.days_left == null ? div().text_size(11).text_color(t.dim).child("kept")
        : h_flex().gap(4).items_center().child(this.countdown(c.days_left, 14))
          .child(div().font_family(MONO).text_size(11).text_color(t.muted).child(`${c.days_left} d`)),
      on: (cx) => this.wake(p, c, cx),
    }));
  }

  agentItems(p, run) {
    return ["claude", "codex"].map((a) => ({ key: a, icon: this.agentIcon(a, 14), label: AGENT_LABEL[a], on: (cx) => run(p, a, cx) }));
  }

  // ------------------------------------------------------------ top

  topBar(narrow) {
    const t = this.p.t, d = this.data;
    const n = d?.ledger?.projects?.length || 0;
    const fresh = this.error && d ? `refresh failed: ${this.error.slice(0, 100)}`
      : this.receivedAt ? `updated ${shortAgo(this.receivedAt)} ago · ${n} projects` : "loading…";
    const field = h_flex().id("search").gap(8).items_center().flex_1().max_w(narrow ? 10000 : 440).min_w(160)
      .child(Input.new(this.search).flex_1().h(32).px(10).rounded(8).border_1().border_color(t.input)
        .bg(this.p.dark ? t.canvas : t.background).text_size(13));
    const title = h_flex().gap(9).items_center()
      .child(this.logo())
      .child(div().text_size(15).font_weight(600).text_color(t.foreground).child("Projects"));
    const status = h_flex().gap(7).items_center().text_size(11.5).text_color(t.dim)
      .child(this.dot(this.error ? t.blocked : t.done, 6).when(this.loading, (el) => el.loop("opacity", { from: 0.3, to: 1, period: 900 })))
      .child(fresh);
    const bar = narrow
      ? v_flex().gap(10).child(h_flex().items_center().gap(10).child(title).child(div().flex_1()).child(status)).child(field)
      : h_flex().gap(14).items_center().child(title).child(field).child(div().flex_1()).child(status);
    return div().px(18).py(12).border_b(1).border_color(t.border).child(bar);
  }

  logo() {
    const k = this.p.kind;
    const sq = (c) => div().w(6).h(6).rounded(2).bg(c);
    return v_flex().w(22).h(22).rounded(6).bg(this.p.t.raised).p(4).gap(2)
      .child(h_flex().gap(2).child(sq(k.product)).child(sq(k.client)))
      .child(h_flex().gap(2).child(sq(k.tooling)).child(sq(k.learning)));
  }

  filters(narrow, all) {
    const t = this.p.t;
    const counts = {};
    for (const p of all) { const g = kindGroup(p.kind); if (g) counts[g] = (counts[g] || 0) + 1; }
    const chip = (id, label, on, color, count, click) => h_flex().id(id).gap(6).items_center().pl(color ? 8 : 10).pr(10).py(3)
      .rounded(999).border(1).text_size(12).cursor_pointer().whitespace_nowrap()
      .border_color(on ? t.input : t.border).text_color(on ? t.foreground : t.muted)
      .when(on, (el) => el.bg(t.raised)).hover((s) => s.bg(t.hover))
      .when(!!color, (el) => el.child(this.dot(color, 8)))
      .child(label)
      .when(count != null, (el) => el.child(div().font_family(MONO).text_size(11).text_color(t.dim).child(String(count))))
      .on_click((_e, cx) => click(cx));
    const kinds = KINDS.filter((k) => counts[k]);
    const chips = [chip("k-all", "All kinds", !this.kind, null, null, (cx) => this.setKind(null, cx))]
      .concat(kinds.map((k) => chip(`k-${k}`, KIND_LABEL[k], this.kind === k, this.p.kind[k], counts[k],
        (cx) => this.setKind(this.kind === k ? null : k, cx))));
    const seg = h_flex().bg(this.p.dark ? t.canvas : t.hover).border(1).border_color(t.border).rounded(8).p(2)
      .children(STATUS_FILTERS.map(([k, label]) => div().id(`st-${k}`).px(10).py(2).rounded(6).text_size(12).cursor_pointer()
        .text_color(k === this.status ? t.foreground : t.muted)
        .when(k === this.status, (el) => el.bg(t.raised).font_weight(500))
        .on_click((_e, cx) => { this.status = k; localStorage.setItem("status", k); cx.notify(); })
        .child(label)));
    return h_flex().flex_wrap().gap(6).items_center().px(18).pt(10).children(chips)
      .when(!narrow, (el) => el.child(div().w(1).h(18).bg(t.border).mx(6))).child(seg);
  }

  setKind(k, cx) {
    this.kind = k;
    if (k) localStorage.setItem("kind", k); else localStorage.removeItem("kind");
    cx.notify();
  }

  tile(id, label, value, ...rest) {
    const t = this.p.t;
    return v_flex().id(id).flex_1().min_w(0).bg(t.background).border(1).border_color(t.border).rounded(12).px(14).py(12)
      .child(h_flex().gap(6).items_center().text_size(12).text_color(t.muted).children(Array.isArray(label) ? label : [label]))
      .child(div().text_size(30).font_weight(600).text_color(t.foreground).line_height(1.15).mt(2).child(String(value)))
      .children(rest);
  }

  tiles(all) {
    const p = this.p, t = p.t;
    const month = all.filter((x) => x.group === "now" || x.group === "month");
    const dormant = all.filter((x) => x.group === "dormant").length;
    const dist = KINDS.map((k) => [k, month.filter((x) => kindGroup(x.kind) === k).length]).filter(([, n]) => n);
    const kbar = h_flex().gap(2).h(6).mt(9).children(dist.map(([k, n]) =>
      div().h(6).rounded(3).bg(p.kind[k]).flex_grow(n).flex_basis(0).tooltip(`${KIND_LABEL[k]}: ${n}`)));
    const live = all.flatMap((x) => x.running);
    const by = (s) => live.filter((a) => a.status === s).length;
    const agentsSub = h_flex().flex_wrap().gap_x(10).gap_y(2).mt(3).text_size(11.5).text_color(t.dim).children(
      [["working", "working"], ["blocked", "needs you"], ["done", "done"], ["idle", "idle"]].filter(([s]) => by(s)).map(([s, w]) =>
        h_flex().gap(5).items_center().child(this.statusDot(s)).child(`${by(s)} ${w}`)));
    const hands = all.flatMap((x) => x.handoffs.map((h) => ({ ...h, project: x.name })));
    const oldest = hands.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
    const exp = all.flatMap((x) => x.expiring.map((c) => ({ ...c, project: x.name }))).sort((a, b) => a.days_left - b.days_left);
    const expSub = h_flex().flex_wrap().gap_x(10).gap_y(2).mt(3).text_size(11.5).text_color(t.dim).children(
      exp.length ? exp.slice(0, 2).map((c) => h_flex().gap(5).items_center().child(this.countdown(c.days_left, 14))
        .child(`${c.project} in ${c.days_left} d`)) : [div().child("none")]);
    return [
      this.tile("t-month", "Active this month", month.length, kbar,
        div().text_size(11.5).text_color(t.dim).mt(3).child(`of ${all.length} projects · ${dormant} dormant`)),
      this.tile("t-agents", "Agents running", live.length, live.length ? agentsSub : div().text_size(11.5).text_color(t.dim).mt(3).child("none in a project folder")),
      this.tile("t-hand", "Open handoffs", hands.length,
        div().text_size(11.5).text_color(t.dim).mt(3).truncate().child(oldest ? `oldest ${when(dateMs(oldest.date))} · ${oldest.project}` : "none")),
      this.tile("t-exp", exp.length ? [this.warnIcon(), div().child("Conversations expiring ≤ 7 days")] : "Conversations expiring ≤ 7 days",
        exp.length, expSub),
    ];
  }

  timeline(all, rows = 9) {
    const p = this.p, t = p.t;
    const W = this.data?.live?.weeks || 26;
    const list = all.filter((x) => (x.L.weeks || []).some((v) => v > 0)).slice(0, rows);
    const step = (v) => v <= 0 ? null : v <= 1 ? 0 : v <= 3 ? 1 : v <= 6 ? 2 : v <= 12 ? 3 : 4;
    // Week i (0..W-1) starts on the Monday W-1-i weeks before this week's.
    const monday = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); })();
    const weekStart = (i) => { const d = new Date(monday); d.setDate(d.getDate() - (W - 1 - i) * 7); return d.getTime(); };
    const cells = (x) => h_flex().flex_1().gap(2).children((x.L.weeks || []).map((v, i) => {
      const s = step(v);
      return div().id(`tl-${x.id}-${i}`).flex_1().h(11).rounded(2).bg(s == null ? alpha(t.foreground, 0.04) : p.heat[s])
        .tooltip(`${x.name} · week of ${dayMonth(weekStart(i))}: ${v ? plural(v, "commit or conversation", "commits and conversations") : "nothing"}`);
    }));
    const months = [];
    // A week belongs to the month of its Sunday (the week of 30 Nov is December's first).
    for (let i = 0; i < W; i++) {
      const sunday = (j) => { const x = new Date(weekStart(j)); x.setDate(x.getDate() + 6); return x; };
      const d = sunday(i);
      const prev = i ? sunday(i - 1) : null;
      if (!prev || prev.getMonth() !== d.getMonth()) months.push([i, MONTHS[d.getMonth()]]);
    }
    const legend = h_flex().gap(4).items_center().text_size(11).text_color(t.dim).child("less")
      .children(p.heat.map((c) => div().w(10).h(10).rounded(2).bg(c))).child("more · commits + conversations per week");
    return v_flex().id("timeline").flex_1().min_w(0).bg(t.background).border(1).border_color(t.border).rounded(12).px(14).py(12)
      .child(h_flex().items_center().mb(8).text_size(12).text_color(t.muted)
        .child(div().font_weight(500).child("Activity · last 6 months")).child(div().flex_1()).child(legend))
      .children(list.map((x) => h_flex().id(`tlr-${x.id}`).gap(10).items_center().h(17).cursor_pointer()
        .on_click((_e, cx) => this.select(x.id, cx))
        .child(h_flex().w(150).gap(6).items_center().text_size(12).text_color(t.foreground)
          .child(this.dot(p.kindColor(x.kind), 8)).child(div().truncate().child(x.name)))
        .child(cells(x))))
      .child(h_flex().gap(10).mt(4).child(div().w(150)).child(div().flex_1().relative().h(14).children(months.map(([i, m]) =>
        div().absolute().top(0).left(`${(i / W) * 100}%`).text_size(10.5).text_color(t.dim).child(m)))))
      .when(!list.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("No commits or conversations in the last 6 months.")));
  }

  // ------------------------------------------------------------ cards

  statusRow(x, compact) {
    const p = this.p, t = p.t;
    const els = [];
    if (!compact) {
      for (const a of x.running.slice(0, 3)) {
        const where = this.agentWhere(a);
        els.push(this.badge(`ag-${x.id}-${a.address}`, [this.statusDot(a.status), this.programIcon(a),
          div().text_color(a.status === "blocked" ? t.foreground : t.muted).child(STATUS_WORD[a.status] || a.status),
          div().text_color(t.dim).child(`· ${where}`)], `${AGENT_LABEL[a.agent]} in ${where} (${a.address}) · click to focus`)
          .cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); this.focusAgent(a); }));
      }
      if (x.running.length > 3) els.push(this.badge(`ag-${x.id}-more`, [div().child(`+${x.running.length - 3} agents`)]));
    } else if (x.running.length) {
      const top = x.running.find((a) => a.status === "blocked") || x.running.find((a) => a.status === "working") || x.running[0];
      els.push(this.badge(`ag-${x.id}`, [this.statusDot(top.status), div().child(plural(x.running.length, "agent"))]));
    }
    if (x.handoffs.length) {
      const h = x.handoffs[0];
      const card = v_flex().w(320).p(10).bg(t.popover).border(1).border_color(t.input).rounded(9).shadow_lg().gap(3)
        .child(h_flex().gap(6).items_center().text_size(12).font_weight(600).text_color(t.foreground)
          .child(this.handoffIcon()).child(`Open handoff · ${h.date ? dayMonth(dateMs(h.date)) : ""}`))
        .child(div().text_size(12).text_color(t.foreground).child(h.hook || h.slug || ""))
        .when(x.handoffs.length > 1, (el) => el.child(div().text_size(11).text_color(t.dim).child(`+${x.handoffs.length - 1} more`)))
        .child(div().text_size(11).text_color(t.dim).mt(3).child("Pick up starts a fresh agent on it"));
      const trig = this.badge(`ho-${x.id}`, [this.handoffIcon(), div().text_color(t.foreground)
        .child(x.handoffs.length > 1 ? `${x.handoffs.length} handoffs` : "Handoff")]);
      els.push(HoverCard.new(`hc-${x.id}`).trigger(trig).content(card));
    }
    if (x.soonest || x.waiting.length) {
      const c = x.soonest;
      const n = x.waiting.length;
      const tip = c ? `${plural(n, "conversation")} to wake · the next one is deleted ${dayMonth(c.expires_at * 1000)} (${c.title || "untitled"})`
        : `${plural(n, "conversation")} to wake · Codex keeps its sessions`;
      els.push(this.badge(`cv-${x.id}`, c ? [this.countdown(c.days_left),
        div().font_family(MONO).text_color(c.days_left <= 7 ? t.foreground : t.muted).child(`${c.days_left} d`),
        ...(c.days_left <= 7 ? [this.warnIcon(c.days_left <= 2)] : []),
        div().text_color(t.dim).child(`· ${n} conv.`)] : [div().child(`${n} conv. · kept`)], tip));
    }
    if (x.gitWarn.length && x.group !== "dormant") {
      const [path, w] = x.gitWarn[0];
      const more = x.gitWarn.length > 1 ? ` +${x.gitWarn.length - 1}` : "";
      els.push(this.badge(`gw-${x.id}`, [this.warnIcon(), div().font_family(MONO).child(w + more)],
        x.gitWarn.map(([pth, ww]) => `${tilde(pth)}: ${ww}`).join("\n")));
    }
    return els;
  }

  actions(x, where = "card") {
    const blocked = x.running.find((a) => a.status === "blocked");
    const main = blocked || x.running.find((a) => a.status === "working") || x.running[0];
    const btns = [];
    if (main) btns.push(this.button(`b-${x.id}-focus`, blocked ? "Answer agent" : "Focus agent", () => this.focusAgent(main), { primary: true }));
    else if (x.handoffs.length) btns.push(this.menuButton(`m-${where}-${x.id}-pick`, "Pick up", this.agentItems(x, (p, a, cx) => this.pickUp(p, a, cx)), { primary: true }));
    btns.push(this.button(`b-${x.id}-space`, "Open space", () => this.openSpace(x), { primary: !btns.length,
      tip: this.spaceOf(x) ? null : `New space in ${tilde(this.mainFolder(x) || "~")}` }));
    if (main && x.handoffs.length) btns.push(this.menuButton(`m-${where}-${x.id}-pick`, "Pick up", this.agentItems(x, (p, a, cx) => this.pickUp(p, a, cx))));
    btns.push(this.menuButton(`m-${where}-${x.id}-wake`, "Wake", this.wakeItems(x)));
    return h_flex().flex_wrap().gap(6).mt(10).children(btns);
  }

  cardShell(x, compact) {
    const p = this.p, t = p.t;
    const sel = this.selected === x.id;
    return v_flex().id(`card-${x.id}`).relative().flex_1().min_w(0).bg(t.background).border(1)
      .border_color(sel ? t.accent : t.border).rounded(12).pl(17).pr(14).py(compact ? 10 : 12).cursor_pointer()
      .hover((s) => s.border_color(sel ? t.accent : t.input))
      .on_click((_e, cx) => this.select(x.id, cx))
      .child(div().absolute().left(0).top(compact ? 10 : 12).bottom(compact ? 10 : 12).w(3).rounded_r(3).bg(p.kindColor(x.kind)))
      .child(h_flex().items_center().gap(6).text_size(11.5)
        .child(this.dot(p.kindColor(x.kind), 8))
        .child(div().text_color(t.muted).child(KIND_LABEL[kindGroup(x.kind)] || x.kind || "—"))
        .child(div().flex_1())
        .child(div().text_color(t.dim).child(when(x.last))));
  }

  hero(x) {
    const t = this.p.t;
    const people = (x.people || []).slice(0, 4);
    const initials = (n) => n.split(/[\s.-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
    const meta = h_flex().gap(6).items_center().mt(9).flex_wrap()
      .children((x.stack || []).slice(0, 5).map((s) => div().px(6).rounded(5).border(1).border_color(t.border)
        .text_size(11).font_family(MONO).text_color(t.muted).child(s)))
      .child(div().flex_1())
      .child(h_flex().children(people.map((n, i) => div().id(`pp-${x.id}-${i}`).w(20).h(20).rounded(10).ml(i ? -5 : 0)
        .bg(t.raised).border(2).border_color(t.background).flex().items_center().justify_center()
        .text_size(8.5).font_weight(600).text_color(t.muted).tooltip(n).child(initials(n)))));
    const status = this.statusRow(x, false);
    return this.cardShell(x, false)
      .child(div().text_size(16).font_weight(600).text_color(t.foreground).mt(3).truncate().child(x.name))
      .child(div().text_size(13).line_height(1.4).text_color(t.muted).mt(3).max_h(37).overflow_hidden().child(x.summary || ""))
      .child(meta)
      .when(status.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6).items_center().mt(10).pt(10).border_t(1)
        .border_color(t.border).children(status)))
      .child(div().flex_1())
      .child(this.actions(x));
  }

  compact(x) {
    const t = this.p.t;
    const status = this.statusRow(x, true);
    return this.cardShell(x, true)
      .child(div().text_size(14).font_weight(600).text_color(t.foreground).mt(2).truncate().child(x.name))
      .child(div().text_size(12.5).text_color(t.muted).mt(2).truncate().child(x.summary || ""))
      .when(status.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6).items_center().mt(8).children(status)));
  }

  grid(list, cols, make) {
    return v_flex().gap(12).children(chunk(list, cols).map((row, i) => {
      const r = h_flex().id(`row-${i}`).gap(12).items_stretch().children(row.map((x) => make(x)));
      for (let k = row.length; k < cols; k++) r.child(div().flex_1().min_w(0));
      return r;
    }));
  }

  section(key, label, sub, count, body) {
    const t = this.p.t;
    return v_flex().px(18).pt(16)
      .child(h_flex().gap(10).items_baseline().mb(10)
        .child(div().text_size(14).font_weight(600).text_color(t.foreground).child(label))
        .child(div().font_family(MONO).text_size(12).text_color(t.dim).child(String(count)))
        .when(!!sub, (el) => el.child(div().text_size(12).text_color(t.dim).child(sub))))
      .child(body);
  }

  dormantLine(list) {
    const p = this.p, t = p.t;
    const counts = KINDS.map((k) => [k, list.filter((x) => kindGroup(x.kind) === k).length]).filter(([, n]) => n);
    return h_flex().id("dormant").mx(18).mt(16).gap(12).items_center().px(14).py(10).rounded(12).border(1).border_dashed()
      .border_color(t.input).text_size(12.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.showDormant = true; cx.notify(); })
      .child(div().font_weight(600).text_color(t.foreground).child("Dormant"))
      .child(div().font_family(MONO).text_color(t.dim).child(String(list.length)))
      .child(div().child("no activity for 6 months or more"))
      .child(h_flex().gap(8).children(counts.map(([k, n]) => h_flex().gap(4).items_center().text_size(11.5).text_color(t.dim)
        .child(this.dot(p.kind[k], 7)).child(String(n)))))
      .child(div().flex_1()).child(div().text_color(t.muted).child("Show ▸"));
  }

  // ------------------------------------------------------------ drawer

  dsection(title, right, ...children) {
    const t = this.p.t;
    return v_flex().px(20).py(12).border_b(1).border_color(t.border)
      .child(h_flex().items_center().mb(6).text_size(12).text_color(t.muted)
        .child(div().font_weight(500).child(title)).child(div().flex_1())
        .when(!!right, (el) => el.child(div().text_color(t.dim).child(right))))
      .children(children);
  }

  reader(x, narrow) {
    const t = this.p.t, r = this.reading;
    const head = h_flex().gap(10).items_center().px(20).py(12).border_b(1).border_color(t.border).text_size(12.5)
      .child(div().id("rd-back").text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).whitespace_nowrap()
        .on_click((_e, cx) => { this.reading = null; cx.notify(); }).child(`← ${x.name}`))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().font_weight(600).text_color(t.foreground).child(r.title))
        .child(div().truncate().font_family(MONO).text_size(11).text_color(t.dim).child(tilde(r.path))))
      .when(!narrow, (el) => el.child(div().id("close").text_size(15).text_color(t.dim).cursor_pointer().px(4)
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.select(x.id, cx)).child("✕")));
    const text = r.text == null ? div().text_size(12).text_color(t.dim).child("Reading…")
      : TextView.markdown(`md-${r.path}`, r.text).raw_html(false).text_size(13);
    return v_flex().size_full().child(head)
      .child(v_flex().id(`rd-${r.path}`).flex_1().min_h(0).overflow_y_scrollbar().px(20).py(14).child(text).child(div().h(24)));
  }

  drawer(x, narrow) {
    const p = this.p, t = p.t;
    const kc = p.kindColor(x.kind);
    const row = (id, ...kids) => h_flex().id(id).gap(10).items_center().py(6).border_t(1).border_color(t.border).children(kids);
    const head = v_flex().relative().px(20).pt(16).pb(14).border_b(1).border_color(t.border)
      .child(div().absolute().left(0).top(16).bottom(14).w(4).rounded_r(3).bg(kc))
      .child(h_flex().gap(10).items_center().text_size(11.5)
        .when(narrow, (el) => el.child(div().id("back").text_size(12.5).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.select(x.id, cx)).child("← Back")))
        .child(this.dot(kc, 8)).child(div().text_color(t.muted).child(KIND_LABEL[kindGroup(x.kind)] || x.kind))
        .child(div().text_color(t.dim).child(`${x.status || ""} · last activity ${when(x.last)}`))
        .child(div().flex_1())
        .when(!narrow, (el) => el.child(div().id("close").text_size(15).text_color(t.dim).cursor_pointer().px(4)
          .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.select(x.id, cx)).child("✕"))))
      .child(div().text_size(22).font_weight(600).text_color(t.foreground).mt(2).child(x.name))
      .child(div().text_size(13).text_color(t.muted).mt(4).child(x.summary || ""))
      .when(!!x.details, (el) => el.child(div().text_size(12.5).text_color(t.dim).mt(6).child(x.details)))
      .when(!!x.activity_summary, (el) => el.child(div().text_size(12.5).text_color(t.dim).mt(4).child(x.activity_summary)))
      .child(this.actions(x, "drawer").child(this.menuButton(`m-drawer-${x.id}-start`, "Start agent", this.agentItems(x, (pp, a, cx) => this.startFresh(pp, a, cx)))));

    const sections = [head];
    if (x.running.length) {
      sections.push(this.dsection("Running agents", String(x.running.length), ...x.running.map((a) => row(`ra-${a.address}`,
        this.programIcon(a, 15),
        h_flex().flex_1().min_w(0).gap(6).items_center()
          .child(div().truncate().text_size(12.5).text_color(t.foreground).child(a.helper ? this.agentWhere(a) : `${a.space_name} · ${a.tab_name || a.tab_index}`))
          .child(div().font_family(MONO).text_size(11).text_color(t.dim).child(a.address)),
        this.badge(`rs-${a.address}`, [this.statusDot(a.status), div().child(`${STATUS_WORD[a.status] || a.status}${a.since ? " " + shortAgo(a.since) : ""}`)]),
        this.button(`rf-${a.address}`, "Focus", () => this.focusAgent(a))))));
    }
    if (x.handoffs.length) {
      sections.push(this.dsection(x.handoffs.length > 1 ? "Open handoffs" : "Open handoff", null, ...x.handoffs.map((h, i) =>
        v_flex().id(`hd-${i}`).mt(i ? 8 : 0).p(10).rounded(10).bg(t.background).border(1).border_color(t.border)
          .child(h_flex().gap(8).items_center()
            .child(this.handoffIcon(13))
            .child(div().flex_1().truncate().text_size(12.5).font_weight(600).text_color(t.foreground).child(h.slug || "handoff"))
            .child(div().text_size(11.5).text_color(t.dim).child(h.date ? dayMonth(dateMs(h.date)) : "")))
          .child(div().text_size(12.5).text_color(t.muted).mt(3).child(h.hook || ""))
          .child(h_flex().flex_wrap().gap(6).mt(10)
            .child(this.button(`hp-${i}-c`, "Pick up with Claude", (cx) => this.pickUp(x, "claude", cx, h.slug), { primary: true, icon: this.handoffIcon(12, t.solid_foreground) }))
            .child(this.button(`hp-${i}-x`, "with Codex", (cx) => this.pickUp(x, "codex", cx, h.slug)))
            .when(!!h.path, (el) => el.child(this.button(`hp-${i}-f`, "Read", (cx) => this.readFile(h.path, h.slug || "handoff", cx), { ghost: true })))))));
    }
    const keep = this.data?.live?.retention?.claude_days || 30;
    sections.push(this.dsection("Conversations", x.convs.length ? `Claude keeps them ${keep} days after last use` : null,
      ...(x.convs.length ? x.convs.slice(0, 30).map((c) => row(`cv-${c.agent}-${c.id}`,
        this.agentIcon(c.agent, 15),
        div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(c.title || "untitled"),
        div().w(78).text_size(11.5).text_color(t.dim).child(when(c.last_used * 1000)),
        div().w(58).text_size(11.5).font_family(MONO).text_color(t.dim).child(size(c.size)),
        h_flex().w(62).gap(5).items_center().children(c.days_left == null
          ? [div().text_size(11.5).text_color(t.dim).child("kept")]
          : [this.countdown(c.days_left), div().font_family(MONO).text_size(12).text_color(t.foreground).child(`${c.days_left} d`),
            ...(c.days_left <= 7 ? [this.warnIcon(c.days_left <= 2)] : [])])
          .id(`cvt-${c.id}`).tooltip(c.expires_at ? `deleted ${dayMonth(c.expires_at * 1000)} unless used again` : "Codex keeps its sessions"),
        c.running ? div().w(56).text_size(11.5).text_color(t.dim).child("running")
          : this.button(`wk-${c.id}`, "Wake", (cx) => this.wake(x, c, cx))))
        : [div().text_size(12).text_color(t.dim).child("No conversation kept for this project's folders.")])));
    const mainF = this.mainFolder(x);
    const nF = (x.folders || []).length;
    sections.push(this.dsection(nF > 1 ? `Folders · ${nF}` : "Folders", nF > 1 ? "Open space starts in the main one" : null, ...(x.folders || []).map((f, i) => {
      const full = expandHome(f.path).replace(/\/+$/, "");
      const g = x.L.git?.[full];
      const w = gitWarning(g);
      const gitLine = !f.git ? "not a repo" : !g ? "" : g.error ? "git: unreadable" : null;
      return row(`fd-${i}`,
        v_flex().flex_1().min_w(0)
          .child(h_flex().gap(6).items_center().min_w(0)
            .child(div().truncate().font_family(MONO).text_size(12).text_color(f.exists ? t.foreground : t.dim).child(tilde(f.path) + (f.exists ? "" : "  (missing)")))
            .when(nF > 1 && full === mainF, (el) => el.child(div().flex_none().px(5).rounded(4).border(1).border_color(t.input)
              .text_size(10.5).text_color(t.muted).child("main"))))
          .child(h_flex().gap(5).items_center().text_size(11.5).text_color(t.dim)
            .children(gitLine != null ? [div().child(gitLine)] : [
              div().child(`⎇ ${g.branch || "detached"}`),
              ...(w ? [div().child("·"), this.warnIcon(), div().text_color(t.foreground).child(w)] : [div().child("· clean")]),
              ...(g.has_remote === false ? [div().child("· no remote")] : [])])),
        div().text_size(11.5).text_color(t.dim).child(when(dateMs(f.last_activity))),
        f.exists ? this.button(`fo-${i}`, "Open", (cx) => this.act(cx, "Open", async () => {
          const s = this.spaceOf(x);
          if (s) run("tab.new", { space: s.id, folder: full });
          else run("space.new", { name: this.spaceName(x), folder: full, machine: "" });
        }), { ghost: true }) : div());
    })));
    const lessons = x.lessons || [];
    const extra = [...(x.people || []).map((n) => ["p", n]), ...(x.tags || []).map((n) => ["t", n])];
    if (lessons.length || extra.length) {
      sections.push(h_flex().px(20).py(12).gap(16).items_start().border_b(1).border_color(t.border)
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(12).font_weight(500).text_color(t.muted).mb(6).child("Lessons"))
          .children(lessons.length ? lessons.map((l, i) => div().id(`ls-${i}`).truncate().text_size(12).text_color(t.accent)
            .cursor_pointer().hover((s) => s.underline())
            .on_click((_e, cx) => this.readFile(l, l.split("/").pop(), cx)).child(l.split("/").pop()))
            : [div().text_size(12).text_color(t.dim).child("none")]))
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(12).font_weight(500).text_color(t.muted).mb(6).child("People & tags"))
          .child(h_flex().flex_wrap().gap(5).children(extra.length ? extra.map(([k, n]) => k === "p"
            ? this.badge(`pe-${n}`, [div().text_color(t.foreground).child(n)])
            : div().px(6).rounded(5).border(1).border_color(t.border).text_size(11).font_family(MONO).text_color(t.muted).child(n))
            : [div().text_size(12).text_color(t.dim).child("none")]))));
    }
    if (x.notes) sections.push(this.dsection("Notes", null, div().text_size(12.5).text_color(t.muted).child(String(x.notes))));
    const body = this.reading ? this.reader(x, narrow)
      : v_flex().id(`drawer-${x.id}`).size_full().overflow_y_scrollbar().children(sections).child(div().h(24));
    if (narrow) return body;
    return div().id("drawer").absolute().top(0).right(0).bottom(0).w(Math.min(560, this.width - 60)).bg(t.surface)
      .border_l(1).border_color(t.input).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(body);
  }

  // ------------------------------------------------------------ render

  render(cx) {
    this.p = palette();
    const t = this.p.t;
    const root = v_flex().id("root").size_full().relative().bg(t.surface).text_color(t.foreground)
      .track_focus(this.focus)
      .on_key_down((e, cx) => {
        if (e.keystroke?.key !== "escape") return;
        if (this.reading) { this.reading = null; cx.notify(); }
        else if (this.selected) { this.selected = null; cx.notify(); }
      })
      .on_size_change((sz, cx) => {
        const w = sz.width / (Number(settings()?.zoom) || 1);
        if (Math.abs(w - this.width) > 1) { this.width = w; cx.notify(); }
      });
    const narrow = this.width < WIDE;
    if (!this.data) {
      const msg = this.error === "not_configured"
        ? v_flex().gap(6).items_center().max_w(560)
          .child(div().text_size(14).font_weight(600).child("Set the ledger command"))
          .child(div().text_size(12.5).text_color(t.muted).child(`The projects pane reads its projects from a command named in ${this.config || "~/.config/herdr-projects/config.json"}.`))
          .child(div().text_size(12).font_family(MONO).text_color(t.dim).child('{"ledger": ["python3", "~/path/ledger.py", "projects", "--json"]}'))
        : this.error ? v_flex().gap(6).items_center().max_w(560).child(div().text_size(14).child("Couldn't read the projects"))
          .child(div().text_size(12).text_color(t.dim).child(this.error))
          : div().text_size(13).text_color(t.muted).child("Reading projects…");
      return root.child(this.topBar(narrow)).child(v_flex().flex_1().items_center().justify_center().child(msg));
    }
    const all = this.projects();
    const sel = this.selected ? all.find((x) => x.id === this.selected) : null;
    if (sel && narrow) return root.child(this.drawer(sel, true));

    const shown = all.filter((x) => this.matches(x));
    const filtering = !!(this.query || this.kind || this.status !== "any");
    const inner = this.width - 36;
    const heroCols = Math.max(1, Math.min(3, Math.floor((inner + 12) / (380 + 12))));
    const smallCols = Math.max(1, Math.min(4, Math.floor((inner + 12) / (270 + 12))));
    const body = v_flex().pb(24);
    body.child(this.filters(narrow, all));
    if (!filtering) {
      const tiles = this.tiles(all);
      if (narrow) {
        body.child(v_flex().gap(10).px(18).pt(14).child(h_flex().gap(10).child(tiles[0]).child(tiles[1]))
          .child(h_flex().gap(10).child(tiles[2]).child(tiles[3])));
      } else {
        const left = v_flex().gap(10).w(Math.min(580, inner * 0.42)).flex_none()
          .child(h_flex().gap(10).items_stretch().child(tiles[0]).child(tiles[1]))
          .child(h_flex().gap(10).items_stretch().child(tiles[2]).child(tiles[3]));
        body.child(h_flex().gap(14).items_stretch().px(18).pt(14).child(left).child(this.timeline(all)));
      }
    }
    if (this.flash) body.child(div().mx(18).mt(12).px(12).py(8).rounded(8).bg(alpha(this.p.crit, 0.12)).text_size(12.5).child(this.flash));
    for (const [key, label, sub] of GROUPS) {
      const list = shown.filter((x) => x.group === key);
      if (!list.length) continue;
      if (key === "dormant" && !this.showDormant && !filtering) { body.child(this.dormantLine(list)); continue; }
      const big = key === "now";
      body.child(this.section(key, label, sub, list.length,
        this.grid(list, big ? heroCols : smallCols, (x) => big ? this.hero(x) : this.compact(x))));
    }
    if (filtering && !shown.length) {
      body.child(v_flex().items_center().py(40).text_size(13).text_color(t.muted).child("No project matches.")
        .when(this.query.length >= 3 && this.hits == null, (el) => el.child(div().text_size(12).text_color(t.dim).child("searching folder summaries…"))));
    }
    if (this.data.live?.unmatched_conversations) {
      body.child(div().px(18).pt(16).text_size(11.5).text_color(t.dim)
        .child(`${plural(this.data.live.unmatched_conversations, "conversation")} ran outside every project folder (not shown).`));
    }
    root.child(this.topBar(narrow)).child(v_flex().id("scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
    if (sel) {
      root.child(div().id("veil").absolute().top(0).left(0).right(0).bottom(0).bg(this.p.dark ? "#00000066" : "#0000001c")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_scroll_wheel((_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.selected = null; this.reading = null; this.menu = null; cx.notify(); }));
      root.child(this.drawer(sel, false));
    }
    return root;
  }
}
