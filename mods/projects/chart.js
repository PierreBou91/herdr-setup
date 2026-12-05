// Projects: the countdown ring, on GPUI paths (window.paint_path).
// Same drawing as mods/usage/chart.js (mods can't import each other).
import { div, PathBuilder } from "gpui-kit";

const TAU = Math.PI * 2;

function layer(path, color) {
  // `window` is GPUI's window (a global), not Herdr's window() helper.
  return window.paint_path(path, color).absolute().top(0).left(0).size_full();
}

function point(cx, cy, r, a) {
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}

function arcPath(cx, cy, r, a0, a1, width) {
  const span = Math.min(a1 - a0, TAU - 0.0001);
  const [x0, y0] = point(cx, cy, r, a0);
  const [x1, y1] = point(cx, cy, r, a0 + span);
  return PathBuilder.stroke(width).move_to(x0, y0).arc_to(r, r, 0, span > Math.PI, true, x1, y1).build();
}

function circlePath(cx, cy, r, width) {
  return PathBuilder.stroke(width).move_to(cx, cy - r)
    .arc_to(r, r, 0, false, true, cx, cy + r).arc_to(r, r, 0, false, true, cx, cy - r).build();
}

/** A progress ring: track + value arc from 12 o'clock, clockwise. */
export function ring(size, fraction, color, track, width = 2.6) {
  const c = size / 2, r = c - width / 2 - 0.5;
  const el = div().relative().w(size).h(size).flex_none().child(layer(circlePath(c, c, r, width), track));
  const f = Math.max(0, Math.min(1, fraction || 0));
  if (f > 0.002) el.child(layer(arcPath(c, c, r, 0, f * TAU, width), color));
  return el;
}
