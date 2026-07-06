// ui.js — builds the track-library palette and the context inspector panel.

import { libraryData, getPart, scaleRatio, allScales, allModules, getModule } from "./library.js";
import { formatLength, toMm, UNIT_LABELS, defaultGridMm, defaultMajorMm } from "./units.js";
import { pieceLength, MATERIALS, ROAD_STYLES } from "./model.js";

// ---- Library palette ---------------------------------------------------------

export function buildLibrary(app) {
  const data = libraryData();
  const scaleSel = document.getElementById("scaleFilter");
  const scales = ["All", ...allScales().map((s) => s.id)];
  scaleSel.innerHTML = scales.map((s) => `<option value="${s}">${s === "All" ? "All scales" : s}</option>`).join("");
  scaleSel.value = app.scene.scaleId || "All";

  const search = document.getElementById("partSearch");
  const listEl = document.getElementById("systemList");

  function draw() {
    const scaleF = scaleSel.value;
    const q = (search.value || "").trim().toLowerCase();
    listEl.innerHTML = "";
    for (const sys of data.systems) {
      const parts = sys.parts.filter((p) => {
        if (scaleF !== "All" && p.scale !== scaleF) return false;
        if (q && !(`${p.name} ${p.sku} ${sys.brand} ${sys.system}`.toLowerCase().includes(q))) return false;
        return true;
      });
      if (!parts.length) continue;
      const sysEl = document.createElement("div");
      sysEl.className = "system";
      const collapsed = app._collapsed.has(sys.id) && !q;
      if (collapsed) sysEl.classList.add("collapsed");
      const header = document.createElement("div");
      header.className = "system-header";
      header.innerHTML =
        `<div><div class="sys-name">${sys.brand} ${sys.system}</div>` +
        `<div class="sys-sub">${sys.scale} · code ${sys.code ?? "—"} · ${parts.length} parts</div></div>` +
        `<div class="chev">▾</div>`;
      header.onclick = () => {
        if (app._collapsed.has(sys.id)) app._collapsed.delete(sys.id);
        else app._collapsed.add(sys.id);
        draw();
      };
      sysEl.appendChild(header);
      const partsEl = document.createElement("div");
      partsEl.className = "parts";
      for (const part of parts) {
        const el = document.createElement("div");
        el.className = "part" + (app.selectedPartId === part.id ? " selected" : "");
        el.dataset.partId = part.id;
        el.innerHTML =
          `<span class="thumb">${thumbSVG(part, sys)}</span>` +
          `<span class="p-name">${part.name}</span>` +
          `<span class="p-sku">${part.sku}</span>`;
        el.onclick = () => app.selectPart(part.id);
        partsEl.appendChild(el);
      }
      sysEl.appendChild(partsEl);
      listEl.appendChild(sysEl);
    }

    // Modules (T-Trak, NTRAK, Free-mo…) as placeable entities.
    const mods = allModules().filter((m) => (scaleF === "All" || m.scale === scaleF)
      && (!q || `${m.name} ${m.system} ${m.scale}`.toLowerCase().includes(q)));
    if (mods.length) {
      const sysEl = document.createElement("div"); sysEl.className = "system";
      const collapsed = app._collapsed.has("_modules") && !q;
      if (collapsed) sysEl.classList.add("collapsed");
      const header = document.createElement("div"); header.className = "system-header";
      header.innerHTML = `<div><div class="sys-name">Modules</div><div class="sys-sub">standards · ${mods.length} types</div></div><div class="chev">▾</div>`;
      header.onclick = () => { app._collapsed.has("_modules") ? app._collapsed.delete("_modules") : app._collapsed.add("_modules"); draw(); };
      sysEl.appendChild(header);
      const partsEl = document.createElement("div"); partsEl.className = "parts";
      for (const m of mods) {
        const e = document.createElement("div");
        e.className = "part" + (app.selectedModuleId === m.id && app.tool === "placemod" ? " selected" : "");
        e.innerHTML = `<span class="thumb"><svg viewBox="0 0 34 20"><rect x="2" y="4" width="30" height="12" rx="1.5" fill="none" stroke="#3b6ea5" stroke-width="1.5"/><path d="M2 9h30M2 12h30" stroke="#888" stroke-width="1"/></svg></span>` +
          `<span class="p-name">${m.name}</span><span class="p-sku">${m.scale}</span>`;
        e.onclick = () => app.selectModule(m.id);
        partsEl.appendChild(e);
      }
      sysEl.appendChild(partsEl);
      listEl.appendChild(sysEl);
    }
  }

  scaleSel.onchange = () => { app.scene.scaleId = scaleSel.value === "All" ? app.scene.scaleId : scaleSel.value; draw(); app.renderInspector(); };
  search.oninput = draw;
  app._redrawLibrary = draw;
  draw();
}

