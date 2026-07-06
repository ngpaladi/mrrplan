// export.js — vector SVG export and high-resolution PNG export.

import * as G from "./geometry.js";
import * as Cam from "./camera.js";
import { render, lighten, darken, trackDims, roadStyle, computeBridgeSpans, resampleByLength, textFont, gradeCrossings, treeStep, elevLabel } from "./render.js";
import { centerlinePolyline, pieceStyle, flexCenterline, MATERIALS, ROAD_STYLES, pathCenterline, worldConnectors, moduleThroughPaths, moduleFootprint, moduleStyle } from "./model.js";
import { pointInPolygon } from "./hittest.js";
import { getModule } from "./library.js";

// ---- Content bounds ----------------------------------------------------------

export function contentBBox(scene, padMm = 60) {
  let b = { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity };
  const grow = (x, y) => {
    if (x < b.minx) b.minx = x; if (y < b.miny) b.miny = y;
    if (x > b.maxx) b.maxx = x; if (y > b.maxy) b.maxy = y;
  };
  for (const p of scene.pieces) {
    if (p.kind === "track" || p.kind === "flex") {
      const w = pieceStyle(p).gauge * 1.4;
      for (const pt of centerlinePolyline(p, 10)) { grow(pt.x - w, pt.y - w); grow(pt.x + w, pt.y + w); }
    } else if (p.kind === "table" && p.points) {
      for (const pt of p.points) grow(pt.x, pt.y);
    } else if (p.kind === "table") {
      const corners = [{ x: 0, y: 0 }, { x: p.w, y: 0 }, { x: p.w, y: p.h }, { x: 0, y: p.h }];
      for (const c of corners) { const wc = G.applyTransform(c, { x: p.x, y: p.y, rot: p.rot }); grow(wc.x, wc.y); }
    } else if (p.kind === "structure") {
      const corners = [{ x: 0, y: 0 }, { x: p.w, y: 0 }, { x: p.w, y: p.h }, { x: 0, y: p.h }];
      for (const c of corners) { const wc = G.applyTransform(c, { x: p.x, y: p.y, rot: p.rot }); grow(wc.x, wc.y); }
    } else if (p.kind === "road") {
      for (const pt of p.nodes) { grow(pt.x - p.width, pt.y - p.width); grow(pt.x + p.width, pt.y + p.width); }
    } else if (p.kind === "room" || p.kind === "area") {
      for (const pt of p.points) grow(pt.x, pt.y);
    } else if (p.kind === "text") {
      grow(p.x - p.size, p.y - p.size); grow(p.x + p.size * p.text.length * 0.6, p.y + p.size);
    }
  }
  if (!isFinite(b.minx)) b = { minx: 0, miny: 0, maxx: 1000, maxy: 800 };
  return { minx: b.minx - padMm, miny: b.miny - padMm, maxx: b.maxx + padMm, maxy: b.maxy + padMm };
}

// ---- PNG (reuses the live renderer for pixel-perfect parity) -----------------

