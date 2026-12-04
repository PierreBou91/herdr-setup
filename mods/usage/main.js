// Agent usage: what the coding agents (Claude Code, Codex) used, and what it
// would have cost at API list prices, on this machine and the ones it syncs.
// Data: `herdr-usage summary` (bin/herdr-usage), refreshed every 15 s while
// the window is visible. Every $ is an estimate, never a bill.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, Popup, Popover } from "gpui-base";
import { exec, home, checking, settings, agents, run, window as appWindow } from "herdr";
import { palette, modelColor, alpha, MIX_ORDER, MIX_LABEL } from "./palette.js";
import { ring, donut, donutHit, sparkline } from "./chart.js";

const RANGES = [["today", "Today"], ["7d", "7d"], ["30d", "30d"], ["90d", "90d"], ["all", "All"]];
const BY_TABS = ["agent", "model", "project", "space", "machine"];
const AGENT_LABEL = { claude: "Claude", codex: "Codex" };
const AGENT_APPS = { "claude-code": "claude", codex: "codex" };
const MONO = "Geist Mono";
const REFRESH_MS = 15000;
const WIDE = 760;

// ---------------------------------------------------------------- formatting

function group(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function usd(v) {
  if (v == null) return "—";
  const a = Math.abs(v);
  if (a >= 1000) return "$" + group(v);
  if (a >= 100) return "$" + v.toFixed(0);
  if (a >= 10) return "$" + v.toFixed(1);
  return "$" + v.toFixed(2);
}

function axisUsd(v) {
  return v >= 10 ? "$" + group(v) : "$" + (+v.toFixed(2)).toString();
}

function tok(n) {
  if (!n) return "0";
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 1 : 2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + "K";
  return String(n);
}

function pct(x, digits = 0) {
  return x == null || !isFinite(x) ? "—" : (x * 100).toFixed(digits) + "%";
}

function ago(ts) {
  if (!ts) return "never";
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 60) return `${Math.round(s)} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseBucket(b) {
  const [d, h] = b.split(" ");
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day, h ? Number(h.slice(0, 2)) : 0);
}

function bucketLabel(b, hourly, long = false) {
  const d = parseBucket(b);
  if (hourly) return `${String(d.getHours()).padStart(2, "0")}:00`;
  return long ? `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}` : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function resetLabel(ts) {
  if (!ts) return "";
  const d = new Date(ts * 1000), now = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === now.toDateString()) return hm;
  return `${DAYS[d.getDay()]} ${hm}`;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
  return 10 * e;
}

function tokensTotal(t) {
  return (t.input || 0) + (t.cache_read || 0) + (t.cache_w_short || 0) + (t.cache_w_long || 0) + (t.output || 0);
}

// ---------------------------------------------------------------- view

export default class Usage extends View {
  init(_props, cx) {
    this.range = localStorage.getItem("range") || "7d";
    this.mode = localStorage.getItem("mode") || "model";   // daily chart: by agent | model
    this.by = localStorage.getItem("by") || "model";
    this.filters = {};          // agent, model, project, machine
    this.data = null;
    this.error = null;
    this.loading = false;
    this.width = 1000;
    this.hoverBar = null;
    this.hoverMix = null;       // key of the hovered cost-mix part
    this.detail = null;         // { day } or { day?, session, name }
    this.detailData = null;
    this.menu = null;           // open filter menu: agent | machine | project
    this.showIdle = false;      // Live: agents idle for hours, folded by default
    this.extraColors = {};
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(REFRESH_MS, (cx) => {
      if (appWindow()?.visible === false) return;
      this.refresh(cx);
    });
  }

  liveTerminals() {
    return agents().filter((a) => a.app in AGENT_APPS).map((a) => a.address);
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    const args = this.currentArgs();
    const want = JSON.stringify(args);
    const live = this.liveTerminals();
    if (live.length) args.push("--live", live.join(","));
    cx.spawn(async (cx) => {
      try {
        const r = await exec(`${home()}/.local/bin/herdr-usage`, args, { timeout: 120000 });
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit code ${r.code}`);
        // Drop an answer to a question no longer asked (the range changed meanwhile).
        if (want === JSON.stringify(this.currentArgs())) { this.data = JSON.parse(r.stdout); this.error = null; }
        if (this.detail) await this.loadDetail();
      } catch (e) {
        this.error = String(e?.message || e);
      }
      this.loading = false;
      if (want !== JSON.stringify(this.currentArgs())) this.refresh(cx);
      cx.notify();
    });
  }

  detailArgs() {
    const d = this.detail;
    if (!d) return null;
    const args = ["summary", "--range", "all"];
    if (d.session) args.push("--session", d.session);
    else args.push("--day", d.day);
    const f = { ...this.filters };
    if (d.session && d.machine) f.machine = d.machine;
    for (const [k, v] of Object.entries(f)) if (v) args.push("--" + k, v);
    return args;
  }

  async loadDetail() {
    const args = this.detailArgs();
    if (!args) return;
    const want = JSON.stringify(args);
    const r = await exec(`${home()}/.local/bin/herdr-usage`, args, { timeout: 60000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || `exit code ${r.code}`);
    if (want === JSON.stringify(this.detailArgs())) this.detailData = JSON.parse(r.stdout);
  }

  openDetail(detail, cx) {
    this.detail = detail;
    this.detailData = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await this.loadDetail(); } catch (e) { this.error = String(e?.message || e); }
      cx.notify();
    });
  }

  currentArgs() {
    const args = ["summary", "--update", "--range", this.range];
    for (const [k, v] of Object.entries(this.filters)) if (v) args.push("--" + k, v);
    return args;
  }

  setRange(r, cx) {
    this.range = r; localStorage.setItem("range", r); this.hoverBar = null;
    this.refresh(cx); cx.notify();
  }

  setFilter(k, v, cx) {
    if (v == null || this.filters[k] === v) delete this.filters[k]; else this.filters[k] = v;
    this.hoverBar = null;
    this.menu = null;
    if (this.detail) this.openDetail(this.detail, cx);
    this.refresh(cx); cx.notify();
  }

  // ------------------------------------------------------------ pieces

  colorOf(kind, key, agent) {
    const p = this.p;
    if (kind === "agent") return p.agent[key] || p.t.muted;
    if (kind === "model") return modelColor(p, key, agent, this.extraColors);
    return p.t.muted;
  }

  card(id, title, right, ...children) {
    const t = this.p.t;
    const head = h_flex().items_center().gap(8).mb(10).text_size(12).text_color(t.muted)
      .child(div().font_weight(500).child(title));
    if (right) head.child(div().flex_1()).child(right);
    return v_flex().id(id).relative().bg(this.p.dark ? t.canvas : t.background).border(1).border_color(t.border)
      .rounded(10).px(14).py(12).min_w(0).child(head).children(children);
  }

  tabs(id, items, current, onPick) {
    const t = this.p.t;
    return h_flex().gap(2).children(items.map(([key, label]) =>
      div().id(`${id}-${key}`).px(8).py(2).rounded(5).text_size(12).cursor_pointer()
        .text_color(key === current ? t.foreground : t.muted)
        .when(key === current, (el) => el.bg(t.hover).font_weight(500))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => onPick(key, cx))
        .child(label)));
  }

  swatch(color, size = 9) {
    return div().w(size).h(size).rounded(2.5).bg(color).flex_none();
  }

  topBar() {
    const t = this.p.t, d = this.data;
    const seg = h_flex().bg(this.p.dark ? t.canvas : t.hover).rounded(7).p(2).children(RANGES.map(([k, label]) =>
      div().id(`range-${k}`).px(9).py(3).rounded(5).text_size(12).cursor_pointer()
        .text_color(k === this.range ? t.foreground : t.muted)
        .when(k === this.range, (el) => el.bg(t.raised).font_weight(500))
        .on_click((_e, cx) => this.setRange(k, cx))
        .child(label)));
    const chips = Object.entries(this.filters).filter(([, v]) => v).map(([k, v]) =>
      h_flex().id(`chip-${k}`).gap(6).items_center().px(8).py(3).rounded(7).border(1).border_color(t.border)
        .text_size(12).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.setFilter(k, null, cx))
        .child(div().text_color(t.muted).child(k))
        .child(div().text_color(t.foreground).font_weight(500).child(this.filterLabel(k, v)))
        .child(div().text_color(t.dim).child("×")));
    const menus = d ? ["agent", "machine", "project"].filter((k) => !this.filters[k]).map((k) => this.filterMenu(k)) : [];
    const synced = Object.entries(d?.meta?.synced || {}).map(([m, ts]) => `${m} synced ${ago(ts)}`);
    const fresh = this.error && d ? `refresh failed: ${this.error.split("\n").pop().slice(0, 120)}`
      : d ? [`updated ${ago(d.meta.updated_at)}`, ...synced].join(" · ") : this.error ? "" : "loading…";
    return h_flex().flex_wrap().items_center().gap(10).px(16).py(12).border_b(1).border_color(t.border)
      .child(div().text_size(14).font_weight(600).text_color(t.foreground).child("Agent usage"))
      .child(seg)
      .children(chips)
      .children(menus)
      .child(div().flex_1())
      .child(h_flex().items_center().gap(6).text_size(11.5).text_color(t.dim)
        .child(div().w(7).h(7).rounded(4).bg(this.error ? t.blocked : t.done)
          .when(this.loading, (el) => el.loop("opacity", { from: 0.3, to: 1, period: 900 })))
        .child(fresh));
  }

  filterMenu(k) {
    const t = this.p.t;
    const options = (this.data.by[k] || []).map((g) => [g.key, g.label, g.cost]);
    const open = this.menu === k;
    const trigger = h_flex().id(`menu-${k}`).gap(6).items_center().px(8).py(3).rounded(7).border(1)
      .border_color(open ? t.input : t.border).text_size(12).cursor_pointer().hover((s) => s.bg(t.hover))
      .child(div().text_color(t.muted).child(k[0].toUpperCase() + k.slice(1)))
      .child(div().text_color(t.foreground).font_weight(500).child("All"))
      .child(div().text_color(t.dim).text_size(10).child("▾"));
    const list = v_flex().min_w(200).max_h(320).p(4).bg(t.popover).border(1).border_color(t.border).rounded(8).shadow_lg()
      .id(`menu-list-${k}`).overflow_y_scroll()
      .children(options.map(([key, label, cost]) =>
        h_flex().id(`opt-${k}-${key}`).gap(10).items_center().px(8).py(5).rounded(5).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.setFilter(k, key, cx))
          .when(k !== "project", (el) => el.child(this.swatch(k === "agent" ? this.colorOf("agent", key) : t.muted)))
          .child(div().flex_1().text_size(12.5).text_color(t.foreground).truncate().child(label || "—"))
          .child(div().font_family(MONO).text_size(11.5).text_color(t.dim).child(usd(cost)))));
    return Popover.new(`pop-${k}`).trigger(trigger).content(list).open(open)
      .on_open_change((o, cx) => { this.menu = o ? k : this.menu === k ? null : this.menu; cx.notify(); });
  }

  filterLabel(k, v) {
    if (k === "agent") return AGENT_LABEL[v] || v;
    if (k === "model") return this.data?.by?.model?.find((m) => m.key === v)?.label || v;
    return v;
  }

  tile(id, label, value, sub, extra) {
    const t = this.p.t;
    return this.card(id, label, null,
      div().text_size(24).font_weight(600).text_color(t.foreground).child(value),
      div().text_size(11.5).text_color(t.dim).mt(2).child(sub),
      ...(extra ? [extra] : [])).flex_1().min_w(130);
  }

  tiles(wide) {
    const p = this.p, t = p.t, d = this.data, tot = d.totals;
    const tk = tot.tokens;
    const allIn = tk.input + tk.cache_read + tk.cache_w_short + tk.cache_w_long;
    const rangeName = { today: "today", "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days", all: "all time", day: "that day" }[d.range];
    const agents = d.by.agent;
    const hero = this.card("hero", `API-equivalent, ${rangeName}`, null,
      h_flex().items_end().justify_between().gap(12)
        .child(div().text_size(wide ? 40 : 34).font_weight(600).text_color(t.foreground).line_height(1.05).child(usd(tot.cost)))
        .child(sparkline(wide ? 150 : 120, 40, d.series.map((s) => s.cost), t.accent,
          { area: alpha(t.accent, 0.14), ring: p.dark ? t.canvas : t.background })),
      div().text_size(11.5).text_color(t.dim).mt(4).child("estimate at API list prices · not a bill"),
      h_flex().gap(12).mt(8).text_size(11.5).text_color(t.muted).children(agents.map((a) =>
        h_flex().gap(5).items_center().child(this.swatch(this.colorOf("agent", a.key))).child(`${a.label} ${usd(a.cost)}`))),
    ).flex_grow(1.6).min_w(wide ? 300 : 0);
    const month = d.month, ratio = month.cost / month.plan;
    const planMark = Math.min(1, 1 / Math.max(ratio, 1));
    const meter = v_flex().mt(8)
      .child(div().relative().h(6).rounded(3).bg(alpha(p.agent.claude, 0.3))
        .child(div().absolute().left(0).top(0).h(6).rounded(3).bg(p.agent.claude).w(`${Math.min(1, ratio) * 100}%`)
          .transition("width", 400))
        .when(ratio > 1, (el) => el.child(div().absolute().top(-2).h(10).w(2).bg(t.foreground).left(`${planMark * 100}%`))));
    const tiles = [
      this.tile("tokens", "Tokens", tok(tokensTotal(tk)), `${tok(tk.output)} output · ${tok(tk.cache_read)} cache read`),
      this.tile("hit", "Cache hit", pct(allIn ? tk.cache_read / allIn : null, 1), "cache read ÷ all input"),
      this.tile("subs", "Subagents", pct(tot.cost ? tot.cost_sub / tot.cost : null), "of spend · helpers folded in"),
      this.tile("ultra", `Ultra value · ${MONTHS[new Date().getMonth()]}`, usd(month.cost),
        ratio >= 1 ? `${ratio.toFixed(1)}× the $${month.plan} plan` : `${pct(ratio)} of the $${month.plan} plan`, meter),
    ];
    if (wide) return h_flex().gap(12).items_stretch().child(hero).children(tiles);
    return v_flex().gap(12).child(hero)
      .child(h_flex().gap(12).child(tiles[0]).child(tiles[1]))
      .child(h_flex().gap(12).child(tiles[2]).child(tiles[3]));
  }

  // ------------------------------------------------------------ daily chart

  seriesKeys() {
    const d = this.data;
    if (this.mode === "agent") return d.by.agent.map((a) => ({ key: a.key, label: a.label, color: this.colorOf("agent", a.key) }));
    return d.by.model.map((m) => ({ key: m.key, label: m.label, color: this.colorOf("model", m.key, m.agent) }));
  }

  daily(plotWidth) {
    const p = this.p, t = p.t, d = this.data;
    const hourly = d.bucket === "hour";
    const series = d.series;
    const keys = this.seriesKeys();
    const field = this.mode === "agent" ? "agents" : "models";
    const H = 200;
    const max = niceMax(Math.max(...series.map((s) => s.cost), 0.01));
    const n = Math.max(1, series.length);
    const axisW = 44;
    const slot = Math.max(2, (plotWidth - axisW) / n);
    const bw = Math.max(2, Math.min(24, Math.floor(slot * 0.68)));
    const gap = bw >= 8 ? 2 : bw >= 4 ? 1 : 0;

    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) =>
      div().absolute().left(0).right(0).h(1).top(Math.round(H - f * H)).bg(f === 0 ? alpha(t.foreground, 0.18) : alpha(t.foreground, 0.06)));
    const axis = v_flex().w(axisW).h(H).relative().children([0, 0.25, 0.5, 0.75, 1].map((f) =>
      div().absolute().right(6).top(Math.round(H - f * H) - 7).text_size(10.5).font_family(MONO).text_color(t.dim)
        .child(f === 0 ? "$0" : axisUsd(max * f))));

    const cols = series.map((s, i) => {
      const segs = keys.map((k) => ({ ...k, v: s[field][k.key] || 0 })).filter((k) => k.v > 0);
      const totalPx = (s.cost / max) * H;
      const stack = v_flex().w(bw).flex_none().gap(gap).justify_end();
      const shown = segs.slice().reverse();  // biggest at the bottom
      shown.forEach((k, j) => {
        const h = Math.max(1, (k.v / max) * H - (j < shown.length - 1 ? gap : 0));
        let seg = div().w(bw).h(h).bg(k.color);
        if (j === 0) seg = seg.rounded_t(Math.min(4, bw / 2));
        stack.child(seg);
      });
      const hovered = this.hoverBar === i;
      const col = v_flex().id(`col-${i}`).flex_1().h(H).items_center().justify_end().rounded(4)
        .when(hovered, (el) => el.bg(t.hover))
        .on_hover((h, cx) => {
          const next = h ? i : this.hoverBar === i ? null : this.hoverBar;
          if (next !== this.hoverBar) { this.hoverBar = next; cx.notify(); }
        })
        .when(s.responses > 0, (el) => el.cursor_pointer().on_click((_e, cx) =>
          this.openDetail({ day: s.bucket.split(" ")[0] }, cx)))
        .child(totalPx > 0 ? stack.h(Math.min(H, totalPx + gap * shown.length)) : div());
      return col;
    });

    // The hover card: one Popup that is always in the tree (so hovering never
    // reshapes the columns), pinned beside the hovered bar on the side away
    // from the pointer, so the card never covers the bar being hovered.
    const colsW = this.colsW || plotWidth - axisW;
    const slotPx = colsW / n;
    const hb = this.hoverBar != null && this.hoverBar < n ? this.hoverBar : null;
    const right = hb != null && hb >= n / 2;
    const tipX = hb == null ? 0 : right ? Math.max(0, hb * slotPx - 6) : Math.min(colsW - 1, (hb + 1) * slotPx + 6);
    const tip = Popup.new("day-tip", div().size_full()).absolute().top(0).left(tipX).w(1).h(1)
      .anchor(right ? "top_right" : "top_left")
      .when(hb != null, (el) => el.content(this.dayCard(series[hb], keys, field, hourly)));

    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((plotWidth - axisW) / 64))));
    const labels = h_flex().ml(axisW).children(series.map((s, i) =>
      div().flex_1().h(16).relative().child((n - 1 - i) % every === 0
        ? div().absolute().top(2).left(0).right(0).flex().justify_center().text_size(10.5).text_color(t.dim).whitespace_nowrap()
          .child(bucketLabel(s.bucket, hourly)) : div())));

    const legend = h_flex().flex_wrap().gap_x(12).gap_y(4).mt(8).text_size(11.5).text_color(t.muted).children(keys.map((k) =>
      h_flex().gap(5).items_center().child(this.swatch(k.color)).child(k.label)));

    const plot = h_flex().h(H).relative()
      .child(axis)
      .child(h_flex().id("cols").flex_1().h(H).relative().children(grid).children(cols).child(tip)
        .on_size_change((size, cx) => {
          const w = size.width / (Number(settings()?.zoom) || 1);
          if (Math.abs(w - (this.colsW || 0)) > 1) { this.colsW = w; cx.notify(); }
        }));
    const tabs = this.tabs("mode", [["agent", "by agent"], ["model", "by model"]], this.mode, (k, cx) => {
      this.mode = k; localStorage.setItem("mode", k); cx.notify();
    });
    return this.card("daily", hourly ? "Hourly cost" : "Daily cost", tabs, plot, labels, legend);
  }

  dayCard(s, keys, field, hourly) {
    const p = this.p, t = p.t;
    const row = (sw, label, value, muted = false) => h_flex().gap(8).items_center().text_size(12)
      .child(sw || div().w(0))
      .child(div().flex_1().text_color(muted ? t.muted : t.foreground).child(label))
      .child(div().font_family(MONO).text_color(t.foreground).child(value));
    const tk = s.tokens, parts = s.parts;
    return v_flex().w(270).gap(4).p(12).bg(t.popover).border(1).border_color(t.border).rounded(9).shadow_lg()
      .child(h_flex().mb(4).text_size(12.5).font_weight(600).text_color(t.foreground)
        .child(div().flex_1().child(bucketLabel(s.bucket, hourly, true))).child(usd(s.cost)))
      .children(keys.filter((k) => (s[field][k.key] || 0) > 0).map((k) => row(this.swatch(k.color), k.label, usd(s[field][k.key]))))
      .child(div().h(1).bg(t.border).my(4))
      .child(row(this.swatch(p.mix.cache_read), `cache read ${tok(tk.cache_read)}`, usd(parts.cache_read), true))
      .child(row(this.swatch(p.mix.cache_w_long), `cache write 1h ${tok(tk.cache_w_long)} · 5m ${tok(tk.cache_w_short)}`,
        usd(parts.cache_w_long + parts.cache_w_short), true))
      .child(row(this.swatch(p.mix.output), `output ${tok(tk.output)}`, usd(parts.output), true))
      .child(row(this.swatch(p.mix.input), `input ${tok(tk.input)}`, usd(parts.input), true))
      .child(div().mt(4).text_size(11).text_color(t.dim).child(`${s.responses.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")} responses · click for the day's sessions`));
  }

  // ------------------------------------------------------------ limits

  limits(wide) {
    const p = this.p, t = p.t, d = this.data;
    const get = (agent, win) => d.limits.find((l) => l.agent === agent && l.window === win);
    const items = [["claude", "5h", "Claude 5h"], ["claude", "7d", "Claude week"], ["codex", "5h", "Codex 5h"], ["codex", "7d", "Codex week"]];
    const size = wide ? 84 : 62;
    const cells = items.map(([agent, win, label]) => {
      const l = get(agent, win);
      const stale = l && l.resets_at && l.resets_at < Date.now() / 1000;
      const used = l && !stale ? l.used : null;
      const high = used != null && used >= 80;
      const col = high ? p.warn : p.agent[agent];
      const inner = v_flex().absolute().top(0).left(0).size_full().items_center().justify_center()
        .child(div().text_size(wide ? 17 : 14).font_weight(600).text_color(used == null ? t.dim : t.foreground)
          .child(used == null ? (stale ? "0%" : "—") : `${Math.round(used)}%`))
        .when(high, (el) => el.child(div().text_size(10).text_color(t.foreground).child("▲ high")));
      const sub = stale ? "reset since" : l?.resets_at ? `↻ ${resetLabel(l.resets_at)}` : agent === "claude" ? "not reported" : "no data yet";
      return v_flex().items_center().gap(3).flex_1().min_w(0)
        .child(div().relative().child(ring(size, (used || 0) / 100, col, alpha(t.foreground, 0.08), wide ? 7 : 6)).child(inner))
        .child(div().text_size(12).font_weight(500).text_color(t.foreground).whitespace_nowrap().child(label))
        .child(div().text_size(11).text_color(t.dim).whitespace_nowrap().child(sub));
    });
    const claudeSeen = d.limits.filter((l) => l.agent === "claude").map((l) => l.seen_at).sort().pop();
    const right = div().text_size(11.5).text_color(t.dim).child(claudeSeen ? `Claude ${ago(claudeSeen)}` : "");
    const body = wide
      ? v_flex().gap(16).child(h_flex().gap(8).child(cells[0]).child(cells[1])).child(h_flex().gap(8).child(cells[2]).child(cells[3]))
      : h_flex().gap(4).children(cells);
    return this.card("limits", "Limits", right, body);
  }

  // ------------------------------------------------------------ live

  liveCard(wide) {
    const p = this.p, t = p.t, live = this.data.live || {};
    const list = agents().filter((a) => a.app in AGENT_APPS);
    const helperOf = new Set();
    for (const a of list) for (const h of live[a.address]?.helpers || []) helperOf.add(h.terminal);
    const now = Date.now() / 1000;
    const busy = (a) => a.status === "working" || a.status === "blocked";
    const all = list.filter((a) => !helperOf.has(a.address));
    all.sort((x, y) => (busy(y) - busy(x)) || ((live[y.address]?.last || 0) - (live[x.address]?.last || 0)));
    const recent = (a) => busy(a) || a.focused || (live[a.address]?.last || 0) > now - 6 * 3600;
    const folded = all.filter((a) => !recent(a));
    const rows = this.showIdle ? all : all.filter(recent);
    const statusColor = { working: t.working, blocked: t.blocked, done: t.done, idle: t.idle };
    const els = [];
    rows.forEach((a, i) => {
      const l = live[a.address];
      const agent = AGENT_APPS[a.app];
      const model = l?.model;
      const mcolor = model ? this.colorOf("model", model, agent) : this.colorOf("agent", agent);
      const idle = l?.last ? now - l.last : null;
      const burn = a.status === "working" || (idle != null && idle < 600)
        ? (l?.burn10 ? `+${usd(l.burn10)}/10m` : "+$0")
        : idle != null ? `idle ${idle < 3600 ? Math.round(idle / 60) + "m" : idle < 86400 ? Math.round(idle / 3600) + "h" : Math.round(idle / 86400) + "d"}` : "";
      const name = `${a.space_name}${a.tab_name && !/^\d+$/.test(a.tab_name) ? " · " + a.tab_name : ""}`;
      let cache = null;
      if (l?.cache) {
        const left = l.cache.expires_at - now;
        cache = left > 0
          ? { text: `warm ${left >= 3600 ? Math.round(left / 3600) + "h" : Math.max(1, Math.round(left / 60)) + "m"}`, cold: false }
          : { text: `cold${l.cache.rewarm != null ? " · rewarm ~" + usd(l.cache.rewarm) : ""}`, cold: true };
      }
      const badge = cache ? h_flex().gap(4).items_center().px(6).py(1).rounded(9).bg(t.hover).text_size(11)
        .text_color(cache.cold ? t.foreground : t.muted)
        .when(cache.cold, (el) => el.child(div().text_color(p.warn).child("◆")))
        .child(cache.text) : div();
      const ctx = l?.ctx != null ? v_flex().gap(2)
        .child(div().relative().h(5).rounded(3).bg(alpha(t.foreground, 0.08))
          .child(div().absolute().left(0).top(0).h(5).rounded(3).w(`${Math.min(1, l.ctx) * 100}%`)
            .bg(l.ctx >= 0.85 ? p.warn : t.muted)))
        .child(div().text_size(10.5).text_color(t.dim).child(`ctx ${Math.round(l.ctx * 100)}%`)) : div();
      const dot = div().w(8).h(8).rounded(4).flex_none().bg(statusColor[a.status] || t.idle)
        .when(a.status === "working", (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1400 }));
      const row = wide
        ? h_flex().id(`live-${i}`).gap(10).items_center().px(6).py(5).rounded(6).cursor_pointer()
          .hover((s) => s.bg(t.hover)).when(a.focused, (el) => el.bg(t.hover))
          .on_click((_e, cx) => run("agent.focus", { terminal: a.address }))
          .tooltip(l ? `${l.responses.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")} responses in this session · click to focus` : "no usage recorded for this terminal yet")
          .child(h_flex().flex_1().min_w(0).gap(8).items_center().child(dot)
            .child(div().truncate().text_size(12.5).text_color(t.foreground).child(name))
            .child(div().text_size(11).font_family(MONO).text_color(t.dim).child(a.address)))
          .child(h_flex().w(120).gap(5).items_center().text_size(12).text_color(t.muted)
            .child(this.swatch(mcolor)).child(div().truncate().child(l?.model_label || AGENT_LABEL[agent])))
          .child(div().w(64).text_right().font_family(MONO).text_size(12).text_color(t.foreground).child(l ? usd(l.cost) : "—"))
          .child(l && l.spark.some((v) => v > 0) ? sparkline(90, 22, l.spark, mcolor, { area: alpha(mcolor, 0.14), dot: false }) : div().w(90))
          .child(div().w(84).text_right().font_family(MONO).text_size(11.5).text_color(t.dim).child(burn))
          .child(div().w(80).child(ctx))
          .child(h_flex().w(150).child(badge))
        : h_flex().id(`live-${i}`).gap(8).items_center().px(6).py(5).rounded(6).cursor_pointer()
          .hover((s) => s.bg(t.hover)).when(a.focused, (el) => el.bg(t.hover))
          .on_click((_e, cx) => run("agent.focus", { terminal: a.address }))
          .child(dot)
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().text_size(12.5).text_color(t.foreground).child(name))
            .child(h_flex().gap(5).items_center().text_size(11).text_color(t.muted).child(this.swatch(mcolor, 8))
              .child(div().truncate().child(`${l?.model_label || AGENT_LABEL[agent]}${l?.ctx != null ? ` · ctx ${Math.round(l.ctx * 100)}%` : ""}${cache ? " · " + cache.text : ""}`))))
          .child(l && l.spark.some((v) => v > 0) ? sparkline(54, 22, l.spark, mcolor, { dot: false }) : div().w(54))
          .child(v_flex().items_end().w(64)
            .child(div().font_family(MONO).text_size(12).text_color(t.foreground).child(l ? usd(l.cost) : "—"))
            .child(div().text_size(10.5).text_color(t.dim).child(burn)));
      els.push(row);
      if (l?.helpers?.length) {
        els.push(h_flex().gap(10).items_center().pl(26).py(2).text_size(12).text_color(t.dim)
          .child(div().flex_1().child(`└ ${l.helpers.length} helper${l.helpers.length > 1 ? "s" : ""}`))
          .child(div().w(64).text_right().font_family(MONO).child(usd(l.helpers_cost)))
          .when(wide, (el) => el.child(div().w(90 + 84 + 80 + 150 + 30))));
      }
    });
    if (folded.length) {
      const cost = folded.reduce((x, a) => x + (live[a.address]?.cost || 0), 0);
      els.push(h_flex().id("live-idle").gap(10).items_center().px(6).py(4).rounded(6).cursor_pointer()
        .hover((st) => st.bg(t.hover)).text_size(12).text_color(t.dim)
        .on_click((_e, cx) => { this.showIdle = !this.showIdle; cx.notify(); })
        .child(div().flex_1().child(this.showIdle ? "▴ hide agents idle for more than 6 h"
          : `▾ ${folded.length} more agent${folded.length > 1 ? "s" : ""}, idle for more than 6 h`))
        .child(div().font_family(MONO).child(this.showIdle ? "" : usd(cost))));
    }
    const hint = wide ? "session cost · last hour · per 10 min · context · prompt cache — click to focus" : "";
    return this.card("live", "Live", div().text_size(11.5).text_color(t.dim).child(hint),
      all.length ? v_flex().gap(1).children(els) : div().text_size(12).text_color(t.dim).child("No coding agent is running in Herdr."));
  }

  // ------------------------------------------------------------ drill-down

  detailCard(wide) {
    const p = this.p, t = p.t, d = this.detail, dd = this.detailData;
    const close = div().id("detail-close").px(8).py(2).rounded(5).cursor_pointer().text_size(12).text_color(t.muted)
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.detail = null; this.detailData = null; cx.notify(); }).child("Close ×");
    const back = d.session && d.day ? div().id("detail-back").px(8).py(2).rounded(5).cursor_pointer().text_size(12).text_color(t.muted)
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.openDetail({ day: d.day }, cx)).child("‹ Back to the day") : null;
    const right = h_flex().gap(4).when(!!back, (el) => el.child(back)).child(close);
    const dayDate = d.day ? parseBucket(d.day) : null;
    const dayName = dayDate ? `${DAYS[dayDate.getDay()]} ${dayDate.getDate()} ${MONTHS[dayDate.getMonth()]}` : "";
    if (!dd) return this.card("detail", d.session ? d.name || "Session" : dayName, right, div().text_size(12).text_color(t.dim).child("Loading…"));
    const models = Object.fromEntries(dd.by.model.map((m) => [m.key, m]));
    if (!d.session) {
      const rows = dd.sessions;
      const title = `${dayName} · ${usd(dd.totals.cost)} · ${rows.length} session${rows.length === 1 ? "" : "s"}`;
      return this.card("detail", title, right, v_flex().gap(2).children(rows.map((s, i) => {
        const name = this.sessionName(s);
        const a = new Date(s.first * 1000), b = new Date(s.last * 1000);
        const hm = (x) => `${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`;
        return h_flex().id(`dsess-${i}`).gap(10).items_center().py(4).px(4).rounded(5).cursor_pointer()
          .hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => this.openDetail({ day: d.day, session: s.session, machine: s.machine, name }, cx))
          .child(h_flex().flex_1().min_w(0).gap(6).items_center()
            .child(div().truncate().text_size(12.5).text_color(t.foreground).child(name))
            .child(div().text_size(11).text_color(t.dim).whitespace_nowrap()
              .child([s.project !== name ? s.project : "", s.subagents ? `${s.subagents} subagents` : "", s.machine !== dd.meta.local ? s.machine : ""].filter(Boolean).join(" · "))))
          .when(wide, (el) => el.child(div().w(100).text_size(12).text_color(t.dim).child(`${hm(a)}–${hm(b)}`))
            .child(div().w(90).text_right().text_size(12).text_color(t.dim).child(`${s.responses.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")} resp.`)))
          .child(h_flex().w(wide ? 110 : 90).gap(6).items_center().text_size(12).text_color(t.muted)
            .child(this.swatch(this.colorOf("model", s.model, s.agent))).child(div().truncate().child(models[s.model]?.label || s.model)))
          .child(div().w(64).text_right().font_family(MONO).text_size(12).text_color(t.foreground).child(usd(s.cost)));
      })));
    }
    // One session: its responses, newest first.
    const resp = dd.responses || [];
    const head = h_flex().gap(10).px(4).pb(4).text_size(11).text_color(t.dim)
      .child(div().w(84).child("time")).child(div().w(110).child("model"))
      .child(div().flex_1().text_right().child("cache read")).child(div().w(78).text_right().child("cache write"))
      .child(div().w(64).text_right().child("output")).child(div().w(64).text_right().child("cost"));
    const shown = resp.slice(0, 120);
    const title = `${d.name || "Session"} · ${usd(dd.totals.cost)} · ${dd.totals.responses.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")} responses`;
    return this.card("detail", title, right, head, v_flex().children(shown.map((r) => {
      const dt = new Date(r.ts * 1000);
      const when = `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
      return h_flex().gap(10).px(4).py(2).text_size(12).text_color(t.muted)
        .child(div().w(84).child(when))
        .child(h_flex().w(110).gap(6).items_center().child(this.swatch(this.colorOf("model", r.model)))
          .child(div().truncate().child((models[r.model]?.label || r.model) + (r.sub ? " ·sub" : ""))))
        .child(div().flex_1().text_right().font_family(MONO).child(tok(r.cache_read)))
        .child(div().w(78).text_right().font_family(MONO).child(tok(r.cache_w_short + r.cache_w_long)))
        .child(div().w(64).text_right().font_family(MONO).child(tok(r.output)))
        .child(div().w(64).text_right().font_family(MONO).text_color(t.foreground).child(r.cost == null ? "unpriced" : usd(r.cost)));
    })), resp.length > shown.length ? div().mt(4).text_size(11).text_color(t.dim).child(`newest ${shown.length} of ${resp.length} shown`) : div());
  }

  sessionName(s) {
    const w = s.where;
    const tab = w?.tab && !/^\d+$/.test(w.tab) ? " · " + w.tab : "";
    return w?.space ? `${w.space}${tab}` : s.project;
  }

  // ------------------------------------------------------------ by / mix

  byCard() {
    const p = this.p, t = p.t, d = this.data;
    const rows = (d.by[this.by] || []).slice(0, 8);
    const max = Math.max(...rows.map((r) => r.cost), 0.0001);
    const total = d.totals.cost || 1;
    const filterKey = { agent: "agent", model: "model", project: "project", machine: "machine" }[this.by];
    const body = v_flex().gap(2).children(rows.map((r, i) => {
      const color = this.by === "agent" ? this.colorOf("agent", r.key)
        : this.by === "model" ? this.colorOf("model", r.key, r.agent) : t.muted;
      const main = Math.max(0, r.cost - (r.cost_sub || 0)), sub = r.cost_sub || 0;
      const bar = h_flex().flex_1().h(12).gap(2).items_center()
        .child(main > 0 ? div().h(12).rounded_l(2).when(sub <= 0, (e) => e.rounded_r(4)).bg(color).w(`${(main / max) * 100}%`) : div())
        .child(sub > 0 ? div().h(12).rounded_r(4).when(main <= 0, (e) => e.rounded_l(2)).bg(alpha(color, 0.5)).w(`${(sub / max) * 100}%`) : div());
      return h_flex().id(`by-${i}`).gap(10).items_center().py(4).px(4).rounded(5)
        .when(!!filterKey, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.setFilter(filterKey, this.by === "machine" ? r.key : r.key, cx)))
        .tooltip(`${r.label}: ${usd(r.cost)} (main ${usd(main)} · subagents ${usd(sub)}) · ${r.responses.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")} responses`)
        .child(h_flex().w(140).gap(6).items_center().child(this.swatch(color)).child(div().truncate().text_size(12.5).text_color(t.foreground).child(r.label || "—")))
        .child(h_flex().flex_1().child(bar))
        .child(div().w(70).text_right().font_family(MONO).text_size(12).text_color(t.foreground).child(usd(r.cost)))
        .child(div().w(42).text_right().text_size(11.5).text_color(t.dim).child(pct(r.cost / total, r.cost / total < 0.1 ? 1 : 0)));
    }));
    const legend = h_flex().gap(12).mt(6).text_size(11.5).text_color(t.muted)
      .child(h_flex().gap(5).items_center().child(this.swatch(t.muted)).child("main agent"))
      .child(h_flex().gap(5).items_center().child(this.swatch(alpha(t.muted, 0.5))).child("subagents & helpers"));
    const tabs = this.tabs("by", BY_TABS.map((k) => [k, k]), this.by, (k, cx) => {
      this.by = k; localStorage.setItem("by", k); cx.notify();
    });
    return this.card("by", "By", tabs, body, legend).flex_1();
  }

  mixCard(wide) {
    const p = this.p, t = p.t, d = this.data;
    const parts = MIX_ORDER.map((k) => ({ key: k, value: d.totals.parts[k] || 0, color: p.mix[k],
      tokens: k === "other" ? d.totals.tokens.web_search : d.totals.tokens[k] }))
      .filter((x) => x.value > 0 || ["cache_read", "output", "input"].includes(x.key));
    const total = parts.reduce((s, x) => s + x.value, 0) || 1;
    const size = wide ? 150 : 124;
    const hov = parts.findIndex((x) => x.key === this.hoverMix);
    const centre = v_flex().absolute().top(0).left(0).size_full().items_center().justify_center()
      .child(div().text_size(16).font_weight(600).text_color(t.foreground).child(hov >= 0 ? usd(parts[hov].value) : usd(d.totals.cost)))
      .child(div().text_size(10.5).text_color(t.dim).child(hov >= 0 ? MIX_LABEL[parts[hov].key] : "total"));
    const chart = div().id("mix-donut").relative().w(size).h(size).flex_none()
      .on_mouse_move((e, cx) => {
        const i = donutHit(size, parts, e.local_position.x, e.local_position.y);
        const key = i >= 0 ? parts[i].key : null;
        if (key !== this.hoverMix) { this.hoverMix = key; cx.notify(); }
      })
      .on_hover((h, cx) => { if (!h && this.hoverMix != null) { this.hoverMix = null; cx.notify(); } })
      .child(donut(size, parts.map((x, i) => ({ value: x.value, color: hov >= 0 && hov !== i ? alpha(x.color, 0.35) : x.color }))))
      .child(centre);
    const legend = v_flex().flex_1().gap(5).min_w(0).children(parts.map((x, i) =>
      h_flex().id(`mix-${x.key}`).gap(7).items_center().text_size(12).px(4).rounded(4)
        .when(hov === i, (el) => el.bg(t.hover))
        .on_hover((h, cx) => {
          const key = h ? x.key : this.hoverMix === x.key ? null : this.hoverMix;
          if (key !== this.hoverMix) { this.hoverMix = key; cx.notify(); }
        })
        .child(this.swatch(x.color))
        .child(div().flex_1().text_color(t.foreground).truncate().child(MIX_LABEL[x.key]))
        .child(div().font_family(MONO).text_size(11.5).text_color(t.dim).child(x.key === "other" ? `${x.tokens}` : tok(x.tokens)))
        .child(div().w(48).text_right().font_family(MONO).text_color(t.foreground).child(pct(x.value / total, x.value / total < 0.1 ? 1 : 0)))));
    return this.card("mix", "Cost mix", null, h_flex().gap(16).items_center().child(chart).child(legend))
      .when(wide, (el) => el.w(430).flex_none());
  }

  // ------------------------------------------------------------ activity / sessions

  heatCard(wide) {
    const p = this.p, t = p.t, d = this.data;
    const weeks = wide ? 26 : 17, cell = wide ? 14 : 12, gap = 3;
    const byDay = new Map(d.heat.map((h) => [h.day, h]));
    const vals = d.heat.map((h) => h.cost).filter((v) => v > 0).sort((a, b) => a - b);
    const q = (f) => vals.length ? vals[Math.min(vals.length - 1, Math.floor(f * vals.length))] : 0;
    const cuts = [q(0.2), q(0.4), q(0.6), q(0.8)];
    const level = (v) => v <= 0 ? -1 : cuts.filter((c) => v > c).length;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const start = new Date(today); start.setDate(today.getDate() - today.getDay() - (weeks - 1) * 7);  // a Sunday
    const key = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    const columns = [];
    const months = [];
    for (let w = 0; w < weeks; w++) {
      const col = v_flex().gap(gap);
      for (let dow = 0; dow < 7; dow++) {
        const dt = new Date(start); dt.setDate(start.getDate() + w * 7 + dow);
        if (dt > today) { col.child(div().w(cell).h(cell)); continue; }
        const h = byDay.get(key(dt));
        const lv = level(h?.cost || 0);
        if (dow === 0 && dt.getDate() <= 7) months.push([w, MONTHS[dt.getMonth()]]);
        col.child(div().id(`hd-${w}-${dow}`).w(cell).h(cell).rounded(2.5)
          .bg(lv < 0 ? alpha(t.foreground, 0.05) : p.heat[lv])
          .tooltip(`${DAYS[dt.getDay()]} ${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}: ${h ? usd(h.cost) + ` · ${h.responses} responses` : "nothing"}`));
      }
      columns.push(col);
    }
    const monthRow = div().relative().h(14).ml(30).children(months.map(([w, m]) =>
      div().absolute().top(0).left(w * (cell + gap)).text_size(10.5).text_color(t.dim).child(m)));
    const dayAxis = v_flex().w(30).gap(gap).children([0, 1, 2, 3, 4, 5, 6].map((i) =>
      div().h(cell).text_size(10).text_color(t.dim).child(i % 2 ? DAYS[i] : "")));
    const legend = h_flex().gap(4).items_center().justify_end().mt(8).text_size(11).text_color(t.dim)
      .child("less").children(p.heat.map((c) => div().w(10).h(10).rounded(2).bg(c))).child("more");
    return this.card("heat", "Activity", div().text_size(11.5).text_color(t.dim).child(wide ? "spend per day · kept after transcripts are deleted" : ""),
      monthRow, h_flex().gap(0).child(dayAxis).child(h_flex().gap(gap).children(columns)), legend)
      .when(wide, (el) => el.flex_none());
  }

  sessionsCard(wide) {
    const p = this.p, t = p.t, d = this.data;
    const rows = d.sessions.slice(0, wide ? 7 : 5);
    const labels = Object.fromEntries(d.by.model.map((m) => [m.key, m]));
    const body = v_flex().gap(2).children(rows.map((s, i) => {
      const w = s.where;
      const name = this.sessionName(s);
      const extra = [s.subagents ? `${s.subagents} subagent${s.subagents > 1 ? "s" : ""}` : "", s.machine !== d.meta.local ? s.machine : ""].filter(Boolean).join(" · ");
      const dt = new Date(s.last * 1000);
      const m = labels[s.model];
      return h_flex().id(`sess-${i}`).gap(10).items_center().py(4).px(4).rounded(5).hover((st) => st.bg(t.hover))
        .cursor_pointer().on_click((_e, cx) => this.openDetail({ session: s.session, machine: s.machine, name }, cx))
        .tooltip(`${s.project} · ${s.responses.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")} responses · subagents ${usd(s.cost_sub)}`)
        .child(h_flex().flex_1().min_w(0).gap(6).items_center()
          .child(div().truncate().text_size(12.5).text_color(t.foreground).child(name))
          .child(div().text_size(11).text_color(t.dim).whitespace_nowrap().child(extra)))
        .when(wide, (el) => el
          .child(div().w(84).text_size(12).text_color(t.dim).child(`${DAYS[dt.getDay()]} ${dt.getDate()} ${MONTHS[dt.getMonth()]}`))
          .child(h_flex().w(110).gap(6).items_center().text_size(12).text_color(t.muted)
            .child(this.swatch(this.colorOf("model", s.model, s.agent))).child(m?.label || s.model)))
        .child(div().w(64).text_right().font_family(MONO).text_size(12).text_color(t.foreground).child(usd(s.cost)));
    }));
    return this.card("sessions", "Top sessions", null, body).flex_1();
  }

  footer() {
    const t = this.p.t, d = this.data, tot = d.totals;
    const bits = [
      div().text_color(t.muted).font_weight(500).child("Estimate at API list prices"),
      div().child(`(price table ${d.meta.prices_as_of || "?"}) — not a bill`),
    ];
    if (tot.unpriced) bits.push(div().child(`${tot.unpriced} unpriced responses (${tot.unpriced_models.join(", ")})`));
    bits.push(div().child(`machines: ${d.meta.machines.join(", ")}`));
    return h_flex().flex_wrap().gap_x(12).gap_y(4).px(16).py(10).border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim).children(bits);
  }

  // ------------------------------------------------------------ render

  render(cx) {
    this.p = palette();
    const t = this.p.t;
    const root = v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground)
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1) { this.width = size.width; cx.notify(); } });
    if (!this.data) {
      return root.child(this.topBar()).child(v_flex().flex_1().items_center().justify_center().gap(6).text_size(13).text_color(t.muted)
        .child(this.error ? "Couldn't read usage" : "Counting usage…")
        .when(!!this.error, (el) => el.child(div().text_size(11.5).text_color(t.dim).max_w(520).child(this.error))));
    }
    const wide = this.width >= WIDE;
    const pad = 16, gap = 12;
    const inner = this.width - pad * 2;
    const limitsW = 330;
    const dailyW = (wide ? inner - limitsW - gap : inner) - 30;
    const body = v_flex().gap(gap).p(pad).child(this.tiles(wide));
    if (this.detail) body.child(this.detailCard(wide));
    if (wide) {
      body.child(h_flex().gap(gap).items_stretch().child(this.daily(dailyW).flex_1()).child(this.limits(true).w(limitsW).flex_none()))
        .child(this.liveCard(true))
        .child(h_flex().gap(gap).items_stretch().child(this.byCard()).child(this.mixCard(true)))
        .child(h_flex().gap(gap).items_stretch().child(this.heatCard(true)).child(this.sessionsCard(true)));
    } else {
      body.child(this.limits(false)).child(this.daily(dailyW)).child(this.liveCard(false)).child(this.byCard()).child(this.mixCard(false))
        .child(this.heatCard(false)).child(this.sessionsCard(false));
    }
    return root.child(this.topBar())
      .child(v_flex().id("scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body).child(this.footer()));
  }
}
