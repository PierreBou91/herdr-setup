// Agent usage: one colour system for every chart and legend.
// Validated with the dataviz checker against Herdr's graphite (dark) surface and
// a paper-like light one. Text never wears these colours: a swatch beside the
// text carries identity, the text stays in the theme's ink.
import { settings, theme } from "herdr";

const DARK = {
  agent: { claude: "#e76624", codex: "#338ced" },
  // Shades of the agent colour; the main model takes the agent colour itself.
  model: {
    "claude-fable-5-2": "#b34a14", "claude-opus-5-5": "#e76624", "claude-sonnet-5-5": "#f2895a",
    "claude-haiku-5-5": "#f6ae88", "claude-opus-4-8": "#fad0b8",
    "gpt-6.2-sol": "#338ced",
  },
  extra: { claude: ["#f6ae88", "#fad0b8", "#b34a14"], codex: ["#9dc8f7", "#6aabf1", "#1757ac"] },
  mix: { cache_read: "#00a888", cache_w_long: "#7b68d9", cache_w_short: "#9887ef", output: "#e24d8b", input: "#d28e05", other: "#8b8c90" },
  heat: ["#24324a", "#33507a", "#4d74a8", "#7299cc", "#a9c3e6"],
  warn: "#fbb315",
};

const LIGHT = {
  agent: { claude: "#f47230", codex: "#257de0" },
  model: {
    "claude-fable-5-2": "#9a3c0e", "claude-opus-5-5": "#f47230", "claude-sonnet-5-5": "#f89a66",
    "claude-haiku-5-5": "#c9521a", "claude-opus-4-8": "#6e290b",
    "gpt-6.2-sol": "#257de0",
  },
  extra: { claude: ["#c9521a", "#6e290b", "#f89a66"], codex: ["#519ced", "#1b64be", "#0f4a96"] },
  mix: { cache_read: "#00b894", cache_w_long: "#5a3fd0", cache_w_short: "#8c76ea", output: "#ee7fac", input: "#f2a600", other: "#8b8c90" },
  heat: ["#dfe8f5", "#b3c9e8", "#7ea4d6", "#4f7fc0", "#2c5a9a"],
  warn: "#e39a00",
};

export const MIX_ORDER = ["cache_read", "cache_w_long", "cache_w_short", "output", "input", "other"];
export const MIX_LABEL = {
  cache_read: "Cache read", cache_w_long: "Cache write 1h", cache_w_short: "Cache write 5m",
  output: "Output", input: "Input", other: "Web search",
};

export function palette() {
  const dark = settings()?.dark !== false;
  const p = dark ? DARK : LIGHT;
  return { ...p, dark, t: theme() };
}

/** A stable colour per model: known ones from the table, others from their
 *  agent's spare shades in order of first appearance (never re-coloured by rank). */
export function modelColor(p, model, agent, seen) {
  if (p.model[model]) return p.model[model];
  const a = agent || (model.startsWith("gpt") ? "codex" : "claude");
  seen[a] = seen[a] || [];
  let i = seen[a].indexOf(model);
  if (i < 0) { seen[a].push(model); i = seen[a].length - 1; }
  const list = p.extra[a] || p.extra.claude;
  return list[i % list.length];
}

/** #rrggbb + alpha (0..1) -> #rrggbbaa */
export function alpha(hex, a) {
  const v = Math.max(0, Math.min(255, Math.round(a * 255))).toString(16).padStart(2, "0");
  return hex.slice(0, 7) + v;
}