export async function exportPNG(scene, { pxPerMm = 3, maxPx = 8000, transparent = false } = {}) {
  const box = contentBBox(scene);
  let w = Math.ceil((box.maxx - box.minx) * pxPerMm);
  let h = Math.ceil((box.maxy - box.miny) * pxPerMm);
  const scaleDown = Math.min(1, maxPx / Math.max(w, h));
  w = Math.max(1, Math.floor(w * scaleDown));
  h = Math.max(1, Math.floor(h * scaleDown));
  const zoom = (w / (box.maxx - box.minx));

  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  const cam = { x: box.minx, y: box.miny, zoom };
  const bg = transparent ? "rgba(0,0,0,0)" : (scene.background || "#f4f2ec");
  render(ctx, { cam, scene: { ...scene, background: bg, grid: { ...scene.grid, show: false } }, w, h, ui: {} });
  return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

// ---- SVG (true vector, dimensions in mm) ------------------------------------

export function exportSVG(scene, { includeGrid = false, title = "" } = {}) {
  const box = contentBBox(scene);
  const W = box.maxx - box.minx, H = box.maxy - box.miny;
  const f = (n) => (Math.round(n * 100) / 100);
  const off = (p) => `${f(p.x - box.minx)},${f(p.y - box.miny)}`;
  const parts = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" ` +
    `viewBox="0 0 ${f(W)} ${f(H)}" font-family="Inter, system-ui, sans-serif">`
  );
  // Defs: soft-blend filter + a radial depth gradient per water area.
  const blend = scene.blendScenery !== false;
  const defs = [];
  // Always defined (the beach ring uses it even if area blending is off).
  defs.push(`<filter id="blend" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter>`);
  for (const p of scene.pieces) if (p.kind === "area" && p.material === "water") {
    const mat = MATERIALS.water;
    let cx = 0, cy = 0, mr = 0;
    for (const pt of p.points) { cx += pt.x - box.minx; cy += pt.y - box.miny; }
    cx /= p.points.length; cy /= p.points.length;
    for (const pt of p.points) mr = Math.max(mr, Math.hypot((pt.x - box.minx) - cx, (pt.y - box.miny) - cy));
    const dp = p.depth != null ? p.depth : 0.55;
    defs.push(
      `<radialGradient id="w-${p.id}" gradientUnits="userSpaceOnUse" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(mr * 0.98)}">` +
      `<stop offset="0" stop-color="${darken(mat.fill, 0.3 + dp * 0.3)}" stop-opacity="${fmt(Math.min(0.9, 0.15 + dp))}"/>` +
      `<stop offset="0.5" stop-color="${darken(mat.fill, 0.2 + dp * 0.18)}" stop-opacity="${fmt(Math.min(0.6, dp * 0.6))}"/>` +
      `<stop offset="1" stop-color="${darken(mat.fill, 0.2)}" stop-opacity="0"/></radialGradient>`
    );
  }
  if (defs.length) parts.push(`<defs>${defs.join("")}</defs>`);
  parts.push(`<rect x="0" y="0" width="${f(W)}" height="${f(H)}" fill="${scene.background || "#f4f2ec"}"/>`);

  if (includeGrid) parts.push(gridSVG(scene, box));

  // rooms (walls) first, then table surfaces — same paint order as the canvas.
  for (const p of scene.pieces) if (p.kind === "room") {
    const d = p.points.map((pt, i) => `${i ? "L" : "M"}${off(pt)}`).join(" ") + (p.closed ? " Z" : "");
    parts.push(`<path d="${d}" fill="rgba(120,130,150,0.06)" stroke="#8a90a0" stroke-width="5" stroke-linejoin="round"/>`);
  }
  for (const p of scene.pieces) if (p.kind === "table") {
    if (p.points) {
      const d = p.points.map((pt, i) => `${i ? "L" : "M"}${off(pt)}`).join(" ") + " Z";
      let cx = 0, cy = 0; for (const pt of p.points) { cx += pt.x - box.minx; cy += pt.y - box.miny; }
      cx /= p.points.length; cy /= p.points.length;
      parts.push(`<path d="${d}" fill="#ecdcc0" stroke="#b79b6e" stroke-width="2" stroke-linejoin="round"/>` +
        (p.name ? `<text x="${f(cx)}" y="${f(cy)}" font-size="22" fill="#6a552f" font-weight="600" text-anchor="middle" dominant-baseline="middle">${escapeXML(p.name)}</text>` : ""));
      continue;
    }
    const t = { x: p.x, y: p.y, rot: p.rot };
    const c = G.applyTransform({ x: 0, y: 0 }, t);
    parts.push(
      `<g transform="translate(${off(c)}) rotate(${f(p.rot || 0)})">` +
      `<rect x="0" y="0" width="${f(p.w)}" height="${f(p.h)}" rx="8" fill="#ecdcc0" stroke="#b79b6e" stroke-width="2"/>` +
      (p.name ? `<text x="10" y="26" font-size="22" fill="#6a552f" font-weight="600">${escapeXML(p.name)}</text>` : "") +
      `</g>`
    );
  }

  // scenery areas on top of the baseboard
  for (const p of scene.pieces) if (p.kind === "area") {
    const mat = MATERIALS[p.material] || MATERIALS.grass;
    const d = p.points.map((pt, i) => `${i ? "L" : "M"}${off(pt)}`).join(" ") + " Z";
    const filterAttr = blend ? ` filter="url(#blend)"` : "";
    const edge = blend ? "" : ` stroke="${mat.edge}" stroke-width="1.5" stroke-linejoin="round"`;
    if (p.material === "water") {
      // sandy beach ring, then water, then depth
      let cx = 0, cy = 0, mr = 0;
      for (const pt of p.points) { cx += pt.x; cy += pt.y; } cx /= p.points.length; cy /= p.points.length;
      for (const pt of p.points) mr = Math.max(mr, Math.hypot(pt.x - cx, pt.y - cy));
      const beachW = Math.max(10, Math.min(mr * 0.34, 220));
      parts.push(`<path d="${d}" fill="none" stroke="${MATERIALS.sand.fill}" stroke-width="${fmt(beachW)}" stroke-linejoin="round" filter="url(#blend)"/>`);
      parts.push(`<path d="${d}" fill="${mat.fill}"${filterAttr}/>`);
      parts.push(`<path d="${d}" fill="url(#w-${p.id})"/>`);
    } else {
      parts.push(`<path d="${d}" fill="${mat.fill}"${filterAttr}${edge}/>`);
      if (p.material === "forest") parts.push(forestTuftsSVG(p, box));
    }
    if (p.contours) parts.push(contoursSVG(p, box));
  }

  // roads: kerb, surface, edge lines, centre markings (by style)
  for (const p of scene.pieces) if (p.kind === "road") {
    const stl = roadStyle(p);
    const pts = pathCenterline(p.nodes);
    parts.push(polyPath(pts, box, stl.kerb, p.width + Math.max(2, p.width * 0.08), true));
    parts.push(polyPath(pts, box, stl.fill, p.width, true));
    if (stl.edges) {
      parts.push(offsetPath(pts, p.width * 0.4, box, "rgba(240,240,235,0.85)", Math.max(1, p.width * 0.045)));
      parts.push(offsetPath(pts, -p.width * 0.4, box, "rgba(240,240,235,0.85)", Math.max(1, p.width * 0.045)));
    }
    const dcl = pts.map((q, i) => `${i ? "L" : "M"}${fmt(q.x - box.minx)},${fmt(q.y - box.miny)}`).join(" ");
    if (stl.center === "dashed-yellow" || stl.center === "dashed-white") {
      const col = stl.center === "dashed-yellow" ? "#e8c33a" : "rgba(240,240,235,0.9)";
      parts.push(`<path d="${dcl}" fill="none" stroke="${col}" stroke-width="${fmt(Math.max(2, p.width * 0.05))}" stroke-dasharray="${fmt(p.width * 0.5)} ${fmt(p.width * 0.5)}" stroke-linecap="round"/>`);
    } else if (stl.center === "double-yellow") {
      parts.push(offsetPath(pts, p.width * 0.06, box, "#e8c33a", Math.max(1, p.width * 0.04)));
      parts.push(offsetPath(pts, -p.width * 0.06, box, "#e8c33a", Math.max(1, p.width * 0.04)));
    }
  }

  // buildings
  for (const p of scene.pieces) if (p.kind === "structure") {
    const c = G.applyTransform({ x: 0, y: 0 }, { x: p.x, y: p.y, rot: p.rot });
    parts.push(
      `<g transform="translate(${off(c)}) rotate(${f(p.rot || 0)})">` +
      `<rect x="0" y="0" width="${f(p.w)}" height="${f(p.h)}" rx="4" fill="${p.color || "#b5563f"}" stroke="#00000033" stroke-width="1"/>` +
      (p.name ? `<text x="${f(p.w / 2)}" y="${f(p.h / 2)}" font-size="${f(Math.min(p.h * 0.3, 60))}" fill="#ffffffdd" font-weight="600" text-anchor="middle" dominant-baseline="middle">${escapeXML(p.name)}</text>` : "") +
      `</g>`
    );
  }

  // modules: footprint + through-track (drawn under regular track)
  for (const p of scene.pieces) if (p.kind === "module") {
    const spec = getModule(p.moduleId), st = moduleStyle(p), fp = moduleFootprint(p);
    const dfp = fp.map((pt, i) => `${i ? "L" : "M"}${off(pt)}`).join(" ") + " Z";
    parts.push(`<path d="${dfp}" fill="#efe6d2" stroke="#3b6ea5" stroke-width="2" stroke-dasharray="7 4"/>`);
    for (const path of moduleThroughPaths(p)) parts.push(trackPathSVG(path, st, box));
    if (spec) {
      let cx = 0, cy = 0; for (const pt of fp) { cx += pt.x; cy += pt.y; } cx = cx / 4 - box.minx; cy = cy / 4 - box.miny;
      parts.push(`<text x="${fmt(cx)}" y="${fmt(cy)}" font-size="14" font-weight="600" fill="#2d3c58" text-anchor="middle" dominant-baseline="middle">${escapeXML(spec.name)}</text>`);
    }
  }

  // bridge decks (under the track)
  const bridges = computeBridgeSpans(scene);
  for (const s of bridges) {
    const d = trackDims(s.st);
    parts.push(polyPath(s.points, box, "#4a4038", d.ballastToe * 1.12, false));
  }

  // track — three passes for continuity
  const tp = scene.pieces.filter((p) => p.kind === "track" || p.kind === "flex");
  // hidden (tunnel) track: faint dashed centreline
  for (const p of tp) {
    if (!p.tunnel) continue;
    const st = pieceStyle(p); const d = trackDims(st);
    const pts = centerlinePolyline(p, 3);
    const dd = pts.map((q, i) => `${i ? "L" : "M"}${fmt(q.x - box.minx)},${fmt(q.y - box.miny)}`).join(" ");
    parts.push(`<path d="${dd}" fill="none" stroke="${st.rail}" stroke-opacity="0.45" stroke-width="${fmt(d.ballastTop * 0.5)}" stroke-dasharray="${fmt(d.ballastTop)} ${fmt(d.ballastTop * 0.8)}"/>`);
  }
  // drop shadows for raised track
  for (const p of tp) {
    if (p.tunnel || !p.elev) continue;
    const st = pieceStyle(p); const d = trackDims(st);
    const pts = centerlinePolyline(p, 3);
    const off = Math.min(30, Math.max(6, Math.abs(p.elev) * 0.15));
    parts.push(`<g transform="translate(${fmt(off * 0.5)},${fmt(off)})">${polyPath(pts, box, "rgba(20,15,10,0.28)", d.ballastToe, true)}</g>`);
  }
  // ballast (to-scale widths)
  for (const p of tp) {
    if (p.tunnel) continue;
    const st = pieceStyle(p); const d = trackDims(st);
    const pts = centerlinePolyline(p, 3);
    parts.push(polyPath(pts, box, lighten(st.ballast, 0.18), d.ballastToe, true));
    parts.push(polyPath(pts, box, st.ballast, d.ballastTop, true));
  }
  // ties
  for (const p of tp) {
    if (p.tunnel) continue;
    const st = pieceStyle(p);
    parts.push(tiesSVG(p, st, box));
  }
  // grade crossings: pave the road over the ties (rails drawn on top next)
  for (const c of gradeCrossings(scene)) {
    const d = trackDims(c.st); const style = roadStyle(c.road);
    const along = Math.max(6, (d.ballastToe / Math.max(0.35, c.sinth)) * 1.2);
    const across = Math.max(6, c.road.width);
    const ang = Math.atan2(c.dir.y, c.dir.x) * 180 / Math.PI;
    parts.push(
      `<g transform="translate(${fmt(c.x - box.minx)},${fmt(c.y - box.miny)}) rotate(${fmt(ang)})">` +
      `<rect x="${fmt(-along / 2)}" y="${fmt(-across / 2)}" width="${fmt(along)}" height="${fmt(across)}" fill="${style.fill}"/>` +
      `<path d="M${fmt(-along / 2)},${fmt(-across / 2)}L${fmt(along / 2)},${fmt(-across / 2)}M${fmt(-along / 2)},${fmt(across / 2)}L${fmt(along / 2)},${fmt(across / 2)}" stroke="rgba(255,255,255,0.5)" stroke-width="${fmt(Math.max(0.6, across * 0.03))}"/></g>`
    );
  }

  // rails
  for (const p of tp) {
    if (p.tunnel) continue;
    const st = pieceStyle(p); const d = trackDims(st);
    const pts = centerlinePolyline(p, 3);
    const rw = Math.max(0.3, d.railHead);
    parts.push(offsetPath(pts, st.gauge / 2, box, st.rail, rw));
    parts.push(offsetPath(pts, -st.gauge / 2, box, st.rail, rw));
  }

  // bridge sides (truss / girder) over the track
  for (const s of bridges) parts.push(bridgeSidesSVG(s, box));
  // tunnel portals
  parts.push(tunnelPortalsSVG(scene, box));

  // text — refined serif/sans with a soft light halo (no heavy outline)
  for (const p of scene.pieces) if (p.kind === "text") {
    const family = p.font === "sans" ? "Inter, system-ui, sans-serif" : "Georgia, 'Times New Roman', serif";
    const weight = p.bold ? 600 : 500;
    parts.push(
      `<g transform="translate(${off(p)}) rotate(${f(p.rot || 0)})">` +
      `<text font-family="${family}" font-size="${f(p.size)}" fill="${p.color || "#20242b"}" font-weight="${weight}" ` +
      `letter-spacing="${f(p.size * 0.015)}" dominant-baseline="middle" stroke="#ffffff" stroke-opacity="0.7" ` +
      `stroke-width="${f(p.size * 0.05)}" paint-order="stroke">${escapeXML(p.text)}</text></g>`
    );
  }

  // elevation markers
  for (const p of scene.pieces) if (p.kind === "elevation") {
    const label = elevLabel(p, scene);
    parts.push(
      `<g transform="translate(${fmt(p.x - box.minx)},${fmt(p.y - box.miny)})">` +
      `<path d="M0,0L-6,-11L6,-11Z" fill="#c0392b" stroke="#fff" stroke-width="1"/><circle r="2" fill="#fff"/>` +
      `<rect x="8" y="-22" width="${fmt(label.length * 7 + 9)}" height="16" rx="3" fill="rgba(255,255,255,0.94)" stroke="rgba(0,0,0,0.15)"/>` +
      `<text x="12.5" y="-13.5" font-size="11" font-weight="600" fill="#b23b2e" dominant-baseline="middle">${escapeXML(label)}</text></g>`
    );
  }

  if (title) parts.push(`<title>${escapeXML(title)}</title>`);
  parts.push("</svg>");
  return parts.join("\n");
}

