// render.js — Canvas2D renderer. Draws grid, tables, rooms, track (ballast +
// ties + rails), text, selection, snapping hints. Tuned for a clean,
// print-quality look at any zoom.

import * as G from "./geometry.js";
import * as Cam from "./camera.js";
import { worldSegments, flexCenterline, worldConnectors, pieceStyle, centerlinePolyline, pathCenterline, moduleThroughPaths, moduleFootprint, moduleStyle } from "./model.js";
import { getPart, scaleRatio, getModule } from "./library.js";
import { MATERIALS, ROAD_STYLES } from "./model.js";
import { pointInPolygon } from "./hittest.js";
import { formatLength } from "./units.js";

const THEME = {
  paper: "#f4f2ec",
  gridMinor: "#e2ddd0",
  gridMajor: "#cfc7b4",
  gridAxis: "#b7ad96",
  accent: "#2f7dd1",
  accentSoft: "rgba(47,125,209,0.22)",
  free: "#d9822b",
  snapGood: "#2fa24a",
  tableFill: "#e7d8bf",
  tableEdge: "#b79b6e",
  tableTop: "#f1e7d3",
  roomFill: "rgba(120,130,150,0.06)",
  roomWall: "#8a90a0",
  text: "#20242b",
  shadow: "rgba(40,35,25,0.18)",
};

export function themeColor(k) { return THEME[k]; }

