// model.js — the scene graph: pieces, world-space geometry, connections.

import * as G from "./geometry.js";
import { getPart, partGeometry, partStyle, geomLength, scaleRatio, getModule } from "./library.js";

let COUNTER = 1;
export function uid(prefix = "p") {
  return `${prefix}${(COUNTER++).toString(36)}${Math.floor(performance.now() % 1000).toString(36)}`;
}

export function newScene() {
  return {
    meta: { title: "Untitled Layout", author: "", notes: "", date: "" },
    units: "in",
    scaleId: "HO",
    grid: { spacingMm: 25.4, majorMm: 304.8, snap: true, show: true },
    connectorSnap: true,
    background: "#f4f2ec",
    blendScenery: true,
    bridgeStyle: "truss",
    pieces: [],
  };
}

// ---- Piece factories ---------------------------------------------------------

export function makeTrack(partId, x, y, rot = 0, mirror = false) {
  return { id: uid("t"), kind: "track", partId, x, y, rot, mirror };
}

export function makeFlex(partId, nodes) {
  const part = getPart(partId);
  return {
    id: uid("f"),
    kind: "flex",
    partId,
    nodes: nodes.map((n) => ({ x: n.x, y: n.y })),
    gauge_mm: part ? part.gauge_mm : 16.5,
    stock_mm: part ? part.length_mm : 914,
    scale: part ? part.scale : "HO",
  };
}

export function makeTable(x, y, w, h, rot = 0) {
  return { id: uid("tab"), kind: "table", x, y, w, h, rot, name: "" };
}

// Benchwork of an arbitrary shape (L, U, around-the-walls, …).
export function makeTablePoly(points, name = "") {
  return { id: uid("tab"), kind: "table", points: points.map((p) => ({ x: p.x, y: p.y })), name };
}

export function makeRoom(points) {
  return { id: uid("room"), kind: "room", points: points.map((p) => ({ x: p.x, y: p.y })), closed: true };
}

export function makeText(x, y, text, size = 240) {
  return { id: uid("txt"), kind: "text", x, y, text, size, rot: 0, color: "#20242b" };
}

// An elevation benchmark at a track point (value in mm, optional label).
export function makeElevation(x, y, valueMm = 0) {
  return { id: uid("elev"), kind: "elevation", x, y, value: valueMm, label: "" };
}

// A placeable modular-layout unit (T-Trak, NTRAK, Free-mo…).
export function makeModule(moduleId, x, y, rot = 0) {
  return { id: uid("mod"), kind: "module", moduleId, x, y, rot };
}

// Local mainline endpoints of a module spec: [{x,y,a}].
export function moduleLocalConns(module) {
  const spec = getModule(module.moduleId);
  return spec ? spec.endpoints : [];
}

// World-space through-track polylines for a module (for drawing). A track is a
// straight line between its two endpoints, or — if it carries a radius/centre —
// a straight lead + 90° arc + straight lead (corner modules).
export function moduleThroughPaths(module) {
  const spec = getModule(module.moduleId);
  if (!spec) return [];
  const t = { x: module.x, y: module.y, rot: module.rot, mirror: false };
  return spec.tracks.map((tr) => {
    const A = spec.endpoints[tr.a], B = spec.endpoints[tr.b];
    const local = tr.r ? cornerPath(A, B, tr.cx, tr.cy, tr.r) : [{ x: A.x, y: A.y }, { x: B.x, y: B.y }];
    return local.map((p) => G.applyTransform(p, t));
  });
}

function leadPoint(P, d, cx, cy, r) {
  const px = P.x - cx, py = P.y - cy;
  const b = 2 * (px * d.x + py * d.y);
  const c = px * px + py * py - r * r;
  const disc = b * b - 4 * c;
  if (disc < 0) return { x: P.x, y: P.y };
  const s = Math.sqrt(disc);
  let t = (-b - s) / 2; if (t < 0) t = (-b + s) / 2;
  return { x: P.x + d.x * t, y: P.y + d.y * t };
}

function cornerPath(A, B, cx, cy, r) {
  const dA = { x: -Math.cos(A.a * G.DEG), y: -Math.sin(A.a * G.DEG) }; // into module
  const dB = { x: -Math.cos(B.a * G.DEG), y: -Math.sin(B.a * G.DEG) };
  const TA = leadPoint(A, dA, cx, cy, r);
  const TB = leadPoint(B, dB, cx, cy, r);
  const pts = [{ x: A.x, y: A.y }, TA];
  let a0 = Math.atan2(TA.y - cy, TA.x - cx), a1 = Math.atan2(TB.y - cy, TB.x - cx);
  let sweep = a1 - a0;
  while (sweep <= -Math.PI) sweep += 2 * Math.PI;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  const n = Math.max(6, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));
  for (let i = 1; i <= n; i++) { const a = a0 + sweep * (i / n); pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }); }
  pts.push({ x: B.x, y: B.y });
  return pts;
}

