// Agent usage: small native chart pieces on GPUI paths (window.paint_path).
// Each returns an element of a fixed size; paths are drawn in px inside it.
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
export function ring(size, fraction, color, track, width = 7) {
  const c = size / 2, r = c - width / 2 - 1;
  const el = div().relative().w(size).h(size).flex_none().child(layer(circlePath(c, c, r, width), track));
  const f = Math.max(0, Math.min(1, fraction || 0));
  if (f > 0.002) el.child(layer(arcPath(c, c, r, 0, f * TAU, width), color));
  return el;
}

/** A donut: parts [{value, color}] with a small gap between slices. */
export function donut(size, parts, width = 16, gap = 0.04) {
  const c = size / 2, r = c - width / 2 - 1;
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  const el = div().relative().w(size).h(size).flex_none();
  if (total <= 0) return el;
  let a = 0;
  for (const p of parts) {
    const span = (Math.max(0, p.value) / total) * TAU;
    const g = span > gap * 2 ? gap / 2 : 0;
    if (span - 2 * g > 0.004) el.child(layer(arcPath(c, c, r, a + g, a + span - g, width), p.color));
    a += span;
  }
  return el;
}

/** Which donut part is under a point (local px), or -1. */
export function donutHit(size, parts, x, y, width = 16) {
  const c = size / 2, dx = x - c, dy = y - c, d = Math.hypot(dx, dy);
  if (d < c - width - 4 || d > c + 2) return -1;
  let ang = Math.atan2(dx, -dy);
  if (ang < 0) ang += TAU;
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  let a = 0;
  for (let i = 0; i < parts.length; i++) {
    a += (Math.max(0, parts[i].value) / total) * TAU;
    if (ang <= a) return i;
  }
  return -1;
}

/** A sparkline with an optional soft area and an end dot. */
export function sparkline(w, h, values, color, { area = null, dot = true, ring: ringColor = null } = {}) {
  const el = div().relative().w(w).h(h).flex_none();
  const n = values.length;
  if (n < 2) return el;
  const max = Math.max(...values, 0) || 1;
  const pad = 3;
  const pts = values.map((v, i) => [pad + (i / (n - 1)) * (w - 2 * pad), h - pad - (Math.max(0, v) / max) * (h - 2 * pad)]);
  if (area) {
    const poly = [[pts[0][0], h], ...pts, [pts[n - 1][0], h]];
    el.child(layer(PathBuilder.fill().add_polygon(poly, true).build(), area));
  }
  el.child(layer(PathBuilder.stroke(2).add_polygon(pts, false).build(), color));
  if (dot) {
    const [x, y] = pts[n - 1];
    el.child(div().absolute().left(x - 4).top(y - 4).w(8).h(8).rounded(4).bg(color)
      .border(2).border_color(ringColor || color));
  }
  return el;
}