export function lighten(hex, amt) { return mix(hex, "#ffffff", amt); }
export function darken(hex, amt) { return mix(hex, "#000000", amt); }
function mix(a, b, t) {
  const ca = hex2rgb(a), cb = hex2rgb(b);
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * t);
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * t);
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t);
  return `rgb(${r},${g},${bl})`;
}
function hex2rgb(h) {
  h = h.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
// rgba() from a hex or rgb() colour string.
function rgba(color, alpha) {
  let r, g, b;
  if (color.startsWith("rgb")) { [r, g, b] = color.match(/\d+/g).map(Number); }
  else { [r, g, b] = hex2rgb(color); }
  return `rgba(${r},${g},${b},${alpha})`;
}

// Main entry. `view` bundles everything the frame needs.
export function render(ctx, view) {
  const { cam, scene, w, h, ui = {} } = view;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = scene.background || THEME.paper;
  ctx.fillRect(0, 0, w, h);

  if (scene.grid.show) drawGrid(ctx, cam, w, h, scene.grid);

  // Layers: room walls, table surfaces, scenery areas, buildings, then track.
  for (const p of scene.pieces) if (p.kind === "room") drawRoom(ctx, cam, p, view);
  for (const p of scene.pieces) if (p.kind === "table") drawTable(ctx, cam, p, view);
  for (const p of scene.pieces) if (p.kind === "module") drawModuleFootprint(ctx, cam, p);
  for (const p of scene.pieces) if (p.kind === "area") drawArea(ctx, cam, p, view);
  for (const p of scene.pieces) if (p.kind === "road") drawRoad(ctx, cam, p, view);
  for (const p of scene.pieces) if (p.kind === "structure") drawStructure(ctx, cam, p, view);

  // Bridges where track crosses water: deck under the track, structure over it.
  const bridges = computeBridgeSpans(scene);
  drawBridgeDecks(ctx, cam, bridges);
  for (const p of scene.pieces) if (p.kind === "module") for (const path of moduleThroughPaths(p)) drawTrackPath(ctx, cam, path, moduleStyle(p));
  drawTrackLayers(ctx, cam, scene, view);
  drawBridgeSides(ctx, cam, bridges);
  drawTunnelPortals(ctx, cam, scene);

  for (const p of scene.pieces) if (p.kind === "text") drawText(ctx, cam, p, view);
  for (const p of scene.pieces) if (p.kind === "elevation") drawElevation(ctx, cam, p, scene);

  // Free connector affordances.
  if (ui.showFree && ui.freeConns) drawFreeConnectors(ctx, cam, ui.freeConns);

  // Ghost (piece being placed) + snap hint.
  if (ui.ghost) drawGhost(ctx, cam, ui.ghost, view);
  if (ui.moduleGhost) {
    ctx.save(); ctx.globalAlpha = 0.6;
    drawModuleFootprint(ctx, cam, ui.moduleGhost);
    for (const path of moduleThroughPaths(ui.moduleGhost)) drawTrackPath(ctx, cam, path, moduleStyle(ui.moduleGhost));
    ctx.restore();
    for (const c of worldConnectors(ui.moduleGhost)) { const s = Cam.toScreen(cam, c); ctx.beginPath(); ctx.arc(s.x, s.y, 3.5, 0, Math.PI * 2); ctx.fillStyle = THEME.accent; ctx.fill(); }
  }
  if (ui.snapTarget) drawSnapTarget(ctx, cam, ui.snapTarget);

  // Flex drawing preview.
  if (ui.flexPreview) drawFlexPreview(ctx, cam, ui.flexPreview);

  // Rubber-band shapes (table/room/measure).
  if (ui.rubber) drawRubber(ctx, cam, ui.rubber, view);
  if (ui.measure) drawMeasure(ctx, cam, ui.measure, view);
  if (ui.segLabel) drawSegLabel(ctx, cam, ui.segLabel);

  // Selection highlight.
  if (ui.selection && ui.selection.size) drawSelection(ctx, cam, scene, ui.selection);

  ctx.restore();
}

// ---- Grid -------------------------------------------------------------------

function drawGrid(ctx, cam, w, h, grid) {
  const minor = grid.spacingMm;
  if (!minor) return;
  let major = grid.majorMm && grid.majorMm > minor ? grid.majorMm : minor * 10;
  const tl = Cam.toWorld(cam, { x: 0, y: 0 });
  const br = Cam.toWorld(cam, { x: w, y: h });

  // Minor lines — only when they're not denser than ~5px apart.
  if (minor * cam.zoom >= 5) drawGridSet(ctx, cam, minor, tl, br, w, h, THEME.gridMinor, 1);
  // Major (bold) lines — coarsen automatically if the layout is zoomed way out.
  while (major * cam.zoom < 6) major *= (Number.isInteger(major / minor) ? 2 : 5);
  drawGridSet(ctx, cam, major, tl, br, w, h, THEME.gridMajor, 1.25);
  // Axes through the origin.
  if (tl.x <= 0 && br.x >= 0) { const sx = (0 - cam.x) * cam.zoom; line(ctx, sx, 0, sx, h, THEME.gridAxis, 1.5); }
  if (tl.y <= 0 && br.y >= 0) { const sy = (0 - cam.y) * cam.zoom; line(ctx, 0, sy, w, sy, THEME.gridAxis, 1.5); }
}

function drawGridSet(ctx, cam, spacing, tl, br, w, h, color, lw) {
  ctx.strokeStyle = color; ctx.lineWidth = lw;
  const x0 = Math.floor(tl.x / spacing) * spacing;
  ctx.beginPath();
  for (let x = x0; x <= br.x; x += spacing) { const sx = (x - cam.x) * cam.zoom; ctx.moveTo(sx, 0); ctx.lineTo(sx, h); }
  const y0 = Math.floor(tl.y / spacing) * spacing;
  for (let y = y0; y <= br.y; y += spacing) { const sy = (y - cam.y) * cam.zoom; ctx.moveTo(0, sy); ctx.lineTo(w, sy); }
  ctx.stroke();
}

function line(ctx, x1, y1, x2, y2, color, lw) {
  ctx.strokeStyle = color; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

// ---- Tables & rooms ---------------------------------------------------------

function drawTable(ctx, cam, t, view) {
  if (t.points) return drawTablePoly(ctx, cam, t, view);
  ctx.save();
  const c = Cam.toScreen(cam, { x: t.x, y: t.y });
  ctx.translate(c.x, c.y);
  ctx.rotate((t.rot || 0) * G.DEG);
  const w = t.w * cam.zoom, h = t.h * cam.zoom;
  // Shadow
  ctx.shadowColor = THEME.shadow;
  ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
  ctx.fillStyle = THEME.tableFill;
  roundRect(ctx, 0, 0, w, h, Math.min(10, w * 0.03));
  ctx.fill();
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  // Top highlight band
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, THEME.tableTop);
  grad.addColorStop(0.5, THEME.tableFill);
  grad.addColorStop(1, mix(THEME.tableFill, "#000", 0.06));
  ctx.fillStyle = grad;
  roundRect(ctx, 0, 0, w, h, Math.min(10, w * 0.03));
  ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = THEME.tableEdge; ctx.stroke();
  if (t.name) {
    ctx.fillStyle = "rgba(80,66,40,0.75)";
    ctx.font = `600 ${Math.max(11, Math.min(20, h * 0.09))}px 'Inter', system-ui, sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillText(t.name, 8, 6);
  }
  ctx.restore();
}

function drawTablePoly(ctx, cam, t, view) {
  if (t.points.length < 2) return;
  ctx.save();
  let miny = Infinity, maxy = -Infinity, sx = 0, sy = 0;
  const pts = t.points.map((p) => { const s = Cam.toScreen(cam, p); miny = Math.min(miny, s.y); maxy = Math.max(maxy, s.y); sx += s.x; sy += s.y; return s; });
  const path = () => { ctx.beginPath(); pts.forEach((s, i) => (i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y))); ctx.closePath(); };
  ctx.shadowColor = THEME.shadow; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
  ctx.fillStyle = THEME.tableFill; path(); ctx.fill();
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  const grad = ctx.createLinearGradient(0, miny, 0, maxy || miny + 1);
  grad.addColorStop(0, THEME.tableTop);
  grad.addColorStop(0.5, THEME.tableFill);
  grad.addColorStop(1, mix(THEME.tableFill, "#000", 0.06));
  ctx.fillStyle = grad; path(); ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = THEME.tableEdge; ctx.lineJoin = "round"; ctx.stroke();
  if (t.name) {
    ctx.fillStyle = "rgba(80,66,40,0.75)";
    ctx.font = `600 ${Math.max(11, Math.min(20, (maxy - miny) * 0.08))}px 'Inter', system-ui, sans-serif`;
    ctx.textBaseline = "middle"; ctx.textAlign = "center";
    ctx.fillText(t.name, sx / pts.length, sy / pts.length);
    ctx.textAlign = "start";
  }
  ctx.restore();
}

function drawModuleFootprint(ctx, cam, m) {
  const pts = moduleFootprint(m);
  if (pts.length < 4) return;
  const spec = getModule(m.moduleId);
  ctx.save();
  const sp = pts.map((p) => Cam.toScreen(cam, p));
  ctx.beginPath(); sp.forEach((s, i) => (i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y))); ctx.closePath();
  ctx.shadowColor = THEME.shadow; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#efe6d2"; ctx.fill();
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = 2; ctx.strokeStyle = "#3b6ea5"; ctx.setLineDash([7, 4]); ctx.stroke(); ctx.setLineDash([]);
  if (spec) {
    let cx = 0, cy = 0; for (const s of sp) { cx += s.x; cy += s.y; } cx /= sp.length; cy /= sp.length;
    ctx.fillStyle = "rgba(45,60,88,0.75)";
    ctx.font = "600 12px 'Inter', system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    ctx.fillText(spec.name, cx, cy - 2);
    ctx.font = "10px 'Inter', system-ui, sans-serif"; ctx.textBaseline = "top";
    ctx.fillText(`${spec.system} · ${spec.scale}`, cx, cy + 2);
    ctx.textAlign = "start";
  }
  ctx.restore();
}

function drawRoom(ctx, cam, r, view) {
  if (r.points.length < 2) return;
  ctx.save();
  ctx.beginPath();
  r.points.forEach((p, i) => {
    const s = Cam.toScreen(cam, p);
    i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y);
  });
  if (r.closed) ctx.closePath();
  ctx.fillStyle = THEME.roomFill;
  if (r.closed) ctx.fill();
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(3, 6 * cam.zoom * 0.5 + 2);
  ctx.strokeStyle = THEME.roomWall;
  ctx.stroke();
  ctx.restore();
}

function drawArea(ctx, cam, a, view) {
  if (a.points.length < 3) return;
  const mat = MATERIALS[a.material] || MATERIALS.grass;
  const blend = !view.scene || view.scene.blendScenery !== false;
  const sp = a.points.map((p) => Cam.toScreen(cam, p));
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, cx = 0, cy = 0;
  for (const s of sp) { minx = Math.min(minx, s.x); miny = Math.min(miny, s.y); maxx = Math.max(maxx, s.x); maxy = Math.max(maxy, s.y); cx += s.x; cy += s.y; }
  cx /= sp.length; cy /= sp.length;
  const path = () => { ctx.beginPath(); sp.forEach((s, i) => (i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y))); ctx.closePath(); };

  let maxR = 0;
  for (const s of sp) maxR = Math.max(maxR, Math.hypot(s.x - cx, s.y - cy));
  // Per-shape blend amount (0..1) overrides the scene default for gradual edges.
  const maxBlur = Math.min(28, Math.max(8, maxR * 0.24));
  const frac = a.blend != null ? a.blend : (blend ? 0.5 : 0);
  const blurPx = frac * maxBlur;

  ctx.save();
  ctx.lineJoin = "round"; ctx.lineCap = "round";

  // Water: a sandy beach ring straddling the shore, drawn first so the water
  // covers its inner half and a soft sand band remains against the land.
  if (mat.deep) {
    const beach = Math.max(5, Math.min(maxR * 0.18, 70));
    ctx.filter = `blur(${Math.max(3, beach * 0.35)}px)`;
    path(); ctx.strokeStyle = MATERIALS.sand ? MATERIALS.sand.fill : "#dccaa0";
    ctx.lineWidth = beach; ctx.stroke();
    ctx.filter = "none";
  }

  // Soft, blended edges: blur the base fill so neighbouring areas melt together
  // instead of meeting at a hard line.
  ctx.filter = blend ? `blur(${blurPx}px)` : "none";
  if (mat.deep) {
    const g = ctx.createLinearGradient(0, miny, 0, maxy || miny + 1);
    g.addColorStop(0, lighten(mat.fill, 0.2));
    g.addColorStop(1, darken(mat.fill, 0.06));
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = mat.fill;
  }
  path(); ctx.fill();
  ctx.filter = "none";

  // Water depth: darken the interior so the centre reads as deeper water.
  if (mat.deep) {
    path(); ctx.save(); ctx.clip();
    const dp = a.depth != null ? a.depth : 0.55;
    const rg = ctx.createRadialGradient(cx, cy, maxR * 0.06, cx, cy, maxR * 0.98);
    rg.addColorStop(0, rgba(darken(mat.fill, 0.3 + dp * 0.3), Math.min(0.9, 0.15 + dp)));
    rg.addColorStop(0.5, rgba(darken(mat.fill, 0.2 + dp * 0.18), Math.min(0.6, dp * 0.6)));
    rg.addColorStop(1, rgba(darken(mat.fill, 0.2), 0));
    ctx.fillStyle = rg;
    ctx.fillRect(minx - 4, miny - 4, (maxx - minx) + 8, (maxy - miny) + 8);
    ctx.restore();
  } else if (!blend) {
    path(); ctx.lineWidth = 1.5; ctx.strokeStyle = mat.edge; ctx.stroke();
  }

  if (a.material === "forest") { path(); drawForestTufts(ctx, cam, a); }
  if (a.contours) drawContours(ctx, sp, cx, cy, a.contours);
  ctx.restore();
}

// Topographic contour rings (inset toward the centroid) to suggest a hill.
function drawContours(ctx, sp, cx, cy, n) {
  ctx.save();
  ctx.filter = "none";
  ctx.strokeStyle = "rgba(90,70,42,0.4)"; ctx.lineWidth = 1; ctx.setLineDash([]);
  ctx.lineJoin = "round";
  for (let k = 1; k <= n; k++) {
    const fr = 1 - k / (n + 1);
    ctx.beginPath();
    sp.forEach((s, i) => { const x = cx + (s.x - cx) * fr, y = cy + (s.y - cy) * fr; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
}

// Map a 0..1 density to a tree spacing in mm (dense = small spacing).
export function treeStep(density) {
  const d = density == null ? 0.75 : density;
  return Math.max(42, 165 - d * 118);
}

function drawForestTufts(ctx, cam, a) {
  ctx.save();
  ctx.clip();
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of a.points) { minx = Math.min(minx, p.x); miny = Math.min(miny, p.y); maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y); }
  const step = treeStep(a.treeDensity); // mm between trees
  const rPx = Math.max(2.2, step * 0.4 * cam.zoom);
  for (let x = minx; x <= maxx; x += step) {
    for (let y = miny; y <= maxy; y += step) {
      const j = hashJitter(x, y);
      const wx = x + j.x * step * 0.75, wy = y + j.y * step * 0.75;
      const s = Cam.toScreen(cam, { x: wx, y: wy });
      ctx.beginPath(); ctx.arc(s.x, s.y, rPx * (0.8 + Math.abs(j.y) * 0.5), 0, Math.PI * 2);
      ctx.fillStyle = j.x > 0.2 ? "#37602c" : (j.x < -0.2 ? "#639151" : "#4e7d40");
      ctx.fill();
    }
  }
  ctx.restore();
}
function hashJitter(x, y) {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  const f = h - Math.floor(h);
  const h2 = Math.sin(x * 39.346 + y * 11.135) * 24634.6345;
  const f2 = h2 - Math.floor(h2);
  return { x: f * 2 - 1, y: f2 * 2 - 1 };
}

export function roadStyle(r) {
  // Back-compat: older roads stored `color`/`center` instead of a style key.
  if (r.style && ROAD_STYLES[r.style]) return ROAD_STYLES[r.style];
  if (r.color || r.center != null) {
    return { fill: r.color || "#8f9296", kerb: darken(r.color || "#8f9296", 0.32),
             center: r.center === false ? "none" : "dashed-yellow", edges: false };
  }
  return ROAD_STYLES.paved;
}

function drawRoad(ctx, cam, r, view) {
  const pts = pathCenterline(r.nodes);
  if (pts.length < 2) return;
  const style = roadStyle(r);
  const w = r.width * cam.zoom;
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  // kerb / shoulder
  ctx.strokeStyle = style.kerb; ctx.lineWidth = w + Math.max(1.5, w * 0.08);
  strokePolyline(ctx, cam, pts);
  // surface
  ctx.strokeStyle = style.fill; ctx.lineWidth = w;
  strokePolyline(ctx, cam, pts);
  // white edge lines (highway)
  if (style.edges && w > 10) {
    ctx.strokeStyle = "rgba(240,240,235,0.85)"; ctx.lineWidth = Math.max(1, w * 0.045);
    strokeOffsetPolyline(ctx, cam, pts, r.width * 0.4);
    strokeOffsetPolyline(ctx, cam, pts, -r.width * 0.4);
  }
  // centre-line markings
  if (w > 8) drawRoadCenter(ctx, cam, pts, style.center, w, r.width);
  ctx.restore();
}

function drawRoadCenter(ctx, cam, pts, kind, w, widthMm) {
  if (!kind || kind === "none") return;
  if (kind === "dashed-yellow" || kind === "dashed-white") {
    ctx.strokeStyle = kind === "dashed-yellow" ? "#e8c33a" : "rgba(240,240,235,0.9)";
    ctx.lineWidth = Math.max(1, w * 0.05);
    ctx.setLineDash([w * 0.5, w * 0.5]);
    strokePolyline(ctx, cam, pts);
    ctx.setLineDash([]);
  } else if (kind === "double-yellow") {
    ctx.strokeStyle = "#e8c33a"; ctx.lineWidth = Math.max(0.8, w * 0.04);
    strokeOffsetPolyline(ctx, cam, pts, widthMm * 0.06);
    strokeOffsetPolyline(ctx, cam, pts, -widthMm * 0.06);
  }
}

// ---- Bridges (where track crosses water) ------------------------------------

export function computeBridgeSpans(scene) {
  const waters = scene.pieces.filter((p) => p.kind === "area" && p.material === "water");
  if (!waters.length) return [];
  const def = scene.bridgeStyle || "truss";
  const spans = [];
  for (const p of scene.pieces) {
    if (p.kind !== "track" && p.kind !== "flex") continue;
    const st = pieceStyle(p);
    const tie = trackDims(st).tieLen;
    const pts = centerlinePolyline(p, 10);
    const inside = pts.map((pt) => {
      for (let i = 0; i < waters.length; i++) if (pointInPolygon(pt, waters[i].points)) return i;
      return -1;
    });
    let i = 0;
    while (i < pts.length) {
      if (inside[i] < 0) { i++; continue; }
      const area = inside[i];
      let j = i;
      while (j + 1 < pts.length && inside[j + 1] === area) j++;
      const style = waters[area].bridge || def;
      if (style !== "none" && j > i) {
        // Extend to the shore only where the track truly enters/leaves the water
        // (a big abutment); at a mid-water piece boundary keep it flush so the
        // deck stays continuous all the way across the pond.
        const shore = Math.max(24, tie * 1.8);
        const extStart = i > 0 ? shore : tie * 0.15;
        const extEnd = j < pts.length - 1 ? shore : tie * 0.15;
        spans.push({ points: extendSpan(pts.slice(i, j + 1), extStart, extEnd), style, st });
      }
      i = j + 1;
    }
  }
  return spans;
}

function extendSpan(pts, extStart, extEnd) {
  if (pts.length < 2) return pts;
  const t0 = G.norm(G.sub(pts[0], pts[1]));
  const tN = G.norm(G.sub(pts[pts.length - 1], pts[pts.length - 2]));
  return [{ x: pts[0].x + t0.x * extStart, y: pts[0].y + t0.y * extStart }, ...pts,
    { x: pts[pts.length - 1].x + tN.x * extEnd, y: pts[pts.length - 1].y + tN.y * extEnd }];
}

function drawBridgeDecks(ctx, cam, spans) {
  ctx.save();
  ctx.lineCap = "butt"; ctx.lineJoin = "round";
  for (const s of spans) {
    const d = trackDims(s.st);
    ctx.strokeStyle = "#4a4038";
    ctx.lineWidth = Math.max(3, d.ballastToe * 1.12 * cam.zoom);
    strokePolyline(ctx, cam, s.points);
  }
  ctx.restore();
}

function drawBridgeSides(ctx, cam, spans) {
  ctx.save();
  for (const s of spans) {
    const d = trackDims(s.st);
    const half = d.ballastToe * 0.6;
    if (s.style === "girder") drawGirder(ctx, cam, s.points, half, d);
    else drawTruss(ctx, cam, s.points, half, d);
  }
  ctx.restore();
}

function drawGirder(ctx, cam, pts, half, d) {
  ctx.lineCap = "butt";
  ctx.strokeStyle = "#767c84"; ctx.lineWidth = Math.max(2, d.tieLen * 0.24 * cam.zoom);
  strokeOffsetPolyline(ctx, cam, pts, half);
  strokeOffsetPolyline(ctx, cam, pts, -half);
  ctx.strokeStyle = "#3f4348"; ctx.lineWidth = Math.max(0.8, d.tieLen * 0.07 * cam.zoom);
  strokeOffsetPolyline(ctx, cam, pts, half + d.tieLen * 0.12);
  strokeOffsetPolyline(ctx, cam, pts, -half - d.tieLen * 0.12);
}

// Through-truss seen from above: two side chords + top lateral bracing
// (transverse members and X-braces spanning across over the track).
function drawTruss(ctx, cam, pts, half, d) {
  const panel = Math.max(d.tieLen * 2.0, 20);
  const samples = resampleByLength(pts, panel);
  if (samples.length < 2) return drawGirder(ctx, cam, pts, half, d);
  const left = samples.map((s) => ({ x: s.x + s.nx * half, y: s.y + s.ny * half }));
  const right = samples.map((s) => ({ x: s.x - s.nx * half, y: s.y - s.ny * half }));
  ctx.strokeStyle = "#6b7178"; ctx.lineCap = "round"; ctx.lineJoin = "round";
  // side chords
  ctx.lineWidth = Math.max(1.3, d.tieLen * 0.11 * cam.zoom);
  strokePolyline(ctx, cam, left);
  strokePolyline(ctx, cam, right);
  // top lateral bracing across the deck
  ctx.strokeStyle = "#7b828a";
  ctx.lineWidth = Math.max(0.9, d.tieLen * 0.07 * cam.zoom);
  ctx.beginPath();
  for (let i = 0; i < samples.length; i++) {
    const l = Cam.toScreen(cam, left[i]), r = Cam.toScreen(cam, right[i]);
    ctx.moveTo(l.x, l.y); ctx.lineTo(r.x, r.y);                 // transverse strut
    if (i < samples.length - 1) {                               // X cross-bracing
      const l2 = Cam.toScreen(cam, left[i + 1]), r2 = Cam.toScreen(cam, right[i + 1]);
      ctx.moveTo(l.x, l.y); ctx.lineTo(r2.x, r2.y);
      ctx.moveTo(r.x, r.y); ctx.lineTo(l2.x, l2.y);
    }
  }
  ctx.stroke();
}

// Resample a polyline to even arc-length spacing, returning position + unit normal.
export function resampleByLength(pts, spacing) {
  const out = [];
  if (pts.length < 2) return out;
  const t0 = G.norm(G.sub(pts[1], pts[0]));
  out.push({ x: pts[0].x, y: pts[0].y, nx: -t0.y, ny: t0.x });
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const segLen = G.dist(a, b);
    if (segLen < 1e-6) continue;
    const t = { x: (b.x - a.x) / segLen, y: (b.y - a.y) / segLen };
    let dpos = spacing - carry;
    while (dpos <= segLen) { out.push({ x: a.x + t.x * dpos, y: a.y + t.y * dpos, nx: -t.y, ny: t.x }); dpos += spacing; }
    carry = segLen - (dpos - spacing);
  }
  const n = pts.length;
  const tL = G.norm(G.sub(pts[n - 1], pts[n - 2]));
  out.push({ x: pts[n - 1].x, y: pts[n - 1].y, nx: -tL.y, ny: tL.x });
  return out;
}

// Tunnel portals: a stone facing wherever hidden track meets daylight track.
function tunnelPortals(scene) {
  const track = scene.pieces.filter((p) => p.kind === "track" || p.kind === "flex");
  const tunnelConns = [], dayConns = [];
  for (const p of track) {
    const st = pieceStyle(p);
    for (const c of worldConnectors(p)) (p.tunnel ? tunnelConns : dayConns).push({ x: c.x, y: c.y, a: c.a, st });
  }
  if (!tunnelConns.length) return [];
  const portals = [];
  for (const t of tunnelConns) {
    for (const dn of dayConns) {
      if (Math.hypot(t.x - dn.x, t.y - dn.y) <= 2) { portals.push(t); break; }
    }
  }
  return portals;
}

function drawTunnelPortals(ctx, cam, scene) {
  const portals = tunnelPortals(scene);
  if (!portals.length) return;
  ctx.save();
  for (const p of portals) {
    const d = trackDims(p.st);
    const s = Cam.toScreen(cam, p);
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(p.a * G.DEG);
    const across = Math.max(6, d.ballastToe * 1.5 * cam.zoom);
    const depth = Math.max(3, d.ballastToe * 0.42 * cam.zoom);
    ctx.fillStyle = "#5a534c";
    roundRect(ctx, -depth / 2, -across / 2, depth, across, 2); ctx.fill();
    ctx.fillStyle = "#26231f";
    const opening = Math.max(3, d.ballastTop * cam.zoom);
    roundRect(ctx, -depth / 2, -opening / 2, depth, opening, 1.5); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawStructure(ctx, cam, b, view) {
  ctx.save();
  const c = Cam.toScreen(cam, { x: b.x, y: b.y });
  ctx.translate(c.x, c.y);
  ctx.rotate((b.rot || 0) * G.DEG);
  const w = b.w * cam.zoom, h = b.h * cam.zoom;
  ctx.shadowColor = THEME.shadow; ctx.shadowBlur = 9; ctx.shadowOffsetY = 4;
  ctx.fillStyle = b.color || "#b5563f";
  roundRect(ctx, 0, 0, w, h, Math.min(4, w * 0.04));
  ctx.fill();
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  // roof shading
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, lighten(b.color || "#b5563f", 0.14));
  g.addColorStop(1, darken(b.color || "#b5563f", 0.14));
  ctx.fillStyle = g; roundRect(ctx, 0, 0, w, h, Math.min(4, w * 0.04)); ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = darken(b.color || "#b5563f", 0.28); ctx.stroke();
  if (b.name && w > 30) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = `600 ${Math.max(9, Math.min(15, h * 0.16))}px 'Inter', system-ui, sans-serif`;
    ctx.textBaseline = "middle"; ctx.textAlign = "center";
    ctx.fillText(b.name, w / 2, h / 2);
    ctx.textAlign = "start";
  }
  ctx.restore();
}

export function textFont(t, px) {
  const family = t.font === "sans" ? "'Inter', system-ui, sans-serif" : "Georgia, 'Times New Roman', 'Playfair Display', serif";
  const weight = t.bold ? 600 : 500;
  return `${weight} ${px}px ${family}`;
}

function drawText(ctx, cam, t, view) {
  ctx.save();
  const c = Cam.toScreen(cam, { x: t.x, y: t.y });
  ctx.translate(c.x, c.y);
  ctx.rotate((t.rot || 0) * G.DEG);
  const px = Math.max(9, t.size * cam.zoom);
  ctx.font = textFont(t, px);
  ctx.textBaseline = "middle";
  ctx.textAlign = t.align || "left";
  if ("letterSpacing" in ctx) { try { ctx.letterSpacing = `${px * 0.015}px`; } catch (e) { /* older */ } }
  // Soft light halo for legibility — no heavy outline.
  ctx.shadowColor = "rgba(255,255,255,0.9)";
  ctx.shadowBlur = Math.max(2, px * 0.16);
  ctx.fillStyle = t.color || THEME.text;
  ctx.fillText(t.text, 0, 0);
  ctx.fillText(t.text, 0, 0);
  ctx.shadowBlur = 0;
  ctx.restore();
}

export function elevLabel(m, scene) {
  if (m.label) return m.label;
  const metric = /mm|cm|^m$|scale-m/.test(scene.units);
  const v = formatLength(m.value || 0, metric ? "mm" : "in", scaleRatio(scene.scaleId));
  return (m.value > 0 ? "+" : "") + v;
}

function drawElevation(ctx, cam, m, scene) {
  const s = Cam.toScreen(cam, m);
  const label = elevLabel(m, scene);
  ctx.save();
  ctx.fillStyle = "#c0392b";
  ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - 6, s.y - 11); ctx.lineTo(s.x + 6, s.y - 11); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.stroke();
  ctx.beginPath(); ctx.arc(s.x, s.y, 2, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
  ctx.font = "600 11px 'Inter', system-ui, sans-serif";
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = "rgba(255,255,255,0.94)"; roundRect(ctx, s.x + 8, s.y - 22, tw + 9, 16, 3); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.15)"; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = "#b23b2e"; ctx.textBaseline = "middle"; ctx.fillText(label, s.x + 12.5, s.y - 13.5);
  ctx.restore();
}

// ---- Track (multi-pass for continuous look) ---------------------------------
// All track dimensions are derived from real prototype sizes divided by the
// model scale ratio, so the drawn width is genuinely to scale in every scale.

const PROTO = {
  tieLen: 2600,     // ~8'6" cross-tie length (mm, prototype)
  tieWidth: 230,    // ~9" tie width
  tieSpacing: 530,  // ~21" tie centre spacing
  ballastTop: 3050, // ballast crib/top ~10 ft
  ballastToe: 4400, // ballast shoulder toe ~14.5 ft
  railHead: 70,     // rail head width ~2.75"
};

// To-scale track dimensions (mm, model) for a piece style.
export function trackDims(st) {
  const ratio = st.ratio || 87.1;
  // Keep sane relative to gauge so narrow gauge doesn't get over-long ties.
  const tieLen = Math.min(PROTO.tieLen / ratio, st.gauge * 2.3);
  return {
    tieLen,
    tieWidth: Math.min(PROTO.tieWidth / ratio, tieLen * 0.16),
    tieSpacing: Math.max(PROTO.tieSpacing / ratio, tieLen * 0.28),
    ballastTop: Math.max(tieLen * 1.06, PROTO.ballastTop / ratio),
    ballastToe: Math.max(tieLen * (st.roadbed ? 1.5 : 1.28), PROTO.ballastToe / ratio),
    railHead: Math.max(PROTO.railHead / ratio, (st.code || 83) / 1000 * 25.4 * 0.7),
  };
}

function drawTrackLayers(ctx, cam, scene, view) {
  const all = trackPieces(scene.pieces);
  const tp = all.filter((p) => !p.tunnel);
  const tun = all.filter((p) => p.tunnel);
  const z = cam.zoom;
  const showTies = z > 0.18;
  const showRails = z > 0.05;

  // Hidden (tunnel) track: faint dashed centreline, drawn beneath.
  if (tun.length) {
    ctx.save(); ctx.setLineDash([9, 7]); ctx.lineCap = "butt";
    for (const p of tun) {
      const st = pieceStyle(p); const d = trackDims(st);
      strokePiece(ctx, cam, p, rgba(st.rail, 0.45), Math.max(1.5, d.ballastTop * 0.5 * z));
    }
    ctx.setLineDash([]); ctx.restore();
  }

  // Drop shadows for raised track (grades / embankments / bridge approaches).
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const p of tp) {
    if (!p.elev) continue;
    const st = pieceStyle(p); const d = trackDims(st);
    const off = Math.min(16, Math.max(2, Math.abs(p.elev) * 0.035 * z + 2));
    ctx.save(); ctx.translate(off * 0.5, off);
    strokePiece(ctx, cam, p, "rgba(20,15,10,0.28)", Math.max(2.5, d.ballastToe * z));
    ctx.restore();
  }
  ctx.restore();

  // Pass 1: ballast shoulder + core (to-scale widths).
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const p of tp) {
    const st = pieceStyle(p); const d = trackDims(st);
    strokePiece(ctx, cam, p, lighten(st.ballast, 0.18), Math.max(2.5, d.ballastToe * z));
  }
  for (const p of tp) {
    const st = pieceStyle(p); const d = trackDims(st);
    strokePiece(ctx, cam, p, st.ballast, Math.max(2, d.ballastTop * z));
  }

  // Pass 2: ties
  if (showTies) {
    for (const p of tp) {
      const st = pieceStyle(p);
      drawTies(ctx, cam, p, st);
    }
  }

  // Grade crossings: road surface continues over the ties (rails drawn on top).
  drawGradeCrossings(ctx, cam, scene, tp);

  // Pass 3: rails (two offset lines) with a subtle metallic highlight.
  if (showRails) {
    for (const p of tp) {
      const st = pieceStyle(p); const d = trackDims(st);
      drawRails(ctx, cam, p, st, Math.max(0.7, Math.min(3.4, d.railHead * z * 2.2)), st.rail);
    }
    if (z > 0.5) {
      for (const p of tp) {
        const st = pieceStyle(p); const d = trackDims(st);
        drawRails(ctx, cam, p, st, Math.max(0.7, Math.min(3.4, d.railHead * z * 2.2)) * 0.42, lighten(st.rail, 0.4));
      }
    }
  }
}

function trackPieces(pieces) {
  return pieces.filter((p) => p.kind === "track" || p.kind === "flex");
}

// A level (grade) crossing wherever a road crosses track: pave the road across
// the ties so the two rails run through the road surface.
export function gradeCrossings(scene) {
  const roads = scene.pieces.filter((p) => p.kind === "road");
  const track = scene.pieces.filter((p) => (p.kind === "track" || p.kind === "flex") && !p.tunnel);
  if (!roads.length || !track.length) return [];
  const out = [];
  for (const road of roads) {
    const rc = pathCenterline(road.nodes);
    for (const p of track) {
      const st = pieceStyle(p);
      const tc = centerlinePolyline(p, 8);
      for (let i = 1; i < rc.length; i++) {
        for (let j = 1; j < tc.length; j++) {
          const X = G.segIntersect(rc[i - 1], rc[i], tc[j - 1], tc[j]);
          if (!X) continue;
          const tdir = G.norm(G.sub(tc[j], tc[j - 1]));
          const sinth = Math.abs(X.dir.x * tdir.y - X.dir.y * tdir.x);
          out.push({ x: X.x, y: X.y, dir: X.dir, road, st, sinth });
        }
      }
    }
  }
  return out;
}

function drawGradeCrossings(ctx, cam, scene, tp) {
  const xs = gradeCrossings(scene);
  if (!xs.length) return;
  ctx.save(); ctx.lineJoin = "round";
  for (const c of xs) {
    const d = trackDims(c.st);
    const s = Cam.toScreen(cam, c);
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(Math.atan2(c.dir.y, c.dir.x));
    const along = Math.max(6, (d.ballastToe / Math.max(0.35, c.sinth)) * 1.2 * cam.zoom);
    const across = Math.max(6, c.road.width * cam.zoom);
    const style = roadStyle(c.road);
    ctx.fillStyle = style.fill;
    ctx.fillRect(-along / 2, -across / 2, along, across);
    // crossing panel edge lines flush with the rails
    ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = Math.max(0.6, across * 0.03);
    ctx.beginPath();
    ctx.moveTo(-along / 2, -across / 2); ctx.lineTo(along / 2, -across / 2);
    ctx.moveTo(-along / 2, across / 2); ctx.lineTo(along / 2, across / 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// Stroke a piece's centreline as a single colour/width (ballast passes).
function strokePiece(ctx, cam, piece, color, widthPx) {
  ctx.strokeStyle = color;
  ctx.lineWidth = widthPx;
  if (piece.kind === "flex") {
    const pts = flexCenterline(piece);
    strokePolyline(ctx, cam, pts);
  } else {
    for (const seg of worldSegments(piece)) strokeSegment(ctx, cam, seg);
  }
}

function strokePolyline(ctx, cam, pts) {
  if (pts.length < 2) return;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const s = Cam.toScreen(cam, p);
    i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y);
  });
  ctx.stroke();
}

function strokeSegment(ctx, cam, seg) {
  ctx.beginPath();
  if (seg.kind === "line") {
    const a = Cam.toScreen(cam, seg.a), b = Cam.toScreen(cam, seg.b);
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
  } else {
    const c = Cam.toScreen(cam, { x: seg.cx, y: seg.cy });
    ctx.arc(c.x, c.y, seg.r * cam.zoom, seg.start, seg.end, seg.ccw);
  }
  ctx.stroke();
}

function drawRails(ctx, cam, piece, st, railW, color) {
  const half = (st.gauge / 2) ;
  ctx.strokeStyle = color || st.rail;
  ctx.lineWidth = railW;
  ctx.lineCap = "butt";
  if (piece.kind === "flex") {
    const pts = flexCenterline(piece);
    strokeOffsetPolyline(ctx, cam, pts, half);
    strokeOffsetPolyline(ctx, cam, pts, -half);
  } else {
    for (const seg of worldSegments(piece)) {
      if (seg.kind === "line") {
        strokeOffsetLine(ctx, cam, seg, half);
        strokeOffsetLine(ctx, cam, seg, -half);
      } else {
        strokeOffsetArc(ctx, cam, seg, half);
        strokeOffsetArc(ctx, cam, seg, -half);
      }
    }
  }
  ctx.lineCap = "round";
}

function strokeOffsetLine(ctx, cam, seg, off) {
  const d = G.norm(G.sub(seg.b, seg.a));
  const n = { x: -d.y, y: d.x };
  const a = { x: seg.a.x + n.x * off, y: seg.a.y + n.y * off };
  const b = { x: seg.b.x + n.x * off, y: seg.b.y + n.y * off };
  const sa = Cam.toScreen(cam, a), sb = Cam.toScreen(cam, b);
  ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y); ctx.stroke();
}

function strokeOffsetArc(ctx, cam, seg, off) {
  // Offset toward/away from centre: radius +/- off. Sign depends on sweep so
  // both rails render; just draw r+off and it's symmetric across calls.
  const r = seg.r + off;
  if (r <= 0) return;
  const c = Cam.toScreen(cam, { x: seg.cx, y: seg.cy });
  ctx.beginPath();
  ctx.arc(c.x, c.y, r * cam.zoom, seg.start, seg.end, seg.ccw);
  ctx.stroke();
}

function strokeOffsetPolyline(ctx, cam, pts, off) {
  if (pts.length < 2) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const d = G.norm(G.sub(next, prev));
    const n = { x: -d.y, y: d.x };
    const p = { x: pts[i].x + n.x * off, y: pts[i].y + n.y * off };
    const s = Cam.toScreen(cam, p);
    i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y);
  }
  ctx.stroke();
}

function drawTies(ctx, cam, piece, st) {
  drawTiesPolyline(ctx, cam, centerlinePolyline(piece, 3), st);
}

// Ballast + ties + rails along an arbitrary world polyline (used by modules).
// Butt caps so module ends meet flush at the baseboard edge (no rounded bulge).
function drawTrackPath(ctx, cam, pts, st) {
  if (pts.length < 2) return;
  const z = cam.zoom, d = trackDims(st);
  ctx.save();
  ctx.lineCap = "butt"; ctx.lineJoin = "round";
  ctx.strokeStyle = lighten(st.ballast, 0.18); ctx.lineWidth = Math.max(2.5, d.ballastToe * z); strokePolyline(ctx, cam, pts);
  ctx.strokeStyle = st.ballast; ctx.lineWidth = Math.max(2, d.ballastTop * z); strokePolyline(ctx, cam, pts);
  if (z > 0.18) drawTiesPolyline(ctx, cam, pts, st);
  if (z > 0.05) {
    ctx.strokeStyle = st.rail;
    ctx.lineWidth = Math.max(0.7, Math.min(3.4, d.railHead * z * 2.2));
    strokeOffsetPolyline(ctx, cam, pts, st.gauge / 2);
    strokeOffsetPolyline(ctx, cam, pts, -st.gauge / 2);
  }
  ctx.restore();
}

function drawTiesPolyline(ctx, cam, pts, st) {
  if (pts.length < 2) return;
  const d = trackDims(st);
  const spacing = d.tieSpacing;        // mm between ties (to scale)
  const tieHalf = d.tieLen / 2;
  ctx.strokeStyle = st.tie;
  ctx.lineWidth = Math.max(1, d.tieWidth * cam.zoom);
  ctx.lineCap = "butt";
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const segLen = G.dist(a, b);
    if (segLen < 1e-3) continue;
    const d = { x: (b.x - a.x) / segLen, y: (b.y - a.y) / segLen };
    const n = { x: -d.y, y: d.x };
    let t = acc;
    while (t < segLen) {
      const cx = a.x + d.x * t, cy = a.y + d.y * t;
      const p1 = Cam.toScreen(cam, { x: cx + n.x * tieHalf, y: cy + n.y * tieHalf });
      const p2 = Cam.toScreen(cam, { x: cx - n.x * tieHalf, y: cy - n.y * tieHalf });
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      t += spacing;
    }
    acc = t - segLen;
  }
  ctx.lineCap = "round";
}

// ---- Overlays ---------------------------------------------------------------

function drawFreeConnectors(ctx, cam, freeConns) {
  ctx.save();
  for (const c of freeConns) {
    const s = Cam.toScreen(cam, c);
    ctx.beginPath();
    ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = THEME.free; ctx.stroke();
  }
  ctx.restore();
}

function drawSnapTarget(ctx, cam, target) {
  const s = Cam.toScreen(cam, target);
  ctx.save();
  ctx.beginPath();
  ctx.arc(s.x, s.y, 8, 0, Math.PI * 2);
  ctx.strokeStyle = THEME.snapGood; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = THEME.snapGood; ctx.fill();
  ctx.restore();
}

function drawGhost(ctx, cam, ghost, view) {
  ctx.save();
  ctx.globalAlpha = 0.6;
  const st = pieceStyle(ghost);
  strokePiece(ctx, cam, ghost, THEME.accentSoft, Math.max(3, st.gauge * 2.0 * cam.zoom));
  ctx.globalAlpha = 0.9;
  drawRails(ctx, cam, ghost, st, Math.max(1, cam.zoom));
  // show connectors
  ctx.globalAlpha = 1;
  for (const c of worldConnectors(ghost)) {
    const s = Cam.toScreen(cam, c);
    ctx.beginPath(); ctx.arc(s.x, s.y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = THEME.accent; ctx.fill();
  }
  ctx.restore();
}

function drawFlexPreview(ctx, cam, preview) {
  ctx.save();
  const pts = preview.centerline;
  if (pts && pts.length >= 2) {
    ctx.strokeStyle = THEME.accentSoft;
    ctx.lineWidth = Math.max(4, (preview.gauge || 16.5) * 1.8 * cam.zoom);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    strokePolyline(ctx, cam, pts);
    ctx.strokeStyle = THEME.accent; ctx.lineWidth = 1.5;
    strokePolyline(ctx, cam, pts);
  }
  for (const n of preview.nodes || []) {
    const s = Cam.toScreen(cam, n);
    ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#fff"; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = THEME.accent; ctx.stroke();
  }
  ctx.restore();
}

function drawRubber(ctx, cam, rubber, view) {
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = THEME.accent; ctx.lineWidth = 1.5;
  if (rubber.kind === "rect") {
    const a = Cam.toScreen(cam, rubber.a), b = Cam.toScreen(cam, rubber.b);
    ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.fillStyle = "rgba(47,125,209,0.06)";
    ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  } else if (rubber.kind === "poly") {
    ctx.beginPath();
    rubber.points.forEach((p, i) => { const s = Cam.toScreen(cam, p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
    ctx.stroke();
  }
  ctx.restore();
}

function drawMeasure(ctx, cam, m, view) {
  ctx.save();
  const a = Cam.toScreen(cam, m.a), b = Cam.toScreen(cam, m.b);
  ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 1.8;
  ctx.setLineDash([2, 3]);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.setLineDash([]);
  for (const s of [a, b]) { ctx.beginPath(); ctx.arc(s.x, s.y, 3, 0, Math.PI * 2); ctx.fillStyle = "#c0392b"; ctx.fill(); }
  if (m.label) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    ctx.font = "600 12px 'Inter', system-ui, sans-serif";
    const tw = ctx.measureText(m.label).width;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(mx - tw / 2 - 5, my - 18, tw + 10, 16);
    ctx.fillStyle = "#c0392b"; ctx.textBaseline = "middle"; ctx.textAlign = "center";
    ctx.fillText(m.label, mx, my - 10);
    ctx.textAlign = "start";
  }
  ctx.restore();
}

function drawSegLabel(ctx, cam, seg) {
  const s = Cam.toScreen(cam, seg.at);
  ctx.save();
  ctx.font = "600 12px 'Inter', system-ui, sans-serif";
  const tw = ctx.measureText(seg.text).width;
  const x = s.x + 16, y = s.y - 16;
  ctx.fillStyle = "rgba(24,27,33,0.92)";
  roundRect(ctx, x - 7, y - 12, tw + 14, 22, 6); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textBaseline = "middle";
  ctx.fillText(seg.text, x, y - 1);
  ctx.restore();
}

function drawSelection(ctx, cam, scene, selection) {
  ctx.save();
  ctx.strokeStyle = THEME.accent;
  for (const p of scene.pieces) {
    if (!selection.has(p.id)) continue;
    if (p.kind === "track" || p.kind === "flex") {
      ctx.lineWidth = Math.max(6, pieceStyle(p).gauge * 2.6 * cam.zoom);
      ctx.strokeStyle = THEME.accentSoft;
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      strokePiece(ctx, cam, p, THEME.accentSoft, ctx.lineWidth);
    } else if (p.kind === "table" && p.points) {
      ctx.lineWidth = 2.5; ctx.strokeStyle = THEME.accent; ctx.setLineDash([5, 4]);
      ctx.beginPath();
      p.points.forEach((pt, i) => { const s = Cam.toScreen(cam, pt); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      ctx.closePath(); ctx.stroke();
    } else if (p.kind === "table" || p.kind === "structure") {
      const c = Cam.toScreen(cam, { x: p.x, y: p.y });
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate((p.rot || 0) * G.DEG);
      ctx.lineWidth = 2.5; ctx.strokeStyle = THEME.accent;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(-2, -2, p.w * cam.zoom + 4, p.h * cam.zoom + 4);
      ctx.restore();
    } else if (p.kind === "text") {
      const c = Cam.toScreen(cam, { x: p.x, y: p.y });
      ctx.lineWidth = 1.5; ctx.strokeStyle = THEME.accent; ctx.setLineDash([4, 3]);
      ctx.strokeRect(c.x - 4, c.y - p.size * cam.zoom / 2 - 2, 8 + ctx.measureText ? 60 : 60, p.size * cam.zoom + 4);
    } else if (p.kind === "room" || p.kind === "area") {
      ctx.lineWidth = 3; ctx.strokeStyle = THEME.accent; ctx.setLineDash([6, 4]);
      ctx.beginPath();
      p.points.forEach((pt, i) => { const s = Cam.toScreen(cam, pt); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      ctx.closePath();
      ctx.stroke();
    } else if (p.kind === "road") {
      ctx.lineWidth = Math.max(6, p.width * 1.15 * cam.zoom);
      ctx.strokeStyle = THEME.accentSoft; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.setLineDash([]);
      strokePolyline(ctx, cam, pathCenterline(p.nodes));
    } else if (p.kind === "module") {
      ctx.lineWidth = 2.5; ctx.strokeStyle = THEME.accent; ctx.setLineDash([6, 4]);
      ctx.beginPath();
      moduleFootprint(p).forEach((pt, i) => { const s = Cam.toScreen(cam, pt); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      ctx.closePath(); ctx.stroke();
    }
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
