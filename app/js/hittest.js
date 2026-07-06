// hittest.js — pick the topmost piece under a world point.

import * as G from "./geometry.js";
import { centerlinePolyline, pieceStyle, pathCenterline, moduleFootprint } from "./model.js";

// worldTol: pick tolerance in mm (usually a few px worth).
export function hitTest(scene, world, worldTol) {
  // Topmost first (reverse of paint order): text over track over buildings…
  for (const kind of ["elevation", "text", "track", "flex", "structure", "road", "table", "module", "area", "room"]) {
    for (let i = scene.pieces.length - 1; i >= 0; i--) {
      const p = scene.pieces[i];
      if (p.kind !== kind) continue;
      if (hitPiece(p, world, worldTol)) return p;
    }
  }
  return null;
}

// All pieces under a world point, topmost-first (same z-order as hitTest).
export function hitTestAll(scene, world, worldTol) {
  const out = [];
  for (const kind of ["elevation", "text", "track", "flex", "structure", "road", "table", "module", "area", "room"]) {
    for (let i = scene.pieces.length - 1; i >= 0; i--) {
      const p = scene.pieces[i];
      if (p.kind !== kind) continue;
      if (hitPiece(p, world, worldTol)) out.push(p);
    }
  }
  return out;
}

export function hitPiece(p, world, worldTol) {
  if (p.kind === "track" || p.kind === "flex") {
    const tol = Math.max(worldTol, (pieceStyle(p).gauge || 16.5) * 1.1);
    const pts = centerlinePolyline(p, 6);
    for (let i = 1; i < pts.length; i++) {
      if (G.pointToSegment(world, pts[i - 1], pts[i]).dist <= tol) return true;
    }
    return false;
  }
  if (p.kind === "table") {
    if (p.points) return pointInPolygon(world, p.points);
    const local = G.inverseTransform(world, { x: p.x, y: p.y, rot: p.rot, mirror: false });
    return local.x >= -worldTol && local.y >= -worldTol && local.x <= p.w + worldTol && local.y <= p.h + worldTol;
  }
  if (p.kind === "text") {
    // approximate: near the anchor within a box scaled by text size
    const dx = world.x - p.x, dy = world.y - p.y;
    return Math.abs(dy) <= p.size * 0.8 && dx >= -p.size && dx <= p.size * Math.max(3, p.text.length * 0.6);
  }
  if (p.kind === "elevation") {
    return Math.hypot(world.x - p.x, world.y - p.y) <= Math.max(worldTol, 30);
  }
  if (p.kind === "structure") {
    const local = G.inverseTransform(world, { x: p.x, y: p.y, rot: p.rot, mirror: false });
    return local.x >= -worldTol && local.y >= -worldTol && local.x <= p.w + worldTol && local.y <= p.h + worldTol;
  }
  if (p.kind === "road") {
    const tol = Math.max(worldTol, p.width / 2);
    const pts = pathCenterline(p.nodes);
    for (let i = 1; i < pts.length; i++) if (G.pointToSegment(world, pts[i - 1], pts[i]).dist <= tol) return true;
    return false;
  }
  if (p.kind === "module") {
    return pointInPolygon(world, moduleFootprint(p));
  }
  if (p.kind === "area") {
    return pointInPolygon(world, p.points);
  }
  if (p.kind === "room") {
    for (let i = 0; i < p.points.length; i++) {
      const a = p.points[i], b = p.points[(i + 1) % p.points.length];
      if (i === p.points.length - 1 && !p.closed) break;
      if (G.pointToSegment(world, a, b).dist <= Math.max(worldTol, 20)) return true;
    }
    return false;
  }
  return false;
}

export function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if (((yi > pt.y) !== (yj > pt.y)) && (pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

// Marquee selection: pieces whose reference point / centreline intersects box.
export function hitBox(scene, box) {
  const ids = [];
  for (const p of scene.pieces) {
    let ref = null;
    if (p.kind === "track" || p.kind === "flex") {
      const pts = centerlinePolyline(p, 12);
      if (pts.some((pt) => inBox(pt, box))) ids.push(p.id);
      continue;
    } else if (p.kind === "road") {
      if (p.nodes.some((pt) => inBox(pt, box))) ids.push(p.id);
      continue;
    } else if (p.kind === "module") {
      if (moduleFootprint(p).some((pt) => inBox(pt, box))) ids.push(p.id);
      continue;
    } else if (p.kind === "table" && p.points) {
      if (p.points.some((pt) => inBox(pt, box))) ids.push(p.id);
      continue;
    } else if (p.kind === "table" || p.kind === "structure") {
      ref = { x: p.x + p.w / 2, y: p.y + p.h / 2 };
    } else if (p.kind === "text" || p.kind === "elevation") {
      ref = { x: p.x, y: p.y };
    } else if (p.kind === "area" || p.kind === "room") {
      if (p.points.some((pt) => inBox(pt, box))) ids.push(p.id);
      continue;
    }
    if (ref && inBox(ref, box)) ids.push(p.id);
  }
  return ids;
}

function inBox(p, box) {
  return p.x >= box.minx && p.x <= box.maxx && p.y >= box.miny && p.y <= box.maxy;
}
