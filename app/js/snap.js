// snap.js — grid snapping and connector-to-connector snapping.

import * as G from "./geometry.js";
import { getPart, partGeometry } from "./library.js";

export function gridSnapPoint(pt, grid) {
  if (!grid.snap || !grid.spacingMm) return pt;
  const s = grid.spacingMm;
  return { x: Math.round(pt.x / s) * s, y: Math.round(pt.y / s) * s };
}

// Compute the piece transform (x,y,rot) that mates local connector `connIdx`
// to a fixed target connector {x,y,a}. mirror is kept from the piece.
export function alignTransform(piece, connIdx, target) {
  const part = getPart(piece.partId);
  if (!part) return null;
  const g = partGeometry(part);
  const c = g.connectors[connIdx];
  if (!c) return null;
  const mirror = !!piece.mirror;
  const localA = mirror ? -c.a : c.a;
  const rot = G.normAngle((target.a + 180) - localA);
  const localPt = mirror ? { x: c.x, y: -c.y } : { x: c.x, y: c.y };
  const rotated = G.rotate(localPt, rot);
  return { x: target.x - rotated.x, y: target.y - rotated.y, rot, mirror };
}

// Try to snap a track piece to any free connector.
// `piece` is the candidate (with current x,y,rot,mirror). Returns
// { transform:{x,y,rot,mirror}, from:connIdx, to:target } or null.
export function snapTrackPiece(piece, freeConns, thresholdMm) {
  const part = getPart(piece.partId);
  if (!part) return null;
  const g = partGeometry(part);
  const t = { x: piece.x, y: piece.y, rot: piece.rot, mirror: piece.mirror };
  let best = null;
  for (let ci = 0; ci < g.connectors.length; ci++) {
    const lc = g.connectors[ci];
    const wp = G.applyTransform(lc, t);
    for (const target of freeConns) {
      const d = Math.hypot(wp.x - target.x, wp.y - target.y);
      if (d > thresholdMm) continue;
      if (!best || d < best.dist) {
        best = { dist: d, from: ci, to: target };
      }
    }
  }
  if (!best) return null;
  const transform = alignTransform(piece, best.from, best.to);
  if (!transform) return null;
  return { transform, from: best.from, to: best.to, dist: best.dist };
}

// Align a local connector {x,y,a} to a fixed target; returns {x,y,rot}.
export function alignByLocalConn(localConn, target) {
  const rot = G.normAngle((target.a + 180) - localConn.a);
  const rotated = G.rotate({ x: localConn.x, y: localConn.y }, rot);
  return { x: target.x - rotated.x, y: target.y - rotated.y, rot };
}

// Snap an entity described by local connectors + its current transform onto the
// nearest free connector. Used for modules.
export function snapByLocalConns(localConns, transform, freeConns, thresholdMm) {
  let best = null;
  for (let i = 0; i < localConns.length; i++) {
    const lc = localConns[i];
    const wp = G.applyTransform(lc, { x: transform.x, y: transform.y, rot: transform.rot, mirror: false });
    for (const target of freeConns) {
      const d = Math.hypot(wp.x - target.x, wp.y - target.y);
      if (d > thresholdMm) continue;
      if (!best || d < best.dist) best = { dist: d, from: i, to: target };
    }
  }
  if (!best) return null;
  return { transform: alignByLocalConn(localConns[best.from], best.to), from: best.from, to: best.to };
}

// Snap a free world point to the nearest free connector (for flex drawing).
export function snapPointToConnector(pt, freeConns, thresholdMm) {
  let best = null;
  for (const target of freeConns) {
    const d = Math.hypot(pt.x - target.x, pt.y - target.y);
    if (d > thresholdMm) continue;
    if (!best || d < best.dist) best = { dist: d, target };
  }
  return best ? best.target : null;
}
