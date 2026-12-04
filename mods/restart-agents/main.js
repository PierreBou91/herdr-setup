// Restart or bring back coding agents (Claude Code, Codex): a dialog (command palette).
// - Restart: exits the idle agents you pick and resumes the same
//   conversations, so they pick up new instructions, hooks and
//   settings (~/.local/bin/herdr-restart-agents).
// - Bring back: after a reboot, crash or logout, Herdr's terminals come back as
//   plain shells. This resumes the agent conversation each one had, and reruns
//   remembered commands such as the keep-awake one (~/.local/bin/herdr-resume).
// Both scripts re-check each terminal before typing anything.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, exec, home, theme, props, closeOverlay } from "herdr";

const READY = new Set(["idle", "done"]);
// Agents the scripts know (lib/agents.sh): Herdr app name -> label.
const AGENT_APPS = { "claude-code": "Claude Code", codex: "Codex" };
const WHY_NOT = { working: "Working", blocked: "Waiting for you" };
const BOOST_OFF = "echo 0 | sudo tee /sys/devices/system/cpu/cpufreq/boost";

export default class RestartAgents extends View {
  init(_p, cx) {
    this.unticked = new Set();   // addresses (restart) and "back:" + address (bring back) left out
    this.running = false;
    this.results = null;         // [{ terminal, outcome, text }]
    this.error = null;
    this.back = null;            // { boost, items } from herdr-resume list; null while loading
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.loadBack(cx);
  }