function polyPath(pts, box, color, width, round) {
  if (pts.length < 2) return "";
  const d = pts.map((p, i) => `${i ? "L" : "M"}${fmt(p.x - box.minx)},${fmt(p.y - box.miny)}`).join(" ");
  const cap = round ? `stroke-linecap="round" stroke-linejoin="round"` : "";
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${fmt(width)}" ${cap}/>`;
}

function offsetPath(pts, off, box, color, width) {
  if (pts.length < 2) return "";
  const o = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    const d = G.norm(G.sub(next, prev));
    const n = { x: -d.y, y: d.x };
    o.push({ x: pts[i].x + n.x * off, y: pts[i].y + n.y * off });
  }
  return polyPath(o, box, color, width, false);
}

function bridgeSidesSVG(s, box) {
  const d = trackDims(s.st);
  const half = d.ballastToe * 0.6;
  const pts = s.points;
  const out = [];
  if (s.style === "girder") {
    out.push(offsetPath(pts, half, box, "#767c84", Math.max(2, d.tieLen * 0.24)));
    out.push(offsetPath(pts, -half, box, "#767c84", Math.max(2, d.tieLen * 0.24)));
    out.push(offsetPath(pts, half + d.tieLen * 0.12, box, "#3f4348", Math.max(0.8, d.tieLen * 0.07)));
    out.push(offsetPath(pts, -half - d.tieLen * 0.12, box, "#3f4348", Math.max(0.8, d.tieLen * 0.07)));
    return out.join("");
  }
  const panel = Math.max(d.tieLen * 2.0, 20);
  const samples = resampleByLength(pts, panel);
  const left = samples.map((q) => ({ x: q.x + q.nx * half, y: q.y + q.ny * half }));
  const right = samples.map((q) => ({ x: q.x - q.nx * half, y: q.y - q.ny * half }));
  out.push(polyPath(left, box, "#6b7178", Math.max(1.3, d.tieLen * 0.11), true));
  out.push(polyPath(right, box, "#6b7178", Math.max(1.3, d.tieLen * 0.11), true));
  const P = (p) => `${fmt(p.x - box.minx)},${fmt(p.y - box.miny)}`;
  const web = [];
  for (let i = 0; i < samples.length; i++) {
    web.push(`M${P(left[i])}L${P(right[i])}`);
    if (i < samples.length - 1) { web.push(`M${P(left[i])}L${P(right[i + 1])}`); web.push(`M${P(right[i])}L${P(left[i + 1])}`); }
  }
  out.push(`<path d="${web.join("")}" fill="none" stroke="#7b828a" stroke-width="${fmt(Math.max(0.9, d.tieLen * 0.07))}"/>`);
  return out.join("");
}

