// Projects: one colour per kind, reused everywhere (card edge, chips, legend,
// timeline rows). The dataviz categorical slots 1-8 in their fixed order,
// validated against Herdr's graphite (#17191d) and light (#fbfaf8) surfaces.
// Hobby and game share a slot: eight colours, nine kinds, never a made-up ninth.
// Text never wears these colours: the kind is always written beside its dot.
import { settings, theme } from "herdr";

export const KINDS = ["product", "client", "tooling", "experiment", "learning", "personal", "family", "hobby"];
export const KIND_LABEL = {
  product: "Product", client: "Client", tooling: "Tooling", experiment: "Experiment", learning: "Learning",
  personal: "Personal", family: "Family", hobby: "Hobby & game",
};
/** Ledger kind -> colour group ("game" folds into "hobby"; unknown kinds -> null). */
export function kindGroup(kind) {
  if (kind === "game") return "hobby";
  return KINDS.includes(kind) ? kind : null;
}

const DARK = {
  kind: {
    product: "#338ced", client: "#e76624", tooling: "#00a888", experiment: "#d28e05",
    learning: "#e24d8b", personal: "#0aac23", family: "#9887ef", hobby: "#eb6263",
  },
  heat: ["#24324a", "#33507a", "#4d74a8", "#7299cc", "#a9c3e6"],
  warn: "#fbb315",
  crit: "#dc3c3d",
};

const LIGHT = {
  kind: {
    product: "#257de0", client: "#f47230", tooling: "#00b894", experiment: "#f2a600",
    learning: "#ee7fac", personal: "#008a17", family: "#6a4ce2", hobby: "#ec4647",
  },
  heat: ["#dfe8f5", "#b3c9e8", "#7ea4d6", "#4f7fc0", "#2c5a9a"],
  warn: "#e39a00",
  crit: "#dc3c3d",
};

export function palette() {
  const dark = settings()?.dark !== false;
  const p = dark ? DARK : LIGHT;
  const t = theme();
  return { ...p, dark, t, kindColor: (k) => p.kind[kindGroup(k)] || t.muted };
}

/** #rrggbb + alpha (0..1) -> #rrggbbaa */
export function alpha(hex, a) {
  const v = Math.max(0, Math.min(255, Math.round(a * 255))).toString(16).padStart(2, "0");
  return String(hex).slice(0, 7) + v;
}
