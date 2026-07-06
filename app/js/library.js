// library.js — loads the compiled track library and turns a part definition
// into local geometry: connectors (mating points) + centreline segments.

import { arcSegment, DEG, segmentLength } from "./geometry.js";

let DATA = null;
const PART_INDEX = new Map(); // id -> part (with _system back-ref)
const GEOM_CACHE = new Map(); // partId -> geometry

export async function loadLibraries(url = "data/libraries.json") {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  DATA = await res.json();
  PART_INDEX.clear();
  GEOM_CACHE.clear();
  for (const sys of DATA.systems) {
    for (const part of sys.parts) {
      part._system = sys;
      PART_INDEX.set(part.id, part);
    }
  }
  return DATA;
}

export function libraryData() { return DATA; }
export function getPart(id) { return PART_INDEX.get(id) || null; }
export function scaleRatio(scaleId) {
  const s = (DATA.scales || []).find((x) => x.id === scaleId);
  return s ? s.ratio : 87.1;
}
export function scaleInfo(scaleId) {
  return (DATA.scales || []).find((x) => x.id === scaleId) || null;
}
export function allScales() { return DATA ? DATA.scales : []; }
export function allModules() { return DATA && DATA.modules ? DATA.modules : []; }
export function getModule(id) { return allModules().find((m) => m.id === id) || null; }

// Visual style for a part/piece (colours + gauge + scale ratio for rendering).
export function partStyle(part) {
  const s = part._system || {};
  return {
    ballast: s.ballast || "#6b665c",
    rail: s.rail || "#43423d",
    tie: s.tie || "#544f47",
    gauge: part.gauge_mm || s.gauge_mm || 16.5,
    roadbed: !!s.roadbed,
    code: part.code || s.code || 83,
    ratio: scaleRatio(part.scale || s.scale || "HO"),
  };
}

// Compute local geometry for a fixed (non-flex) part.
// Returns { connectors:[{x,y,a}], segments:[...], length }
export function partGeometry(part) {
  if (GEOM_CACHE.has(part.id)) return GEOM_CACHE.get(part.id);
  let g;
  switch (part.type) {
    case "straight": g = straightGeom(part.length_mm); break;
    case "curve": g = curveGeom(part.radius_mm, part.angle_deg, "left"); break;
    case "turnout": g = turnoutGeom(part); break;
    case "wye": g = wyeGeom(part.radius_mm, part.angle_deg); break;
    case "crossing": g = crossingGeom(part.length_mm, part.cross_angle_deg); break;
    case "doublecrossover": g = doubleCrossoverGeom(part.length_mm, part.spacing_mm); break;
    default: g = straightGeom(part.length_mm || 100); break;
  }
  GEOM_CACHE.set(part.id, g);
  return g;
}

function straightGeom(L) {
  return {
    connectors: [{ x: 0, y: 0, a: 180 }, { x: L, y: 0, a: 0 }],
    segments: [{ kind: "line", a: { x: 0, y: 0 }, b: { x: L, y: 0 } }],
    length: L,
  };
}

// Curve starting at the origin travelling +x. `hand` = which way it turns.
// left => curves toward -y (up on screen); right => toward +y.
function curveGeom(R, deg, hand) {
  const th = deg * DEG;
  const sign = hand === "left" ? -1 : 1; // -y for left
  const cx = 0, cy = sign * R;           // centre
  const end = { x: R * Math.sin(th), y: sign * R * (1 - Math.cos(th)) };
  const endAngle = sign * deg;           // outgoing outward direction
  // ccw (anticlockwise canvas sweep) is true for left curves.
  const seg = arcSegment(cx, cy, R, { x: 0, y: 0 }, end, hand === "left");
  return {
    connectors: [{ x: 0, y: 0, a: 180 }, { x: end.x, y: end.y, a: endAngle }],
    segments: [seg],
    length: R * th,
  };
}

function turnoutGeom(part) {
  const L = part.length_mm;
  const straight = { kind: "line", a: { x: 0, y: 0 }, b: { x: L, y: 0 } };
  const div = curveGeom(part.radius_mm, part.angle_deg, part.hand);
  const divSeg = div.segments[0];
  const divEnd = div.connectors[1];
  return {
    connectors: [
      { x: 0, y: 0, a: 180 },
      { x: L, y: 0, a: 0 },
      { x: divEnd.x, y: divEnd.y, a: divEnd.a },
    ],
    segments: [straight, divSeg],
    length: L,
    routes: { main: [straight], diverge: [divSeg] },
  };
}

// Symmetric wye: entry at origin, two legs diverging equally left and right.
function wyeGeom(R, deg) {
  const left = curveGeom(R, deg, "left");
  const right = curveGeom(R, deg, "right");
  return {
    connectors: [
      { x: 0, y: 0, a: 180 },
      { x: left.connectors[1].x, y: left.connectors[1].y, a: left.connectors[1].a },
      { x: right.connectors[1].x, y: right.connectors[1].y, a: right.connectors[1].a },
    ],
    segments: [left.segments[0], right.segments[0]],
    length: R * deg * DEG,
  };
}

// Double crossover: two parallel tracks `spacing` apart with a scissors crossing
// in the middle. Four connectors (both ends of both tracks).
function doubleCrossoverGeom(L, spacing) {
  const t0 = { kind: "line", a: { x: 0, y: 0 }, b: { x: L, y: 0 } };
  const t1 = { kind: "line", a: { x: 0, y: spacing }, b: { x: L, y: spacing } };
  const x0 = L * 0.28, x1 = L * 0.72;
  const d0 = { kind: "line", a: { x: x0, y: 0 }, b: { x: x1, y: spacing } };
  const d1 = { kind: "line", a: { x: x0, y: spacing }, b: { x: x1, y: 0 } };
  return {
    connectors: [
      { x: 0, y: 0, a: 180 }, { x: L, y: 0, a: 0 },
      { x: 0, y: spacing, a: 180 }, { x: L, y: spacing, a: 0 },
    ],
    segments: [t0, t1, d0, d1],
    length: L,
  };
}

function crossingGeom(L, betaDeg) {
  const b = betaDeg * DEG;
  const half = L / 2;
  const ux = Math.cos(b), uy = Math.sin(b);
  const l1 = { kind: "line", a: { x: -half, y: 0 }, b: { x: half, y: 0 } };
  const l2 = {
    kind: "line",
    a: { x: -half * ux, y: -half * uy },
    b: { x: half * ux, y: half * uy },
  };
  return {
    connectors: [
      { x: -half, y: 0, a: 180 },
      { x: half, y: 0, a: 0 },
      { x: -half * ux, y: -half * uy, a: 180 + betaDeg },
      { x: half * ux, y: half * uy, a: betaDeg },
    ],
    segments: [l1, l2],
    length: L,
  };
}

// Total centreline length of a geometry (single primary route).
export function geomLength(g) {
  // For straights/curves use .length; for multi-segment take the first route.
  return g.length != null ? g.length : g.segments.reduce((s, seg) => s + segmentLength(seg), 0);
}