function trackPathSVG(pts, st, box) {
  if (pts.length < 2) return "";
  const d = trackDims(st);
  const out = [];
  // butt caps (flush module ends) but round joins (smooth arcs)
  const dstr = pts.map((p, i) => `${i ? "L" : "M"}${fmt(p.x - box.minx)},${fmt(p.y - box.miny)}`).join(" ");
  out.push(`<path d="${dstr}" fill="none" stroke="${lighten(st.ballast, 0.18)}" stroke-width="${fmt(d.ballastToe)}" stroke-linejoin="round" stroke-linecap="butt"/>`);
  out.push(`<path d="${dstr}" fill="none" stroke="${st.ballast}" stroke-width="${fmt(d.ballastTop)}" stroke-linejoin="round" stroke-linecap="butt"/>`);
  out.push(tiesAlongSVG(pts, st, box));
  const rw = Math.max(0.3, d.railHead);
  out.push(offsetPath(pts, st.gauge / 2, box, st.rail, rw));
  out.push(offsetPath(pts, -st.gauge / 2, box, st.rail, rw));
  return out.join("");
}

function tiesSVG(piece, st, box) {
  return tiesAlongSVG(centerlinePolyline(piece, 3), st, box);
}

function tiesAlongSVG(pts, st, box) {
  if (pts.length < 2) return "";
  const d = trackDims(st);
  const spacing = d.tieSpacing;
  const half = d.tieLen / 2;
  const width = d.tieWidth;
  const lines = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const L = G.dist(a, b); if (L < 1e-3) continue;
    const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    const n = { x: -d.y, y: d.x };
    let t = acc;
    while (t < L) {
      const cx = a.x + d.x * t, cy = a.y + d.y * t;
      lines.push(`M${fmt(cx + n.x * half - box.minx)},${fmt(cy + n.y * half - box.miny)}L${fmt(cx - n.x * half - box.minx)},${fmt(cy - n.y * half - box.miny)}`);
      t += spacing;
    }
    acc = t - L;
  }
  return `<path d="${lines.join("")}" stroke="${st.tie}" stroke-width="${fmt(width)}" fill="none"/>`;
}