export function moduleFootprint(module) {
  const spec = getModule(module.moduleId);
  if (!spec) return [];
  const t = { x: module.x, y: module.y, rot: module.rot, mirror: false };
  return [{ x: 0, y: 0 }, { x: spec.width_mm, y: 0 }, { x: spec.width_mm, y: spec.depth_mm }, { x: 0, y: spec.depth_mm }]
    .map((p) => G.applyTransform(p, t));
}

export function moduleStyle(module) {
  const spec = getModule(module.moduleId);
  return { ballast: "#6b665c", rail: "#43423d", tie: "#544f47", gauge: spec ? spec.gauge_mm : 9,
    roadbed: false, code: spec ? spec.code : 80, ratio: scaleRatio(spec ? spec.scale : "N") };
}

export function makeArea(points, material = "grass") {
  return { id: uid("area"), kind: "area", points: points.map((p) => ({ x: p.x, y: p.y })), material };
}

export function makeRoad(nodes, widthMm = 360, style = "paved") {
  return { id: uid("road"), kind: "road", nodes: nodes.map((p) => ({ x: p.x, y: p.y })), width: widthMm, style };
}

// Road surface styles: fill, kerb, and centre-line / edge markings.
export const ROAD_STYLES = {
  paved: { name: "Paved", fill: "#8f9296", kerb: "#5c5f63", center: "dashed-yellow", edges: false },
  highway: { name: "Highway", fill: "#7d8188", kerb: "#54575c", center: "double-yellow", edges: true },
  street: { name: "City street", fill: "#9a9a9a", kerb: "#6f6f6f", center: "dashed-white", edges: false },
  gravel: { name: "Gravel", fill: "#b4ac97", kerb: "#8f8975", center: "none", edges: false },
  dirt: { name: "Dirt", fill: "#a3855c", kerb: "#7f6743", center: "none", edges: false },
};

// Smooth centreline for any node-based path (roads, flex).
export function pathCenterline(nodes) {
  if (nodes.length <= 2) return nodes.slice();
  return G.catmullRom(nodes, 14);
}

export function makeStructure(x, y, w, h, rot = 0) {
  return { id: uid("bld"), kind: "structure", x, y, w, h, rot, color: "#b5563f", name: "" };
}

// Scenery material palette (fill + optional edge). Extendable.
// `deep` marks materials (water) that render a darker interior for depth.
export const MATERIALS = {
  benchwork: { name: "Benchwork", fill: "#caa878", edge: "#ac8a5c" },
  sand: { name: "Sand / beach", fill: "#dccaa0", edge: "#c9b487" },
  grass: { name: "Grass", fill: "#8bab6a", edge: "#7a9a5b" },
  darkgrass: { name: "Meadow", fill: "#6f9457", edge: "#5f8449" },
  water: { name: "Water", fill: "#6ea3c8", edge: "#5b90b6", deep: true },
  road: { name: "Road", fill: "#9a9a9a", edge: "#828282" },
  concrete: { name: "Concrete", fill: "#c9c6bd", edge: "#b3afa4" },
  ballastyard: { name: "Yard ballast", fill: "#9c9284", edge: "#8a8072" },
  dirt: { name: "Dirt", fill: "#a98c63", edge: "#977b54" },
  forest: { name: "Forest", fill: "#4f7a3f", edge: "#436a35" },
};

// ---- World geometry ----------------------------------------------------------

// Returns [{x,y,a,idx}] connectors in world coords for any track/flex piece.
export function worldConnectors(piece) {
  if (piece.kind === "track") {
    const part = getPart(piece.partId);
    if (!part) return [];
    const g = partGeometry(part);
    const t = { x: piece.x, y: piece.y, rot: piece.rot, mirror: piece.mirror };
    return g.connectors.map((c, idx) => {
      const p = G.applyTransform(c, t);
      return { x: p.x, y: p.y, a: G.applyAngle(c.a, t), idx };
    });
  }
  if (piece.kind === "flex") {
    const pts = flexCenterline(piece);
    if (pts.length < 2) return [];
    const t0 = G.endTangent(pts, true);
    const t1 = G.endTangent(pts, false);
    const a0 = Math.atan2(-t0.y, -t0.x) * G.RAD; // outward at start
    const a1 = Math.atan2(t1.y, t1.x) * G.RAD;   // outward at end
    const s = pts[0], e = pts[pts.length - 1];
    return [
      { x: s.x, y: s.y, a: G.normAngle(a0), idx: 0 },
      { x: e.x, y: e.y, a: G.normAngle(a1), idx: 1 },
    ];
  }
  if (piece.kind === "module") {
    const t = { x: piece.x, y: piece.y, rot: piece.rot, mirror: false };
    return moduleLocalConns(piece).map((c, idx) => {
      const p = G.applyTransform(c, t);
      return { x: p.x, y: p.y, a: G.applyAngle(c.a, t), idx };
    });
  }
  return [];
}