  loadBack(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await exec(`${home()}/.local/bin/herdr-resume`, ["list"], { timeout: 30000 });
        this.back = r.code === 0 ? JSON.parse(r.stdout) : { boost: 0, items: [], error: r.stderr.trim() || `exit code ${r.code}` };
      } catch (e) {
        this.back = { boost: 0, items: [], error: String(e) };
      }
      cx.notify();
    });
  }

  list() {
    return agents().filter((a) => a.app in AGENT_APPS && a.pane);
  }

  chosen() {
    return this.list().filter((a) => READY.has(a.status) && !this.unticked.has(a.address));
  }

  chosenBack() {
    return (this.back?.items ?? []).filter((b) => !this.unticked.has("back:" + b.terminal));
  }

  boostOn() { return this.back?.boost === 1; }

  close() { closeOverlay(props().overlay); }

  toggle(key, cx) {
    if (this.unticked.has(key)) this.unticked.delete(key); else this.unticked.add(key);
    cx.notify();
  }

  go(cx) {
    const back = this.chosenBack().map((b) => b.terminal);
    const restart = this.chosen().map((a) => a.address);
    if (this.running || this.boostOn() || back.length + restart.length === 0) return;
    this.running = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const parse = (out) => out.trim().split("\n").filter(Boolean).map((line) => {
        const m = line.match(/^(\S+) (restarted|brought back|skipped|failed): (.*)$/);
        return m ? { terminal: m[1], outcome: m[2], text: m[3] } : { terminal: "", outcome: "failed", text: line };
      });
      const results = [];
      const errors = [];
      try {
        // Bring back first (a few seconds apart), then restart (in parallel).
        if (back.length) {
          const r = await exec(`${home()}/.local/bin/herdr-resume`, ["run", ...back], { timeout: 60000 + back.length * 10000 });
          const got = parse(r.stdout);
          results.push(...got);
          if (r.code !== 0 && got.length === 0) errors.push(r.stderr.trim() || `exit code ${r.code}`);
        }
        if (restart.length) {
          const r = await exec(`${home()}/.local/bin/herdr-restart-agents`, restart, { timeout: 120000 });
          const got = parse(r.stdout);
          results.push(...got);
          if (r.code !== 0 && got.length === 0) errors.push(r.stderr.trim() || `exit code ${r.code}`);
        }
      } catch (e) {
        errors.push(String(e));
      }
      this.results = results;
      this.error = errors.length ? errors.join("\n") : null;
      this.running = false;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const all = this.list();
    const items = this.back?.items ?? [];
    const byAddress = new Map(all.map((a) => [a.address, a]));
    const whereOf = new Map(items.map((b) => [b.terminal, b.where]));
    const label = (a) => a ? `${a.space_name}${a.tab_name && a.tab_name !== "1" ? " · " + a.tab_name : ""}` : "";
    const placeLabel = (where) => (where ?? "").replace(/ \/ 1$/, "").replace(" / ", " · ");
    const button = (id, text, primary, enabled, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx)))
      .child(text);
    const tick = (on) => div().w(16).h(16).rounded(4).flex_none().border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
      .text_color(t.accent_foreground).text_size(11).flex().items_center().justify_center()
      .child(on ? "✓" : "");
    const heading = (text) => div().pt(10).pb(4).px(8).text_size(11.5).font_medium().text_color(t.muted).child(text);

    let body;
    if (this.results || this.error) {
      const color = { restarted: t.done, "brought back": t.done, skipped: t.muted, failed: t.blocked };
      body = v_flex().gap(6)
        .when(Boolean(this.error), (el) => el.child(div().text_size(12.5).text_color(t.blocked).child(this.error)))
        .children((this.results ?? []).map((r, i) => h_flex().id(`ra-res-${i}`).gap(10).items_start()
          .child(div().w(96).flex_none().text_size(12.5).text_color(color[r.outcome] ?? t.foreground)
            .child(r.outcome[0].toUpperCase() + r.outcome.slice(1)))
          .child(v_flex().flex_1().min_w(0)
            .child(div().text_size(12.5).child(label(byAddress.get(r.terminal)) || placeLabel(whereOf.get(r.terminal)) || r.terminal))
            .child(div().text_size(11.5).text_color(t.dim).child(r.text)))));
    } else {
      const backRows = items.map((b) => {
        const key = "back:" + b.terminal;
        const on = !this.unticked.has(key);
        return h_flex().id(`ra-back-${b.terminal}`).h(34).px(8).gap(10).items_center().rounded(7)
          .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggle(key, cx))
          .child(tick(on))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(placeLabel(b.where) || b.terminal))
          .child(div().w(190).flex_none().truncate().text_size(11.5).text_color(t.dim)
            .child(b.kind === "command" ? b.command : `${b.kind === "codex" ? "Codex" : "Claude"} conversation`));
      });
      const restartRows = all.map((a) => {
        const ready = READY.has(a.status);
        const on = ready && !this.unticked.has(a.address);
        return h_flex().id(`ra-${a.address}`).h(34).px(8).gap(10).items_center().rounded(7)
          .when(ready, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggle(a.address, cx)))
          .child(tick(on))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5)
            .text_color(ready ? t.foreground : t.dim).child(label(a)))
          .child(div().text_size(11.5).text_color(t.dim).child(a.address))
          .child(h_flex().gap(6).items_center().w(110).justify_end()
            .child(div().w(7).h(7).rounded(4).bg(t[a.status] ?? t.dim))
            .child(div().text_size(11.5).text_color(ready ? t.muted : t.dim)
              .child(ready ? (a.status === "done" ? "Done" : "Idle") : WHY_NOT[a.status] ?? a.status)));
      });
      body = v_flex().gap(2)
        .when(this.boostOn(), (el) => el.child(v_flex().mb(8).p(10).gap(4).rounded(8).bg(t.raised).border_1().border_color(t.blocked)
          .child(div().text_size(12.5).text_color(t.blocked).child("Processor boost is on: starting several agents now could reset this computer."))
          .child(div().text_size(12).text_color(t.muted).child("Run this in your own terminal, then open this dialog again:"))
          .child(div().text_size(12).font_family("monospace").child(BOOST_OFF))))
        .when(Boolean(this.back?.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(`Couldn't check what to bring back: ${this.back.error}`)))
        .when(this.back === null, (el) => el.child(div().px(8).text_size(12).text_color(t.dim).child("Checking what to bring back…")))
        .when(items.length > 0, (el) => el.child(heading("Bring back after a restart")).children(backRows))
        .when(all.length > 0, (el) => el.when(items.length > 0, (e2) => e2.child(heading("Restart"))).children(restartRows))
        .when(all.length === 0 && this.back !== null && items.length === 0,
          (el) => el.child(div().px(8).text_size(12.5).text_color(t.muted).child("No coding agents are open, and nothing to bring back.")));
    }

    const n = this.chosen().length + this.chosenBack().length;
    const nBack = this.chosenBack().length;
    const goText = !n ? "Go" : nBack === n ? `Bring back ${n}` : nBack === 0 ? `Restart ${n}` : `Restart & bring back ${n}`;
    const footer = h_flex().pt(18).gap(8).items_center()
      .child(div().flex_1().text_size(11.5).text_color(t.dim)
        .child(this.running ? (nBack ? "Working… (bringing back a few seconds apart)" : "Restarting… (about 10 s each, in parallel)") : ""))
      .when(Boolean(this.results || this.error), (el) => el.child(button("ra-close", "Close", true, true, () => this.close())))
      .when(!this.results && !this.error, (el) => el
        .child(button("ra-cancel", "Cancel", false, !this.running, () => this.close()))
        .child(button("ra-go", goText, true, !this.running && !this.boostOn() && n > 0, (cx) => this.go(cx))));

    return v_flex().id("ra-root").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape" && !this.running) { this.close(); cx.stop_propagation(); } })
      .w_full().p(18).bg(t.popover).text_color(t.foreground)
      .child(div().text_size(15).font_semibold().child("Restart coding agents"))
      .child(div().pt(6).pb(8).text_size(12).text_color(t.muted)
        .child("Restart: each one exits and resumes the same conversation, so it picks up new instructions, hooks and settings. Agents that are working, waiting for you, or have something typed are left alone. Bring back: after a reboot, resumes each terminal's agent conversation (Claude Code, Codex) and reruns remembered commands."))
      .child(body)
      .child(footer);
  }
}