function gridSVG(scene, box) {
  const s = scene.grid.spacingMm; if (!s) return "";
  const W = box.maxx - box.minx, H = box.maxy - box.miny;
  const lines = [];
  const x0 = Math.ceil(box.minx / s) * s;
  for (let x = x0; x <= box.maxx; x += s) lines.push(`M${fmt(x - box.minx)},0L${fmt(x - box.minx)},${fmt(H)}`);
  const y0 = Math.ceil(box.miny / s) * s;
  for (let y = y0; y <= box.maxy; y += s) lines.push(`M0,${fmt(y - box.miny)}L${fmt(W)},${fmt(y - box.miny)}`);
  return `<path d="${lines.join("")}" stroke="#e2ddd0" stroke-width="0.5" fill="none"/>`;
}

function forestTuftsSVG(area, box) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of area.points) { minx = Math.min(minx, p.x); miny = Math.min(miny, p.y); maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y); }
  const step = treeStep(area.treeDensity), r = step * 0.4;
  const circles = [];
  for (let x = minx; x <= maxx; x += step) {
    for (let y = miny; y <= maxy; y += step) {
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; const jx = (h - Math.floor(h)) * 2 - 1;
      const h2 = Math.sin(x * 39.346 + y * 11.135) * 24634.6345; const jy = (h2 - Math.floor(h2)) * 2 - 1;
      const wx = x + jx * step * 0.75, wy = y + jy * step * 0.75;
      if (!pointInPolygon({ x: wx, y: wy }, area.points)) continue;
      const col = jx > 0.2 ? "#37602c" : (jx < -0.2 ? "#639151" : "#4e7d40");
      circles.push(`<circle cx="${fmt(wx - box.minx)}" cy="${fmt(wy - box.miny)}" r="${fmt(r * (0.8 + Math.abs(jy) * 0.5))}" fill="${col}"/>`);
    }
  }
  return circles.join("");
}

