// geometry.js — 2D vector maths, angles, transforms and segment sampling.
// World units are millimetres of the real model (i.e. actual track dimensions).
// Screen coordinates are y-down, so positive angles rotate clockwise on screen.

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const EPS = 1e-6;

export const v = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a, s) => ({ x: a.x * s, y: a.y * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function norm(a) {
  const l = len(a);
  return l < EPS ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
}

// Unit vector for an angle in degrees.
export function dir(deg) {
  const r = deg * DEG;
  return { x: Math.cos(r), y: Math.sin(r) };
}

// Normalise an angle to (-180, 180].
export function normAngle(deg) {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

// Smallest absolute difference between two angles (0..180).
export function angleDiff(a, b) {
  return Math.abs(normAngle(a - b));
}

// Rotate point p by `deg` around the origin (y-down / clockwise-positive).
export function rotate(p, deg) {
  const r = deg * DEG;
  const c = Math.cos(r), s = Math.sin(r);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

// Apply a piece transform (mirror -> rotate -> translate) to a local point.
export function applyTransform(p, t) {
  let x = p.x, y = p.y;
  if (t.mirror) y = -y;
  const r = (t.rot || 0) * DEG;
  const c = Math.cos(r), s = Math.sin(r);
  return { x: (x * c - y * s) + t.x, y: (x * s + y * c) + t.y };
}

// Transform a local outward angle to world space.
export function applyAngle(deg, t) {
  let a = deg;
  if (t.mirror) a = -a;
  return normAngle(a + (t.rot || 0));
}

// Inverse transform: world point -> local coordinates of a piece.
export function inverseTransform(p, t) {
  let x = p.x - t.x, y = p.y - t.y;
  const r = -(t.rot || 0) * DEG;
  const c = Math.cos(r), s = Math.sin(r);
  let lx = x * c - y * s, ly = x * s + y * c;
  if (t.mirror) ly = -ly;
  return { x: lx, y: ly };
}

// Sample a segment (line or arc) into a polyline of world-ish points.
// `stepMm` controls tessellation density.
export function sampleSegment(seg, stepMm = 4) {
  if (seg.kind === "line") {
    const L = dist(seg.a, seg.b);
    const n = Math.max(1, Math.ceil(L / stepMm));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push({ x: seg.a.x + (seg.b.x - seg.a.x) * t, y: seg.a.y + (seg.b.y - seg.a.y) * t });
    }
    return pts;
  }
  // arc
  const total = Math.abs(seg.end - seg.start) * seg.r;
  const n = Math.max(2, Math.ceil(total / stepMm));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = seg.start + (seg.end - seg.start) * (i / n);
    pts.push({ x: seg.cx + seg.r * Math.cos(a), y: seg.cy + seg.r * Math.sin(a) });
  }
  return pts;
}

export function segmentLength(seg) {
  if (seg.kind === "line") return dist(seg.a, seg.b);
  return Math.abs(seg.end - seg.start) * seg.r;
}

// Build an arc segment from centre, radius and two endpoints; ccw = drawing
// direction (true => decreasing canvas angle / anticlockwise).
export function arcSegment(cx, cy, r, startPt, endPt, ccw) {
  let start = Math.atan2(startPt.y - cy, startPt.x - cx);
  let end = Math.atan2(endPt.y - cy, endPt.x - cx);
  // Ensure the sweep direction matches ccw.
  if (ccw && end > start) end -= Math.PI * 2;
  if (!ccw && end < start) end += Math.PI * 2;
  return { kind: "arc", cx, cy, r, start, end, ccw };
}

// Distance from point p to a line segment ab, plus the closest point.
export function pointToSegment(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = l2 < EPS ? 0 : ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
  t = Math.max(0, Math.min(1, t));
  const cp = { x: a.x + t * abx, y: a.y + t * aby };
  return { dist: dist(p, cp), point: cp, t };
}

// Intersection point of segments ab and cd, or null if they don't cross.
export function segIntersect(a, b, c, d) {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const denom = r.x * s.y - r.y * s.x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / denom;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + t * r.x, y: a.y + t * r.y, dir: norm(r) };
}

// Catmull-Rom spline through points -> smooth polyline (for flex track).
export function catmullRom(points, samplesPerSpan = 12) {
  if (points.length < 2) return points.slice();
  if (points.length === 2) return points.slice();
  const pts = [];
  const p = points;
  const n = p.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = p[i === 0 ? 0 : i - 1];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2 >= n ? n - 1 : i + 2];
    for (let j = 0; j < samplesPerSpan; j++) {
      const t = j / samplesPerSpan;
      const t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      pts.push({ x, y });
    }
  }
  pts.push(p[n - 1]);
  return pts;
}

export function polylineLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}

// Tangent (unit) at the ends of a polyline.
export function endTangent(pts, atStart) {
  if (pts.length < 2) return { x: 1, y: 0 };
  if (atStart) return norm(sub(pts[1], pts[0]));
  const n = pts.length;
  return norm(sub(pts[n - 1], pts[n - 2]));
}

export function bboxOfPoints(pts, pad = 0) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of pts) {
    if (p.x < minx) minx = p.x;
    if (p.y < miny) miny = p.y;
    if (p.x > maxx) maxx = p.x;
    if (p.y > maxy) maxy = p.y;
  }
  return { minx: minx - pad, miny: miny - pad, maxx: maxx + pad, maxy: maxy + pad };
}