// Smooth centreline (world coords) for a flex piece.
export function flexCenterline(piece) {
  const n = piece.nodes;
  if (n.length <= 2) return n.slice();
  return G.catmullRom(n, 14);
}

// World-space centreline segments for a track piece (line/arc primitives).
export function worldSegments(piece) {
  const part = getPart(piece.partId);
  if (!part) return [];
  const g = partGeometry(part);
  const t = { x: piece.x, y: piece.y, rot: piece.rot, mirror: piece.mirror };
  return g.segments.map((seg) => transformSegment(seg, t));
}

function transformSegment(seg, t) {
  if (seg.kind === "line") {
    return { kind: "line", a: G.applyTransform(seg.a, t), b: G.applyTransform(seg.b, t) };
  }
  // arc: transform centre + endpoints, recompute angles.
  const c = G.applyTransform({ x: seg.cx, y: seg.cy }, t);
  const startPt = { x: seg.cx + seg.r * Math.cos(seg.start), y: seg.cy + seg.r * Math.sin(seg.start) };
  const endPt = { x: seg.cx + seg.r * Math.cos(seg.end), y: seg.cy + seg.r * Math.sin(seg.end) };
  const sp = G.applyTransform(startPt, t);
  const ep = G.applyTransform(endPt, t);
  // Mirror flips sweep direction.
  const ccw = t.mirror ? !seg.ccw : seg.ccw;
  return G.arcSegment(c.x, c.y, seg.r, sp, ep, ccw);
}

// Sample any piece centreline into a world polyline (for ties/hit-test/export).
export function centerlinePolyline(piece, stepMm = 5) {
  if (piece.kind === "flex") return flexCenterline(piece);
  const segs = worldSegments(piece);
  const out = [];
  for (const s of segs) {
    const pts = G.sampleSegment(s, stepMm);
    for (const p of pts) out.push(p);
  }
  return out;
}

export function pieceLength(piece) {
  if (piece.kind === "flex") return G.polylineLength(flexCenterline(piece));
  const part = getPart(piece.partId);
  return part ? geomLength(partGeometry(part)) : 0;
}

export function pieceStyle(piece) {
  if (piece.kind === "flex") {
    return { ballast: "#6b665c", rail: "#43423d", tie: "#544f47", gauge: piece.gauge_mm, roadbed: false, code: 83, ratio: scaleRatio(piece.scale || "HO") };
  }
  const part = getPart(piece.partId);
  return part ? partStyle(part) : { ballast: "#6b665c", rail: "#43423d", tie: "#544f47", gauge: 16.5, roadbed: false, code: 83, ratio: 87.1 };
}

// ---- Connections & free connectors ------------------------------------------

const CONNECT_EPS = 1.2; // mm — connectors this close are considered joined.

// Returns a Set of "pieceId:connIdx" keys that are joined to something.
export function computeOccupied(pieces) {
  const all = [];
  for (const p of pieces) {
    if (p.kind !== "track" && p.kind !== "flex" && p.kind !== "module") continue;
    for (const c of worldConnectors(p)) {
      all.push({ pid: p.id, idx: c.idx, x: c.x, y: c.y });
    }
  }
  // spatial hash
  const cell = 8;
  const grid = new Map();
  const key = (gx, gy) => `${gx},${gy}`;
  for (const c of all) {
    const gx = Math.floor(c.x / cell), gy = Math.floor(c.y / cell);
    const k = key(gx, gy);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(c);
  }
  const occupied = new Set();
  for (const c of all) {
    const gx = Math.floor(c.x / cell), gy = Math.floor(c.y / cell);
    let joined = false;
    for (let dx = -1; dx <= 1 && !joined; dx++) for (let dy = -1; dy <= 1 && !joined; dy++) {
      const arr = grid.get(key(gx + dx, gy + dy));
      if (!arr) continue;
      for (const o of arr) {
        if (o.pid === c.pid && o.idx === c.idx) continue;
        if (Math.hypot(o.x - c.x, o.y - c.y) <= CONNECT_EPS) { joined = true; break; }
      }
    }
    if (joined) occupied.add(`${c.pid}:${c.idx}`);
  }
  return occupied;
}

// All free (unconnected) connectors across the scene.
export function freeConnectors(pieces, excludeId = null) {
  const occupied = computeOccupied(pieces);
  const out = [];
  for (const p of pieces) {
    if (p.id === excludeId) continue;
    if (p.kind !== "track" && p.kind !== "flex" && p.kind !== "module") continue;
    for (const c of worldConnectors(p)) {
      if (!occupied.has(`${p.id}:${c.idx}`)) out.push({ pieceId: p.id, ...c });
    }
  }
  return out;
}

export function findPiece(scene, id) {
  return scene.pieces.find((p) => p.id === id) || null;
}