function thumbSVG(part, sys) {
  const rail = sys.rail || "#444";
  const s = `stroke="${rail}" stroke-width="2" fill="none"`;
  switch (part.type) {
    case "straight": return `<svg viewBox="0 0 34 20"><path d="M2 10h30" ${s}/></svg>`;
    case "curve": return `<svg viewBox="0 0 34 20"><path d="M2 16 Q17 -2 32 12" ${s}/></svg>`;
    case "flex": return `<svg viewBox="0 0 34 20"><path d="M2 12 Q10 4 17 10 T32 8" ${s}/></svg>`;
    case "crossing": return `<svg viewBox="0 0 34 20"><path d="M3 3l28 14M3 17l28-14" ${s}/></svg>`;
    case "turnout": {
      const up = part.hand === "left";
      return `<svg viewBox="0 0 34 20"><path d="M2 14h30" ${s}/><path d="M2 14 Q18 14 30 ${up ? 4 : 18}" ${s}/></svg>`;
    }
    case "wye": return `<svg viewBox="0 0 34 20"><path d="M2 10h14" ${s}/><path d="M16 10 Q26 10 32 4" ${s}/><path d="M16 10 Q26 10 32 16" ${s}/></svg>`;
    case "doublecrossover": return `<svg viewBox="0 0 34 20"><path d="M2 6h30M2 14h30" ${s}/><path d="M12 6l10 8M12 14l10-8" ${s}/></svg>`;
    default: return `<svg viewBox="0 0 34 20"><path d="M2 10h30" ${s}/></svg>`;
  }
}

// ---- Inspector ---------------------------------------------------------------