function contoursSVG(a, box) {
  let cx = 0, cy = 0; for (const pt of a.points) { cx += pt.x; cy += pt.y; } cx /= a.points.length; cy /= a.points.length;
  const rings = [];
  for (let k = 1; k <= a.contours; k++) {
    const fr = 1 - k / (a.contours + 1);
    rings.push(a.points.map((pt, i) => `${i ? "L" : "M"}${fmt(cx + (pt.x - cx) * fr - box.minx)},${fmt(cy + (pt.y - cy) * fr - box.miny)}`).join(" ") + " Z");
  }
  return `<path d="${rings.join(" ")}" fill="none" stroke="rgba(90,70,42,0.4)" stroke-width="1.2"/>`;
}

function tunnelPortalsSVG(scene, box) {
  const track = scene.pieces.filter((p) => p.kind === "track" || p.kind === "flex");
  const tun = [], day = [];
  for (const p of track) { const st = pieceStyle(p); for (const c of worldConnectors(p)) (p.tunnel ? tun : day).push({ x: c.x, y: c.y, a: c.a, st }); }
  if (!tun.length) return "";
  const out = [];
  for (const t of tun) {
    if (!day.some((dn) => Math.hypot(t.x - dn.x, t.y - dn.y) <= 2)) continue;
    const d = trackDims(t.st);
    const across = Math.max(6, d.ballastToe * 1.5), depth = Math.max(3, d.ballastToe * 0.42), open = Math.max(3, d.ballastTop);
    out.push(
      `<g transform="translate(${fmt(t.x - box.minx)},${fmt(t.y - box.miny)}) rotate(${fmt(t.a)})">` +
      `<rect x="${fmt(-depth / 2)}" y="${fmt(-across / 2)}" width="${fmt(depth)}" height="${fmt(across)}" rx="2" fill="#5a534c"/>` +
      `<rect x="${fmt(-depth / 2)}" y="${fmt(-open / 2)}" width="${fmt(depth)}" height="${fmt(open)}" rx="1.5" fill="#26231f"/></g>`
    );
  }
  return out.join("");
}

function fmt(n) { return Math.round(n * 100) / 100; }
function escapeXML(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[c]));
}