export function renderInspector(app) {
  const body = document.getElementById("inspectorBody");
  const titleEl = document.getElementById("inspectorTitle");
  const sel = [...app.selection];
  body.innerHTML = "";

  if (sel.length === 1) {
    const p = app.scene.pieces.find((x) => x.id === sel[0]);
    if (p) { titleEl.textContent = titleFor(p); renderPieceInspector(app, body, p); return; }
  }
  if (sel.length > 1) {
    titleEl.textContent = `${sel.length} selected`;
    body.appendChild(el(`<p class="hint">${sel.length} objects selected. Drag to move, or delete.</p>`));
    body.appendChild(button("Delete selection", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (app.tool === "area") {
    titleEl.textContent = "Scenery";
    body.appendChild(field("Material", materialPicker(app.areaMaterial, (m) => app.setAreaMaterial(m))));
    body.appendChild(el(`<p class="hint">Click to drop corners, then double-click (or Enter) to fill the shape. Draw grass, water, roads, forests and yards to bring your plan to life.</p>`));
    return;
  }
  if (app.tool === "structure") {
    titleEl.textContent = "Building";
    body.appendChild(el(`<p class="hint">Drag on the canvas to place a building footprint. You can recolour and name it afterwards.</p>`));
    return;
  }
  if (app.tool === "road") {
    titleEl.textContent = "Road";
    const sel = document.createElement("select");
    sel.innerHTML = Object.entries(ROAD_STYLES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
    sel.value = app.roadStyle;
    sel.onchange = () => app.setRoadStyle(sel.value);
    body.appendChild(field("Road style", sel));
    body.appendChild(el(`<p class="hint">Click to route a road, double-click (or Enter) to finish. Paved and highway roads get lane markings; gravel and dirt don't.</p>`));
    return;
  }
  if (app.tool === "placemod") {
    titleEl.textContent = "Module";
    const m = app.selectedModuleId ? getModule(app.selectedModuleId) : null;
    body.appendChild(el(`<p class="hint">${m ? "<b>" + m.name + "</b> — " : ""}click to place. Press <b>R</b> to rotate; the standard track ends snap to other modules and to plain track.</p>`));
    return;
  }
  if (app.tool === "table") {
    titleEl.textContent = "Benchwork";
    body.appendChild(el(`<p class="hint"><b>Drag</b> to draw a rectangular baseboard, or <b>click</b> corners to build an L-shape, U-shape or any polygon (double-click / Enter to finish, Esc to cancel).</p>`));
    return;
  }
  // No selection → layout settings
  titleEl.textContent = "Layout";
  renderLayoutInspector(app, body);
}

function titleFor(p) {
  if (p.kind === "track") { const part = getPart(p.partId); return part ? part.name : "Track"; }
  if (p.kind === "module") { const m = getModule(p.moduleId); return m ? m.name : "Module"; }
  return ({ flex: "Flex track", table: "Baseboard", room: "Room", area: "Scenery", road: "Road", structure: "Building", text: "Text label", elevation: "Elevation marker" })[p.kind] || "Object";
}

function materialPicker(current, onPick) {
  const wrap = document.createElement("div");
  wrap.style.display = "grid"; wrap.style.gridTemplateColumns = "1fr 1fr"; wrap.style.gap = "6px";
  for (const [key, m] of Object.entries(MATERIALS)) {
    const b = document.createElement("button");
    b.className = "btn-block"; b.textContent = m.name;
    b.style.margin = "0"; b.style.borderLeft = `6px solid ${m.fill}`;
    if (key === current) { b.style.background = "var(--accent)"; b.style.color = "#fff"; }
    b.onclick = () => onPick(key);
    wrap.appendChild(b);
  }
  return wrap;
}

function renderLayoutInspector(app, body) {
  const s = app.scene;
  const ratio = scaleRatio(s.scaleId);

  body.appendChild(field("Layout title", input(s.meta.title, (v) => { s.meta.title = v; }, "text")));

  // Scale
  const scaleSel = document.createElement("select");
  scaleSel.innerHTML = allScales().map((x) => `<option value="${x.id}">${x.id} — 1:${x.ratio}</option>`).join("");
  scaleSel.value = s.scaleId;
  scaleSel.onchange = () => { s.scaleId = scaleSel.value; app.renderInspector(); app.requestRender(); if (app._redrawLibrary) app._redrawLibrary(); };
  body.appendChild(field("Scale", scaleSel));

  // Units
  const unitSel = document.createElement("select");
  unitSel.innerHTML = Object.entries(UNIT_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  unitSel.value = s.units;
  unitSel.onchange = () => {
    s.units = unitSel.value;
    s.grid.spacingMm = defaultGridMm(s.units, scaleRatio(s.scaleId));
    s.grid.majorMm = defaultMajorMm(s.units, scaleRatio(s.scaleId));
    app.renderInspector(); app.requestRender();
  };
  body.appendChild(field("Units", unitSel));

  // Minor + major grid spacing (in current units). Minor = thin lines; major =
  // bold lines. For inches/feet the defaults are 1 in (minor) and 1 ft (major).
  const minorInput = input(String(displayGrid(s.grid.spacingMm, s.units, ratio)), (v) => {
    const num = parseFloat(v);
    if (isFinite(num) && num > 0) { s.grid.spacingMm = toMm(num, s.units, scaleRatio(s.scaleId)); app.requestRender(); }
  }, "number");
  const majorInput = input(String(displayGrid(s.grid.majorMm || s.grid.spacingMm * 10, s.units, ratio)), (v) => {
    const num = parseFloat(v);
    if (isFinite(num) && num > 0) { s.grid.majorMm = toMm(num, s.units, scaleRatio(s.scaleId)); app.requestRender(); }
  }, "number");
  const gridRow = document.createElement("div"); gridRow.className = "field-row";
  const mf = field(`Minor grid (${unitShort(s.units)})`, minorInput); mf.style.marginBottom = "0";
  const jf = field(`Major grid (${unitShort(s.units)})`, majorInput); jf.style.marginBottom = "0";
  gridRow.append(mf, jf);
  body.appendChild(gridRow);

  body.appendChild(checkbox("Show grid", s.grid.show, (v) => { s.grid.show = v; app.requestRender(); }));
  body.appendChild(checkbox("Snap to grid (minor)", s.grid.snap, (v) => { s.grid.snap = v; }));
  body.appendChild(checkbox("Snap track ends together", s.connectorSnap, (v) => { s.connectorSnap = v; }));
  body.appendChild(checkbox("Blend scenery edges", s.blendScenery !== false, (v) => { s.blendScenery = v; app.requestRender(); }));

  const bridgeSel = document.createElement("select");
  bridgeSel.innerHTML = `<option value="truss">Truss</option><option value="girder">Girder</option>`;
  bridgeSel.value = s.bridgeStyle || "truss";
  bridgeSel.onchange = () => { s.bridgeStyle = bridgeSel.value; app.requestRender(); };
  body.appendChild(field("Default bridge (over water)", bridgeSel));

  // Stats
  const trackPieces = s.pieces.filter((p) => p.kind === "track" || p.kind === "flex");
  const totalMm = trackPieces.reduce((sum, p) => sum + pieceLength(p), 0);
  const h3 = document.createElement("h3"); h3.textContent = "Statistics"; body.appendChild(h3);
  body.appendChild(kv("Track pieces", String(trackPieces.length)));
  body.appendChild(kv("Total track length", formatLength(totalMm, s.units, ratio)));
  body.appendChild(kv("Tables", String(s.pieces.filter((p) => p.kind === "table").length)));

  const openEnds = app.freeConns.length;
  body.appendChild(kv("Open track ends", String(openEnds)));
  const closeBtn = button("Close gaps with flex", () => {
    const n = app.closeGaps();
    app.setHint(n ? `Closed ${n} gap(s) with flex track` : "No nearby facing gaps found");
  }, "btn-block");
  if (!openEnds) closeBtn.disabled = true;
  body.appendChild(closeBtn);

  body.appendChild(el(`<p class="hint" style="margin-top:16px">Tip: pick a part from the library, then click on the canvas to lay track. Ends glow green when they snap together. Press <b>R</b> to rotate, <b>M</b> to mirror. Use <b>Close gaps</b> to bridge nearby open ends with flex.</p>`));
}

function renderPieceInspector(app, body, p) {
  const s = app.scene;
  const ratio = scaleRatio(s.scaleId);
  if (p.kind === "track" || p.kind === "flex") {
    body.appendChild(kv("Length", formatLength(pieceLength(p), s.units, ratio)));
    if (p.kind === "track") {
      const part = getPart(p.partId);
      if (part) {
        body.appendChild(kv("SKU", part.sku));
        if (part.radius_mm) body.appendChild(kv("Radius", formatLength(part.radius_mm, radiusUnit(s.units), ratio)));
        if (part.angle_deg) body.appendChild(kv("Angle", `${part.angle_deg}°`));
      }
      body.appendChild(field("Rotation", rotationRow(app, p)));
      body.appendChild(checkbox("Mirror", !!p.mirror, (v) => app.mutate(() => { p.mirror = v; })));
    } else {
      body.appendChild(el(`<p class="hint">Drag the round nodes to reshape this flex track. Its ends snap to open track ends.</p>`));
    }
    body.appendChild(field(`Height (${unitShort(s.units)})`, input(String(displayGrid(p.elev || 0, s.units, ratio)), (v) => {
      const n = parseFloat(v); if (isFinite(n)) app.mutate(() => { p.elev = toMm(n, s.units, ratio); });
    }, "number")));
    body.appendChild(checkbox("In tunnel (hidden track)", !!p.tunnel, (v) => app.mutate(() => { p.tunnel = v; })));
    body.appendChild(button("Duplicate", () => app.duplicatePiece(p), "btn-block"));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "table") {
    if (p.points) {
      body.appendChild(field("Name", input(p.name || "", (v) => app.mutate(() => { p.name = v; }), "text")));
      body.appendChild(kv("Corners", String(p.points.length)));
      body.appendChild(el(`<p class="hint">Polygon benchwork. Drag its corner nodes with the Select tool to reshape it.</p>`));
      body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
      return;
    }
    body.appendChild(field(`Width (${unitShort(s.units)})`, dimInput(app, p, "w")));
    body.appendChild(field(`Height (${unitShort(s.units)})`, dimInput(app, p, "h")));
    body.appendChild(field("Name", input(p.name || "", (v) => app.mutate(() => { p.name = v; }), "text")));
    body.appendChild(field("Rotation", rotationRow(app, p)));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "text") {
    body.appendChild(field("Text", input(p.text, (v) => app.mutate(() => { p.text = v; }), "text")));
    const fontSel = document.createElement("select");
    fontSel.innerHTML = `<option value="serif">Serif (elegant)</option><option value="sans">Sans-serif</option>`;
    fontSel.value = p.font || "serif";
    fontSel.onchange = () => app.mutate(() => { p.font = fontSel.value; });
    body.appendChild(field("Font", fontSel));
    body.appendChild(checkbox("Bold", !!p.bold, (v) => app.mutate(() => { p.bold = v; })));
    body.appendChild(field(`Size (${unitShort(s.units)})`, input(String(displayGrid(p.size, s.units, ratio)), (v) => {
      const n = parseFloat(v); if (isFinite(n) && n > 0) app.mutate(() => { p.size = toMm(n, s.units, ratio); });
    }, "number")));
    body.appendChild(field("Colour", input(p.color, (v) => app.mutate(() => { p.color = v; }), "color")));
    body.appendChild(field("Rotation", rotationRow(app, p)));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "area") {
    body.appendChild(field("Material", materialSelect(p.material, (m) => app.mutate(() => { p.material = m; }))));
    if (p.material === "water") {
      body.appendChild(rangeField("Water depth", p.depth != null ? p.depth : 0.55,
        (v) => { p.depth = v; app.requestRender(); }, (v) => app.mutate(() => { p.depth = v; })));
      const bsel = document.createElement("select");
      bsel.innerHTML = [["", "Default (" + (s.bridgeStyle || "truss") + ")"], ["truss", "Truss"], ["girder", "Girder"], ["none", "None"]]
        .map(([v, n]) => `<option value="${v}">${n}</option>`).join("");
      bsel.value = p.bridge || "";
      bsel.onchange = () => app.mutate(() => { if (bsel.value) p.bridge = bsel.value; else delete p.bridge; });
      body.appendChild(field("Bridge where track crosses", bsel));
    }
    if (p.material === "forest") {
      body.appendChild(rangeField("Tree density", p.treeDensity != null ? p.treeDensity : 0.75,
        (v) => { p.treeDensity = v; app.requestRender(); }, (v) => app.mutate(() => { p.treeDensity = v; })));
    }
    const defFrac = app.scene.blendScenery !== false ? 0.5 : 0;
    body.appendChild(rangeField("Edge blend", p.blend != null ? p.blend : defFrac,
      (v) => { p.blend = v; app.requestRender(); },
      (v) => app.mutate(() => { p.blend = v; })));
    body.appendChild(field("Contour lines (hill)", input(String(p.contours || 0), (v) => {
      const n = Math.max(0, Math.min(8, Math.round(parseFloat(v) || 0))); app.mutate(() => { p.contours = n; });
    }, "number")));
    body.appendChild(kv("Corners", String(p.points.length)));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "structure") {
    body.appendChild(field(`Width (${unitShort(s.units)})`, dimInput(app, p, "w")));
    body.appendChild(field(`Depth (${unitShort(s.units)})`, dimInput(app, p, "h")));
    body.appendChild(field("Name", input(p.name || "", (v) => app.mutate(() => { p.name = v; }), "text")));
    body.appendChild(field("Colour", input(p.color, (v) => app.mutate(() => { p.color = v; }), "color")));
    body.appendChild(field("Rotation", rotationRow(app, p)));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "road") {
    const sel = document.createElement("select");
    sel.innerHTML = Object.entries(ROAD_STYLES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
    sel.value = p.style || "paved";
    sel.onchange = () => app.mutate(() => { p.style = sel.value; delete p.color; });
    body.appendChild(field("Road style", sel));
    body.appendChild(field(`Width (${unitShort(s.units)})`, input(String(displayGrid(p.width, s.units, ratio)), (v) => {
      const n = parseFloat(v); if (isFinite(n) && n > 0) app.mutate(() => { p.width = toMm(n, s.units, ratio); });
    }, "number")));
    body.appendChild(el(`<p class="hint">Drag the road's nodes with the Select tool to reshape it.</p>`));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "module") {
    const m = getModule(p.moduleId);
    if (m) { body.appendChild(kv("Standard", m.system)); body.appendChild(kv("Size", `${Math.round(m.width_mm)} × ${Math.round(m.depth_mm)} mm`)); body.appendChild(kv("Mainlines", String(m.tracks.length))); }
    body.appendChild(field("Rotation", rotationRow(app, p)));
    body.appendChild(el(`<p class="hint">A modular baseboard with standard track ends that snap to other modules and to plain track.</p>`));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "elevation") {
    const eu = radiusUnit(s.units);
    const val = eu === "mm" ? (p.value || 0) : (p.value || 0) / 25.4;
    body.appendChild(field(`Elevation (${eu})`, input(String(Math.round(val * 1000) / 1000), (v) => {
      const n = parseFloat(v); if (isFinite(n)) app.mutate(() => { p.value = eu === "mm" ? n : n * 25.4; });
    }, "number")));
    body.appendChild(field("Label (optional)", input(p.label || "", (v) => app.mutate(() => { p.label = v; }), "text")));
    body.appendChild(el(`<p class="hint">Mark the height of a track point to plan grades. Leave the label blank to show the elevation value.</p>`));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
    return;
  }
  if (p.kind === "room") {
    body.appendChild(kv("Corners", String(p.points.length)));
    body.appendChild(el(`<p class="hint">A room outline for planning the space around your layout.</p>`));
    body.appendChild(button("Delete (Del)", () => app.deleteSelection(), "btn-block btn-danger"));
  }
}

function materialSelect(current, onChange) {
  const sel = document.createElement("select");
  sel.innerHTML = Object.entries(MATERIALS).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join("");
  sel.value = current;
  sel.onchange = () => onChange(sel.value);
  return sel;
}

function rotationRow(app, p) {
  const wrap = document.createElement("div");
  wrap.className = "field-row";
  const inp = input(String(Math.round(((p.rot || 0) % 360 + 360) % 360)), (v) => {
    const n = parseFloat(v); if (isFinite(n)) app.mutate(() => { p.rot = n; });
  }, "number");
  const minus = button("−15°", () => app.mutate(() => { p.rot = (p.rot || 0) - 15; }), "btn-block");
  const plus = button("+15°", () => app.mutate(() => { p.rot = (p.rot || 0) + 15; }), "btn-block");
  minus.style.marginTop = plus.style.marginTop = "0";
  wrap.append(minus, inp, plus);
  return wrap;
}

function dimInput(app, p, key) {
  const ratio = scaleRatio(app.scene.scaleId);
  return input(String(displayGrid(p[key], app.scene.units, ratio)), (v) => {
    const n = parseFloat(v); if (isFinite(n) && n > 0) app.mutate(() => { p[key] = toMm(n, app.scene.units, ratio); });
  }, "number");
}

// ---- small DOM helpers -------------------------------------------------------

function el(html) { const d = document.createElement("div"); d.innerHTML = html; return d.firstElementChild || d; }
function field(label, control) {
  const f = document.createElement("div"); f.className = "field";
  const l = document.createElement("label"); l.textContent = label;
  f.append(l, control); return f;
}
function input(value, onChange, type = "text") {
  const i = document.createElement("input"); i.type = type; i.value = value;
  const ev = type === "color" || type === "number" ? "change" : "input";
  i.addEventListener(ev, () => onChange(i.value));
  return i;
}
function checkbox(label, checked, onChange) {
  const wrap = document.createElement("label"); wrap.className = "checkbox";
  const c = document.createElement("input"); c.type = "checkbox"; c.checked = checked;
  c.onchange = () => onChange(c.checked);
  const span = document.createElement("span"); span.textContent = label;
  wrap.append(c, span); return wrap;
}
function button(label, onClick, cls = "btn-block") {
  const b = document.createElement("button"); b.className = cls; b.textContent = label; b.onclick = onClick; return b;
}
function kv(k, v) {
  const d = document.createElement("div"); d.className = "kv";
  d.innerHTML = `<span>${k}</span><span>${v}</span>`; return d;
}

// Radius (and other track geometry) always reads in plain inches or plain mm.
function radiusUnit(units) {
  return (units === "mm" || units === "cm" || units === "m" || units === "scale-m") ? "mm" : "in";
}

function rangeField(label, value, onInput, onChange) {
  const wrap = document.createElement("div"); wrap.className = "field";
  const l = document.createElement("label"); l.textContent = label;
  const r = document.createElement("input"); r.type = "range"; r.min = "0"; r.max = "1"; r.step = "0.05"; r.value = String(value);
  r.style.width = "100%";
  r.addEventListener("input", () => onInput(parseFloat(r.value)));
  r.addEventListener("change", () => onChange(parseFloat(r.value)));
  wrap.append(l, r); return wrap;
}

function unitShort(u) {
  return ({ mm: "mm", cm: "cm", m: "m", in: "in", "ft-in": "ft", "scale-ft": "scale ft", "scale-m": "scale m" })[u] || u;
}
function displayGrid(mm, unit, ratio) {
  const v = toDisplay(mm, unit, ratio);
  return Math.round(v * 1000) / 1000;
}
function toDisplay(mm, unit, ratio) {
  switch (unit) {
    case "mm": return mm; case "cm": return mm / 10; case "m": return mm / 1000;
    case "in": return mm / 25.4; case "ft-in": return mm / 304.8;
    case "scale-ft": return (mm * ratio) / 304.8; case "scale-m": return (mm * ratio) / 1000;
    default: return mm;
  }
}
