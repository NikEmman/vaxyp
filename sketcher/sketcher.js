// ── Accident-scene sketcher: canvas setup + tool wiring ──────────
(function () {
  // A few screens big, so a whole intersection fits without running out
  // of space; panning covers the rest. See scrollWrap centering below.
  const CANVAS_W = 6000; // px; at 40px/m that's a 150m-wide working area
  const CANVAS_H = 4200;

  let ppm = 40; // pixels per meter — the active scale
  let gridVisible = true;
  let measuring = false;
  let measurePoints = [];
  let calibrating = false; // measuring, but the line sets the map's scale instead of being drawn
  let calibrationPending = null; // { p1, p2 } once the line is drawn, until its distance is entered
  let erasing = false;
  let mapImage = null; // the background map screenshot, if any — see "Map background"
  const undoStack = [];
  const redoStack = []; // steps undone, until something new is done
  const UNDO_LIMIT = 50;

  const canvas = new fabric.Canvas("sketch-canvas", {
    width: CANVAS_W,
    height: CANVAS_H,
    selection: false, // default tool mode is pan, not select — see applyToolMode()
  });

  // Default selection styling is a pale blue, low-contrast against the
  // grid. Fabric v6 copies defaults onto each instance at construction
  // time, so fabric.Object.prototype.* has no effect — apply per-object.
  const SELECTION_STYLE = {
    borderColor: "#e05a00",
    cornerColor: "#e05a00",
    cornerStrokeColor: "#1b1f24",
    transparentCorners: false,
    borderScaleFactor: 2,
    cornerSize: 10,
  };
  canvas.on("object:added", (e) => {
    e.target.set(SELECTION_STYLE);
    attachCurveControl(e.target); // loaded curves get their bend handle back
  });
  canvas.selectionColor = "rgba(224,90,0,0.12)";
  canvas.selectionBorderColor = "#e05a00";
  canvas.selectionLineWidth = 2;

  // ── Theme (light/dark canvas palette) ─────────────────────────────
  // On screen the canvas follows the app's light/dark theme. Exports must
  // always come out black-on-white regardless — see captureInLightPalette
  // further down, used by both the PNG and PDF export handlers.
  const PALETTES = {
    light: { bg: "#ffffff", ink: "#1b1f24" },
    dark: { bg: "#161c27", ink: "#c8d3e0" },
  };
  // themeInit.js already applied the "dark" class before this ran; read it
  // directly instead of defaulting to light, or the canvas would flash.
  let isDarkTheme = document.body.classList.contains("dark");
  let currentPalette = isDarkTheme ? PALETTES.dark : PALETTES.light;
  setShapePalette(currentPalette.bg, currentPalette.ink);

  // Matched by value, so it works from either starting theme; recurses
  // into group children (roads/vehicles/measurements are groups).
  // Gradients (the tire marks' fade-in) are rebuilt with their ink stops
  // swapped, since mutating one in place doesn't invalidate Fabric's cache.
  function restyleObjects(palette) {
    const isInk = (c) => c === PALETTES.light.ink || c === PALETTES.dark.ink;
    const restyleGradient = (g) =>
      new fabric.Gradient({
        ...g.toObject(),
        colorStops: g.colorStops.map((s) => (isInk(s.color) ? { ...s, color: palette.ink } : s)),
      });
    function walk(objects) {
      objects.forEach((o) => {
        if (o.fill === PALETTES.light.bg || o.fill === PALETTES.dark.bg)
          o.set("fill", palette.bg);
        else if (isInk(o.fill))
          o.set("fill", palette.ink);
        else if (o.fill instanceof fabric.Gradient)
          o.set("fill", restyleGradient(o.fill));
        if (isInk(o.stroke))
          o.set("stroke", palette.ink);
        else if (o.stroke instanceof fabric.Gradient)
          o.set("stroke", restyleGradient(o.stroke));
        if (o._objects) walk(o._objects);
      });
    }
    walk(canvas.getObjects());
  }

  function setTheme(dark) {
    isDarkTheme = dark;
    currentPalette = dark ? PALETTES.dark : PALETTES.light;
    setShapePalette(currentPalette.bg, currentPalette.ink); // new shapes from here on
    restyleObjects(currentPalette); // shapes already on the canvas
    applyGrid();
    canvas.requestRenderAll();
  }
  document.addEventListener("vaxyp-theme", (e) => setTheme(e.detail.dark));

  // Runs `captureFn` with the canvas forced to light palette, grid hidden,
  // and connector markers removed, then restores all three synchronously
  // (no visible flash).
  function captureInLightPalette(captureFn) {
    const wasDark = isDarkTheme;
    const wasGridVisible = gridVisible;
    gridVisible = false;
    if (wasDark)
      setTheme(false); // setTheme() re-applies the grid itself
    else applyGrid();
    clearConnectorMarkers();

    const result = captureFn();

    gridVisible = wasGridVisible;
    if (wasDark) setTheme(true);
    else applyGrid();
    refreshConnectorMarkers();
    return result;
  }

  // ── Grid background: a repeating pattern (canvas.backgroundColor), not
  //    real objects — never shows up in the object list or selection ──
  function makeGridPattern(spacingPx) {
    const tile = document.createElement("canvas");
    tile.width = spacingPx;
    tile.height = spacingPx;
    const ctx = tile.getContext("2d");
    ctx.fillStyle = currentPalette.bg;
    ctx.fillRect(0, 0, spacingPx, spacingPx);
    ctx.strokeStyle = isDarkTheme
      ? "rgba(255,255,255,0.08)"
      : "rgba(0,0,0,0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0.5, 0);
    ctx.lineTo(0.5, spacingPx);
    ctx.moveTo(0, 0.5);
    ctx.lineTo(spacingPx, 0.5);
    ctx.stroke();
    return new fabric.Pattern({ source: tile, repeat: "repeat" });
  }
  function applyGrid() {
    canvas.backgroundColor = gridVisible
      ? makeGridPattern(ppm)
      : currentPalette.bg;
    canvas.requestRenderAll();
  }
  applyGrid();

  // ── Adding shapes ────────────────────────────────────────────────
  // Fabric stacking is just render-list order: ground markings always go
  // to front, road pieces (roadConnections set) always to back, on every
  // add — so order-of-placement doesn't matter.
  // Straight road pieces take an optional length in meters as their second
  // factory argument (default 20m); other factories ignore it. Only
  // affects pieces added from here on.
  const segmentLengthInput = document.getElementById("segment-length-input");
  const segmentLengthValue = document.getElementById("segment-length-value");
  // Browsers restore a range input's position on reload without firing
  // "input" (and without moving it back to its HTML default), so force
  // both the slider and its readout back to the authored default here.
  // Steps by 0.1 m; the readout always shows one decimal with a Greek
  // decimal comma ("6,1").
  const formatLength = (m) => m.toFixed(1).replace(".", ",");
  // Items too small for the slider's 20 m starting value (road studs) name
  // their own in data-default-length, used while the slider is untouched.
  const lengthFor = (item) => {
    const value = parseFloat(segmentLengthInput.value);
    const own = item && parseFloat(item.dataset.defaultLength);
    return own && value === parseFloat(segmentLengthInput.defaultValue) ? own : value;
  };
  const showSegmentLength = () => {
    segmentLengthValue.value = formatLength(parseFloat(segmentLengthInput.value));
    document.querySelectorAll(".length-badge-value").forEach((el) => {
      el.textContent = `${formatLength(lengthFor(el.closest(".palette-item")))} μ`;
    });
  };
  segmentLengthInput.value = segmentLengthInput.defaultValue;
  showSegmentLength();
  segmentLengthInput.addEventListener("input", showSegmentLength);
  // The readout is also a text box: typing a length ("6,5" or "6.5") and
  // pressing Enter or leaving the box moves the slider there, clamped to the
  // slider's range and step. Anything unreadable just restores the value.
  function applyTypedSegmentLength() {
    const typed = parseFloat(segmentLengthValue.value.replace(",", "."));
    if (Number.isFinite(typed)) {
      const min = parseFloat(segmentLengthInput.min);
      const max = parseFloat(segmentLengthInput.max);
      segmentLengthInput.value = Math.min(max, Math.max(min, Math.round(typed * 10) / 10));
    }
    showSegmentLength();
  }
  segmentLengthValue.addEventListener("change", applyTypedSegmentLength);
  segmentLengthValue.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      applyTypedSegmentLength();
      segmentLengthValue.blur();
    } else if (e.key === "Escape") {
      showSegmentLength();
      segmentLengthValue.blur();
    }
  });
  segmentLengthValue.addEventListener("focus", () => segmentLengthValue.select());

  // Re-adds several objects at once (load, undo of delete/clear), given in
  // their stacking order. Roads go under everything and markings over
  // everything, each keeping its relative order: roads are sent back last
  // to first, since sending them first to last would reverse them (and a
  // T-junction branch would drop under its through-road's edge line).
  function addRestacked(objs) {
    objs.forEach((o) => canvas.add(o));
    objs
      .filter((o) => o.roadConnections && !o.isGroundMarking)
      .reverse()
      .forEach((o) => canvas.sendObjectToBack(o));
    objs
      .filter((o) => o.isGroundMarking)
      .forEach((o) => canvas.bringObjectToFront(o));
    sendMapToBack();
  }

  // Takes objects off the canvas (dropping them from the selection first,
  // so it isn't left holding removed objects)
  function removeObjects(objs) {
    if (canvas.getActiveObjects().some((o) => objs.includes(o))) canvas.discardActiveObject();
    objs.forEach((o) => canvas.remove(o));
    refreshConnectorMarkers(); // a neighbor's connector may now be free again
    canvas.requestRenderAll();
  }

  // Traffic-sign factories return a Promise (async image load); others
  // are synchronous. Promise.resolve() handles both uniformly.
  function addShape(key, x, y) {
    const factory = SHAPE_FACTORIES[key];
    if (!factory) return;
    const item = document.querySelector(`.palette-item[data-shape="${key}"]`);
    const lengthM = lengthFor(item) || undefined;
    Promise.resolve(factory(ppm, lengthM)).then((obj) => {
      obj.set({ left: x, top: y });
      canvas.add(obj);
      if (obj.isGroundMarking) canvas.bringObjectToFront(obj);
      else if (obj.roadConnections) canvas.sendObjectToBack(obj);
      sendMapToBack();
      canvas.setActiveObject(obj);
      pushUndo(
        () => {
          canvas.remove(obj);
          refreshConnectorMarkers();
          canvas.requestRenderAll();
        },
        () => {
          addRestacked([obj]);
          refreshConnectorMarkers();
          canvas.requestRenderAll();
        },
      );
      refreshConnectorMarkers();
      canvas.requestRenderAll();
    });
  }

  // ── Collapsible palette ──────────────────────────────────────────
  // Folds to a thin strip for more canvas, from the tab on its right edge
  // (or P); the tab, the strip or P opens it again. Remembered between
  // visits.
  const paletteEl = document.getElementById("palette");
  const paletteToggles = [
    document.getElementById("btn-palette-collapse"),
    document.getElementById("btn-palette-expand"),
  ];
  const PALETTE_COLLAPSED_KEY = "sketcher-palette-collapsed";

  function setPaletteCollapsed(collapsed) {
    if (collapsed && paletteEl.contains(document.activeElement)) document.activeElement.blur();
    paletteEl.classList.toggle("collapsed", collapsed);
    paletteToggles.forEach((b) => b.setAttribute("aria-expanded", String(!collapsed)));
    // the edge tab both folds and opens it
    const tab = paletteToggles[0];
    tab.title = collapsed
      ? "Εμφάνιση παλέτας (P)"
      : "Απόκρυψη παλέτας, για περισσότερο χώρο στον καμβά (P)";
    tab.setAttribute("aria-label", collapsed ? "Εμφάνιση παλέτας" : "Απόκρυψη παλέτας");
    try {
      localStorage.setItem(PALETTE_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // storage full or blocked: it just won't be remembered
    }
  }
  function togglePalette() {
    setPaletteCollapsed(!paletteEl.classList.contains("collapsed"));
  }
  paletteToggles.forEach((b) => b.addEventListener("click", togglePalette));
  // the canvas area is wider or narrower now: keep the selection bar in view
  paletteEl.addEventListener("transitionend", (e) => {
    if (e.target === paletteEl && e.propertyName === "width") positionSelectionBar();
  });
  // restored without the slide, so the page doesn't open with one
  paletteEl.style.transition = "none";
  setPaletteCollapsed(localStorage.getItem(PALETTE_COLLAPSED_KEY) === "1");
  void paletteEl.offsetWidth; // apply it before the transition comes back
  paletteEl.style.transition = "";

  const paletteItems = document.querySelectorAll(".palette-item");
  paletteItems.forEach((item) => {
    // Drag from the sidebar onto the canvas.
    item.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/plain", item.dataset.shape);
    });
    // Click-to-add fallback, centered in the current viewport of the canvas.
    item.addEventListener("click", () => {
      const scroll = document.getElementById("canvas-scroll");
      const x = scroll.scrollLeft + scroll.clientWidth / 2;
      const y = scroll.scrollTop + scroll.clientHeight / 2;
      addShape(item.dataset.shape, x, y);
    });
  });

  // ── Palette category filter + search ───────────────────────────────
  // Each item lists its category(-ies) in data-categories (space-separated).
  // Category and search apply together (AND): picking "Στροφές" then
  // typing "2" narrows straight to the 2-lane turns.
  const categorySelect = document.getElementById("palette-category");
  const searchInput = document.getElementById("palette-search");
  const paletteEmpty = document.getElementById("palette-empty");

  // Strip Greek tonos/diaeresis marks and normalize final sigma, so
  // "στροφη" matches "Στροφή" and "οδος"/"οδός" are treated the same.
  function normalizeGreek(str) {
    return str
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ς/g, "σ");
  }

  // Greek words decline by suffix ("λωρίδων" vs a search for "λωρίδες"),
  // so a plain substring test misses reasonable queries. As a fallback,
  // treat a query term as matching a word if they share a long-enough
  // common prefix — cheap stand-in for stemming.
  function sharesStem(term, word) {
    const len = Math.min(term.length, word.length);
    let lcp = 0;
    while (lcp < len && term[lcp] === word[lcp]) lcp++;
    return lcp >= 3 && lcp / term.length >= 0.6;
  }

  // A category's own label ("Ευθείες") should also find its items, not
  // just each item's own label — build id → label from the select options.
  const categoryLabels = {};
  categorySelect.querySelectorAll("option").forEach((opt) => {
    if (opt.value !== "all") categoryLabels[opt.value] = opt.textContent.trim();
  });

  // Items can also list extra search terms in data-keywords (space-separated)
  // for words their label doesn't contain, e.g. "αίμα" for a liquid pool.
  const paletteSearchText = new Map();
  const paletteSearchWords = new Map();
  paletteItems.forEach((item) => {
    const categories = item.dataset.categories
      ? item.dataset.categories.split(/\s+/)
      : [];
    const labels = categories.map((c) => categoryLabels[c] || "").join(" ");
    const keywords = item.dataset.keywords || "";
    const text = normalizeGreek(`${item.textContent.trim()} ${labels} ${keywords}`.trim());
    paletteSearchText.set(item, text);
    paletteSearchWords.set(item, text.split(/\s+/));
  });

  // Items sized by the segment-length slider (data-sized) get a pill on
  // their right showing the length they'll be added at. Added after the
  // search text is built, so "20,0 μ" isn't searchable.
  paletteItems.forEach((item) => {
    if (!("sized" in item.dataset)) return;
    const badge = document.createElement("span");
    badge.className = "length-badge";
    badge.title = "Το μήκος ρυθμίζεται από το πεδίο «Μήκος τμήματος»";
    badge.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18" /><circle cx="14" cy="12" r="3.5" /></svg>' +
      '<span class="length-badge-value"></span>';
    item.appendChild(badge);
  });
  showSegmentLength();

  function applyPaletteFilters() {
    const query = normalizeGreek(searchInput.value.trim());
    const searching = query.length > 0;
    const terms = searching ? query.split(/\s+/) : [];
    const category = categorySelect.value;
    let visibleCount = 0;

    paletteItems.forEach((item) => {
      const categories = item.dataset.categories
        ? item.dataset.categories.split(/\s+/)
        : [];
      const matchesCategory = category === "all" || categories.includes(category);

      let matchesSearch = true;
      if (searching) {
        const text = paletteSearchText.get(item);
        const words = paletteSearchWords.get(item);
        matchesSearch = terms.every((term) => {
          // A bare number ("3") must match as a whole word, not a
          // substring — else "3" also matches inside "135°".
          if (/^\d+$/.test(term)) return new RegExp(`\\b${term}\\b`).test(text);
          return text.includes(term) || words.some((w) => sharesStem(term, w));
        });
      }

      const visible = matchesCategory && matchesSearch;
      item.style.display = visible ? "" : "none";
      if (visible) visibleCount++;
    });
    paletteEmpty.style.display = visibleCount === 0 ? "" : "none";
    paletteEmpty.textContent = searching
      ? "Δεν βρέθηκαν στοιχεία."
      : "Δεν υπάρχουν ακόμα στοιχεία σε αυτή την κατηγορία.";
  }
  categorySelect.addEventListener("change", applyPaletteFilters);
  searchInput.addEventListener("input", applyPaletteFilters);
  applyPaletteFilters();

  const scrollWrap = document.getElementById("canvas-scroll");
  // Open centered on the working area, not the top-left corner.
  scrollWrap.scrollLeft = Math.max(0, (CANVAS_W - scrollWrap.clientWidth) / 2);
  scrollWrap.scrollTop = Math.max(0, (CANVAS_H - scrollWrap.clientHeight) / 2);
  scrollWrap.addEventListener("dragover", (e) => e.preventDefault());
  scrollWrap.addEventListener("drop", (e) => {
    e.preventDefault();
    const imageFile = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
    if (imageFile) return importMapFile(imageFile);
    const shapeKey = e.dataTransfer.getData("text/plain");
    if (!shapeKey) return;
    const rect = canvas.upperCanvasEl.getBoundingClientRect();
    addShape(shapeKey, e.clientX - rect.left, e.clientY - rect.top);
  });

  // ── Magnetic road connections ──────────────────────────────────────
  // Road pieces carry `roadConnections` (shapes.js): local points + outward
  // normal per open edge. While dragging, find a nearby, roughly-facing
  // connection point on another piece and snap position + rotation to meet
  // exactly, no gap or seam.
  const SNAP_DISTANCE = 18; // px
  const SNAP_ANGLE = 20; // ° of normal-facing tolerance to trigger a snap
  const T_JUNCTION_OVERLAP = 1; // px a perpendicular branch sinks into the through-road, to hide its edge line

  // Local connection points, transformed into canvas coordinates by the
  // object's current center/rotation (scale too, in case the "px/m" scale
  // control has resized it since it was added).
  function connectionsWorld(obj) {
    if (!obj.roadConnections) return [];
    const rad = fabric.util.degreesToRadians(obj.angle || 0);
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const center = obj.getCenterPoint();
    const scaleX = obj.scaleX || 1;
    const scaleY = obj.scaleY || 1;
    return obj.roadConnections.map((c) => {
      const lx = c.x * scaleX;
      const ly = c.y * scaleY;
      return {
        x: center.x + (lx * cos - ly * sin),
        y: center.y + (lx * sin + ly * cos),
        nx: c.nx * cos - c.ny * sin,
        ny: c.nx * sin + c.ny * cos,
        side: !!c.side,
        kind: c.kind || "road",
      };
    });
  }

  let snapIndicator = null;
  function clearSnapIndicator() {
    if (snapIndicator) {
      canvas.remove(snapIndicator);
      snapIndicator = null;
    }
  }
  function showSnapIndicator(point) {
    clearSnapIndicator();
    snapIndicator = new fabric.Circle({
      left: point.x,
      top: point.y,
      radius: 7,
      originX: "center",
      originY: "center",
      fill: "rgba(224,90,0,0.3)",
      stroke: "#e05a00",
      strokeWidth: 2,
      selectable: false,
      evented: false,
    });
    canvas.add(snapIndicator);
    canvas.bringObjectToFront(snapIndicator);
  }

  function trySnapRoadConnection(target) {
    if (!target.roadConnections || target.roadConnections.length === 0) {
      clearSnapIndicator();
      return;
    }

    const mineConns = connectionsWorld(target);
    // Drag the piece's own connector markers along with it in real time —
    // cheap (just the handful of connectors on this one object), unlike a
    // full refreshConnectorMarkers() rebuild which also has to recheck
    // every OTHER piece's occupancy and isn't worth doing every tick.
    mineConns.forEach((c, i) => {
      const m = target.roadConnections[i] && target.roadConnections[i].marker;
      if (m) m.set({ left: c.x, top: c.y });
    });

    let best = null;
    canvas.getObjects().forEach((other) => {
      if (
        other === target ||
        !other.roadConnections ||
        other.roadConnections.length === 0
      )
        return;
      const otherConns = connectionsWorld(other);
      mineConns.forEach((mine, mineIndex) => {
        otherConns.forEach((theirs) => {
          const dist = Math.hypot(theirs.x - mine.x, theirs.y - mine.y);
          if (dist > SNAP_DISTANCE) return;
          // Only like joins like (a road end never snaps to a sidewalk end).
          if (mine.kind !== theirs.kind) return;
          // Outward normals should point at each other (~180° apart).
          const dot = mine.nx * theirs.nx + mine.ny * theirs.ny;
          const facingAngle =
            Math.acos(Math.max(-1, Math.min(1, dot))) * (180 / Math.PI);
          if (Math.abs(180 - facingAngle) > SNAP_ANGLE) return;
          if (!best || dist < best.dist)
            best = { dist, mineIndex, mine, theirs };
        });
      });
    });

    if (!best) {
      clearSnapIndicator();
      return;
    }

    // Rotate first (around the object's own center); translation below
    // aligns the connection point's post-rotation position.
    const currentNormalAngle = Math.atan2(best.mine.ny, best.mine.nx);
    const desiredNormalAngle = Math.atan2(-best.theirs.ny, -best.theirs.nx);
    let deltaRad = desiredNormalAngle - currentNormalAngle;
    deltaRad = Math.atan2(Math.sin(deltaRad), Math.cos(deltaRad)); // normalize to [-PI, PI]
    target.angle =
      ((target.angle || 0) + deltaRad * (180 / Math.PI) + 360) % 360;

    // T-junction (either point `side`): nudge into the through-road so the
    // branch's fill hides its edge line. End-to-end join stays flush.
    const isTJunction = best.mine.side || best.theirs.side;
    const overlap = isTJunction ? T_JUNCTION_OVERLAP : 0;
    const destX = best.theirs.x - best.theirs.nx * overlap;
    const destY = best.theirs.y - best.theirs.ny * overlap;

    const mineAfterRotation = connectionsWorld(target)[best.mineIndex];
    target.left += destX - mineAfterRotation.x;
    target.top += destY - mineAfterRotation.y;
    // Lift the branch to the top of the road layer only (just above the
    // highest other road piece), never above vehicles, text or markings.
    if (isTJunction) {
      const others = canvas.getObjects().filter((o) => o !== target);
      const lastRoad = others.findLastIndex((o) => o.roadConnections);
      canvas.moveObjectTo(target, lastRoad + 1);
    }
    target.setCoords();

    showSnapIndicator(best.theirs);
  }

  // Snapshot a single object's transform right as a drag/scale/rotate
  // gesture starts, so object:modified (fired when it ends) can push an
  // undo step. Skipped for ActiveSelection (multi-object drag): it's a
  // temporary Fabric object that may not outlive the selection, too
  // fragile to hold a reference to for later undo.
  let transformStart = null;
  const transformOf = (t) => ({
    left: t.left,
    top: t.top,
    angle: t.angle,
    scaleX: t.scaleX,
    scaleY: t.scaleY,
    curveSag: t.curveSag,
  });
  function applyTransform(obj, snap) {
    // Bend first: it shifts left/top to keep the ends put, which the
    // snapshot's left/top then override exactly.
    if (snap.curveSag != null) setCurveBend(obj, snap.curveSag);
    obj.set({
      left: snap.left,
      top: snap.top,
      angle: snap.angle,
      scaleX: snap.scaleX,
      scaleY: snap.scaleY,
    });
    obj.setCoords();
    refreshConnectorMarkers();
    canvas.requestRenderAll();
  }
  canvas.on("mouse:down", (opt) => {
    const t = opt.target;
    transformStart = t && t.type !== "activeSelection" ? { obj: t, ...transformOf(t) } : null;
  });

  canvas.on("object:moving", (e) => trySnapRoadConnection(e.target));
  canvas.on("object:rotating", (e) => trySnapRoadConnection(e.target));
  canvas.on("object:modified", (opt) => {
    clearSnapIndicator();
    refreshConnectorMarkers();
    if (transformStart && transformStart.obj === opt.target) {
      const { obj, ...prev } = transformStart;
      const next = transformOf(obj);
      pushUndo(
        () => applyTransform(obj, prev),
        () => applyTransform(obj, next),
      );
    }
    transformStart = null;
  });
  canvas.on("mouse:up", clearSnapIndicator);

  // ── Connector availability markers ──────────────────────────────────
  // A small teal ring at every unoccupied road-piece connector. A separate,
  // non-interactive layer (not baked into each piece's group), rebuilt from
  // scratch whenever the canvas settles rather than tracked incrementally —
  // simple, and cheap at this diagram's scale.
  const CONNECTOR_OCCUPIED_DIST = 5; // px — a real snap lands exactly here or T_JUNCTION_OVERLAP px away
  const CONNECTOR_OCCUPIED_ANGLE = 10; // ° of normal-facing tolerance to count as "joined"
  let connectorMarkers = [];

  function clearConnectorMarkers() {
    connectorMarkers.forEach((m) => canvas.remove(m));
    connectorMarkers = [];
  }

  function refreshConnectorMarkers() {
    clearConnectorMarkers();
    const withWorld = canvas
      .getObjects()
      .filter((o) => o.roadConnections && o.roadConnections.length)
      .map((obj) => ({ obj, conns: connectionsWorld(obj) }));

    withWorld.forEach(({ obj, conns }) => {
      conns.forEach((c, i) => {
        const occupied = withWorld.some(({ obj: other, conns: otherConns }) => {
          if (other === obj) return false;
          return otherConns.some((oc) => {
            const dist = Math.hypot(oc.x - c.x, oc.y - c.y);
            if (dist > CONNECTOR_OCCUPIED_DIST) return false;
            const dot = c.nx * oc.nx + c.ny * oc.ny;
            const angle = Math.acos(Math.max(-1, Math.min(1, dot))) * (180 / Math.PI);
            return Math.abs(180 - angle) <= CONNECTOR_OCCUPIED_ANGLE;
          });
        });
        if (occupied) return;

        const marker = new fabric.Circle({
          left: c.x,
          top: c.y,
          radius: 5,
          originX: "center",
          originY: "center",
          fill: "rgba(14,165,165,0.25)",
          stroke: "#0ea5a5",
          strokeWidth: 1.5,
          selectable: false,
          evented: false,
          visible: gridVisible, // grid toggle also hides these; snapping itself doesn't depend on the marker being drawn
        });
        marker.isConnectorIndicator = true;
        canvas.add(marker);
        canvas.bringObjectToFront(marker);
        connectorMarkers.push(marker);
        obj.roadConnections[i].marker = marker; // lets a live drag reposition it directly, see trySnapRoadConnection
      });
    });
    canvas.requestRenderAll();
  }

  // ── Tool mode: grab-to-pan (default) vs select ────────────────────
  // Click-drag on empty canvas pans it (scrolls .canvas-scroll); objects
  // stay individually clickable/draggable in either mode. Select mode
  // trades panning for rubber-band multi-select on empty space.
  const selectToolBtn = document.getElementById("btn-select-tool");
  let selectMode = false;
  let isPanning = false;
  let panStart = { x: 0, y: 0 };
  let panScrollStart = { left: 0, top: 0 };

  function applyToolMode() {
    canvas.selection = selectMode;
    canvas.defaultCursor = selectMode ? "default" : "grab"; // cursor over empty canvas
    canvas.hoverCursor = "default"; // plain arrow over an object, either mode
    if (!selectMode) canvas.discardActiveObject();
    canvas.requestRenderAll();
    selectToolBtn.classList.toggle("active", selectMode);
    selectToolBtn.setAttribute("aria-pressed", String(selectMode));
  }
  applyToolMode();

  selectToolBtn.addEventListener("click", () => {
    selectMode = !selectMode;
    applyToolMode();
  });

  canvas.on("mouse:down", (opt) => {
    if (selectMode || measuring || erasing || opt.target) return; // let object selection / rubber-band / erasing handle it
    isPanning = true;
    panStart = { x: opt.e.clientX, y: opt.e.clientY };
    panScrollStart = { left: scrollWrap.scrollLeft, top: scrollWrap.scrollTop };
    canvas.setCursor("grabbing");
  });
  canvas.on("mouse:move", (opt) => {
    if (!isPanning) return;
    scrollWrap.scrollLeft = panScrollStart.left - (opt.e.clientX - panStart.x);
    scrollWrap.scrollTop = panScrollStart.top - (opt.e.clientY - panStart.y);
    canvas.setCursor("grabbing"); // Fabric resets the cursor on its own each move otherwise
  });
  canvas.on("mouse:up", () => {
    if (!isPanning) return;
    isPanning = false;
    canvas.setCursor(selectMode ? "default" : "grab");
  });
  // Safety net: stop panning even if the button is released outside the
  // canvas (e.g. dragged over the sidebar), where Fabric's own mouse:up
  // on the canvas element would never fire.
  window.addEventListener("mouseup", () => {
    isPanning = false;
  });

  // ── Selection bar ────────────────────────────────────────────────
  // Rotate, copy, duplicate and delete float in a small bar just below
  // whatever is selected, instead of sitting in the toolbar unusable most
  // of the time; for a text box it also carries the text formatting (see
  // below). It lives inside the scrolling canvas area, so it scrolls with
  // the canvas: only moves, zooms and resizes of the selection need
  // following.
  const selectionBar = document.getElementById("selection-bar");
  const textFormatControls = document.getElementById("text-format-controls");
  const rotateLeftBtn = document.getElementById("btn-rotate-left");
  const rotateRightBtn = document.getElementById("btn-rotate-right");
  const deleteBtn = document.getElementById("btn-delete");
  const pasteBtn = document.getElementById("btn-paste"); // enabled by the first copy

  // What the bar acts on. The measurement-label editor (a bare IText)
  // gets none: that's typing over a label, not an object to act on.
  function barTarget() {
    const obj = canvas.getActiveObject();
    if (!obj || (obj instanceof fabric.IText && !(obj instanceof fabric.Textbox))) return null;
    return obj;
  }

  function positionSelectionBar() {
    const obj = barTarget();
    if (!obj || selectionBar.hidden) return;
    const rect = obj.getBoundingRect();
    const el = canvas.wrapperEl;
    const w = selectionBar.offsetWidth;
    const h = selectionBar.offsetHeight;
    const view = {
      left: scrollWrap.scrollLeft + 4,
      top: scrollWrap.scrollTop + 4,
      right: scrollWrap.scrollLeft + scrollWrap.clientWidth - 4,
      bottom: scrollWrap.scrollTop + scrollWrap.clientHeight - 4,
    };
    const objTop = el.offsetTop + rect.top;
    const below = objTop + rect.height + 14; // clears the bottom handles
    const above = objTop - h - 48; // clears the rotation handle
    // Below if it fits in view, else above; a selection taller than the
    // view (a long road piece) gets it pinned to the view's bottom edge.
    let top = below + h <= view.bottom ? below : above >= view.top ? above : view.bottom - h;
    top = Math.max(view.top, top);
    const centre = el.offsetLeft + rect.left + rect.width / 2;
    const left = Math.max(view.left, Math.min(centre - w / 2, view.right - w));
    selectionBar.style.top = `${top}px`;
    selectionBar.style.left = `${left}px`;
  }

  function syncSelectionBar() {
    const obj = barTarget();
    selectionBar.hidden = !obj;
    if (!obj) return;
    const tb = activeTextbox();
    textFormatControls.hidden = !tb;
    if (tb) syncTextControls(tb);
    positionSelectionBar();
  }

  [
    "selection:created",
    "selection:updated",
    "selection:cleared",
    "text:selection:changed",
    "text:editing:entered",
    "text:editing:exited",
  ].forEach((ev) => canvas.on(ev, syncSelectionBar));
  canvas.on("after:render", positionSelectionBar);
  scrollWrap.addEventListener("scroll", positionSelectionBar, { passive: true });

  // Buttons keep the focus where it was: in a text box being typed in,
  // the highlighted text stays highlighted and typing carries on afterwards
  selectionBar.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) e.preventDefault();
  });

  // ── Text formatting: bold / italic / underline / size ──────────────
  // In the selection bar while a text box is selected. With part of the
  // text highlighted (while typing in the box) it formats only that part,
  // otherwise the whole box. Measurement labels are excluded: their
  // editor is a plain IText, not a Textbox.
  const fontSizeInput = document.getElementById("text-font-size");
  const FONT_SIZE_MIN = parseFloat(fontSizeInput.min);
  const FONT_SIZE_MAX = parseFloat(fontSizeInput.max);
  const FONT_SIZE_STEP = 2; // the A−/A+ buttons
  const TEXT_TOGGLES = {
    bold: {
      btn: document.getElementById("btn-text-bold"),
      prop: "fontWeight",
      on: "bold",
      off: "normal",
      isOn: (v) => v === "bold" || Number(v) >= 600,
    },
    italic: {
      btn: document.getElementById("btn-text-italic"),
      prop: "fontStyle",
      on: "italic",
      off: "normal",
      isOn: (v) => v === "italic" || v === "oblique",
    },
    underline: {
      btn: document.getElementById("btn-text-underline"),
      prop: "underline",
      on: true,
      off: false,
      isOn: (v) => !!v,
    },
  };

  function activeTextbox() {
    const obj = canvas.getActiveObject();
    return obj instanceof fabric.Textbox ? obj : null;
  }

  // [start, end, partial]: the highlighted characters, or the whole box
  function textRange(tb) {
    if (tb.isEditing && tb.selectionStart !== tb.selectionEnd)
      return [tb.selectionStart, tb.selectionEnd, true];
    return [0, tb._text.length, false];
  }

  // The full style of each character in range (line breaks skipped), or
  // the box's own when there are none
  function rangeStyles(tb) {
    const [start, end] = textRange(tb);
    const styles = [];
    for (let i = start; i < end; i++)
      if (tb._text[i] !== "\n") styles.push(tb.getStyleAtPosition(i, true));
    return styles.length ? styles : [tb];
  }

  function relayoutText(tb) {
    tb.initDimensions();
    tb.setCoords();
    tb.dirty = true;
    canvas.requestRenderAll();
  }

  function snapshotText(tb) {
    return {
      fontWeight: tb.fontWeight,
      fontStyle: tb.fontStyle,
      underline: tb.underline,
      fontSize: tb.fontSize,
      styles: structuredClone(tb.styles),
    };
  }

  // tb/range default to the selected box and its highlight; the size box
  // passes the ones it was opened on (see sizeTarget below)
  function setTextStyle(prop, value, tb = activeTextbox(), range = tb && textRange(tb)) {
    if (!tb) return;
    const before = snapshotText(tb);
    const [start, end, partial] = range;
    if (partial) {
      tb.setSelectionStyles({ [prop]: value }, start, end);
    } else {
      // the whole box: drop per-character values (e.g. the bold headings
      // of the ready-made boxes) so the new one shows everywhere
      tb.removeStyle(prop);
      tb.set(prop, value);
    }
    relayoutText(tb);
    const after = snapshotText(tb);
    pushUndo(
      () => restoreText(tb, before),
      () => restoreText(tb, after),
    );
    syncSelectionBar();
  }

  function restoreText(tb, snap) {
    const { styles, ...props } = snap;
    tb.set(props);
    tb.styles = structuredClone(styles);
    relayoutText(tb);
    syncSelectionBar();
  }

  function toggleTextStyle(name) {
    const tb = activeTextbox();
    if (!tb) return;
    const t = TEXT_TOGGLES[name];
    const allOn = rangeStyles(tb).every((s) => t.isOn(s[t.prop]));
    setTextStyle(t.prop, allOn ? t.off : t.on);
  }

  function setFontSize(size, tb, range) {
    if (!Number.isFinite(size)) return;
    const clamped = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(size)));
    setTextStyle("fontSize", clamped, tb, range);
  }

  function stepFontSize(delta) {
    const tb = activeTextbox();
    if (!tb) return;
    setFontSize(rangeStyles(tb)[0].fontSize + delta);
  }

  function syncTextControls(tb) {
    const styles = rangeStyles(tb);
    Object.values(TEXT_TOGGLES).forEach((t) => {
      const on = styles.every((s) => t.isOn(s[t.prop]));
      t.btn.classList.toggle("active", on);
      t.btn.setAttribute("aria-pressed", String(on));
    });
    // blank while the range mixes sizes; left alone while being typed in
    if (document.activeElement !== fontSizeInput) {
      const sizes = new Set(styles.map((s) => s.fontSize));
      fontSizeInput.value = sizes.size === 1 ? Math.round(styles[0].fontSize) : "";
    }
  }

  Object.entries(TEXT_TOGGLES).forEach(([name, t]) =>
    t.btn.addEventListener("click", () => toggleTextStyle(name)),
  );
  document.getElementById("btn-text-smaller").addEventListener("click", () => stepFontSize(-FONT_SIZE_STEP));
  document.getElementById("btn-text-bigger").addEventListener("click", () => stepFontSize(FONT_SIZE_STEP));
  // The size typed is applied when the field loses focus, which a click on
  // the canvas causes only after Fabric has already acted on that click
  // (maybe selecting another object or ending the typing), so it goes to
  // the box and highlight the field was opened on.
  let sizeTarget = null;
  fontSizeInput.addEventListener("focus", () => {
    const tb = activeTextbox();
    sizeTarget = tb && { tb, range: textRange(tb), value: fontSizeInput.value };
    fontSizeInput.select();
  });
  // (also fired by the spinner arrows, each click applied at once)
  fontSizeInput.addEventListener("change", () =>
    setFontSize(parseFloat(fontSizeInput.value), sizeTarget?.tb, sizeTarget?.range),
  );
  fontSizeInput.addEventListener("blur", () => {
    sizeTarget = null;
    syncSelectionBar();
  });
  fontSizeInput.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault();
    if (e.key === "Escape" && sizeTarget) fontSizeInput.value = sizeTarget.value; // so blur changes nothing
    const tb = sizeTarget?.tb;
    fontSizeInput.blur();
    // back to typing in the box, if that's where we came from
    if (tb?.isEditing && tb === activeTextbox()) tb.hiddenTextarea?.focus();
  });

  // Ctrl+B / Ctrl+I / Ctrl+U, while a text box is selected or typed in
  document.addEventListener("keydown", (e) => {
    if ((!e.ctrlKey && !e.metaKey) || e.shiftKey || e.altKey) return;
    const name = { KeyB: "bold", KeyI: "italic", KeyU: "underline" }[e.code];
    const tb = activeTextbox();
    if (!name || !tb) return;
    const t = e.target;
    if ((t.tagName === "INPUT" || t.tagName === "TEXTAREA") && t !== tb.hiddenTextarea) return;
    e.preventDefault();
    toggleTextStyle(name);
  });

  // ── Rotation ─────────────────────────────────────────────────────
  function rotateSelected(deltaDeg) {
    const obj = canvas.getActiveObject();
    if (!obj) return;
    const prevAngle = obj.angle || 0;
    const nextAngle = (prevAngle + deltaDeg + 360) % 360;
    const turn = (angle) => {
      obj.rotate(angle);
      obj.setCoords(); // recalc the selection border/handles — rotate() alone leaves them stale
      refreshConnectorMarkers(); // toolbar rotate bypasses object:modified, so refresh markers directly
      canvas.requestRenderAll();
    };
    turn(nextAngle);
    pushUndo(
      () => turn(prevAngle),
      () => turn(nextAngle),
    );
  }
  rotateLeftBtn.addEventListener("click", () => rotateSelected(-45));
  rotateRightBtn.addEventListener("click", () => rotateSelected(45));

  // ── Delete ───────────────────────────────────────────────────────
  function deleteSelected() {
    const selected = canvas.getActiveObjects();
    if (selected.length === 0) return;
    canvas.discardActiveObject();
    // The map (selectable only while adjusting it) has its own remove/undo,
    // which puts it back under the road pieces rather than on top.
    if (selected.includes(mapImage)) replaceMap(null);
    // In stacking order, so undo puts them back the way they were layered
    // (a shift-click selection lists them in click order).
    const stack = canvas.getObjects();
    const objs = selected
      .filter((o) => !o.isMapImage)
      .sort((a, b) => stack.indexOf(a) - stack.indexOf(b));
    if (objs.length === 0) return;
    removeObjects(objs);
    pushUndo(
      () => {
        addRestacked(objs);
        refreshConnectorMarkers();
        canvas.requestRenderAll();
      },
      () => removeObjects(objs),
    );
  }
  deleteBtn.addEventListener("click", deleteSelected);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Delete" && e.key !== "Backspace") return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    const obj = canvas.getActiveObject();
    if (obj && obj.isEditing) return; // don't eat backspace while typing in a Textbox
    deleteSelected();
  });

  // ── Measurement tool ─────────────────────────────────────────────
  // First click drops a marker and a dashed preview line that tracks the
  // mouse, updating its distance label live; second click finalizes it
  // into a "|——————|" mark — a line with a perpendicular tick at each end
  // — grouped into one selectable/movable object.
  const measureBtn = document.getElementById("btn-measure");
  const calibrateBtn = document.getElementById("btn-map-calibrate");
  const calibratePanel = document.getElementById("map-calibrate-panel");
  const calibrateInput = document.getElementById("map-calibrate-distance");
  const TICK_HALF = 5; // px on each side of the line, i.e. a 10px tick

  // Perpendicular unit vector to the line from p1 to p2 (zero if p1===p2).
  function perpUnit(p1, p2) {
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    const ux = (p2.x - p1.x) / len;
    const uy = (p2.y - p1.y) / len;
    return { nx: -uy, ny: ux };
  }
  function tickEndpoints(p, nx, ny) {
    return [
      p.x - nx * TICK_HALF,
      p.y - ny * TICK_HALF,
      p.x + nx * TICK_HALF,
      p.y + ny * TICK_HALF,
    ];
  }

  let previewLine = null;
  let previewTick1 = null;
  let previewTick2 = null;
  let previewLabel = null;

  function clearMeasurePreview() {
    [previewLine, previewTick1, previewTick2, previewLabel].forEach(
      (o) => o && canvas.remove(o),
    );
    previewLine = previewTick1 = previewTick2 = previewLabel = null;
  }

  function stopMeasuring() {
    measuring = false;
    measurePoints = [];
    clearMeasurePreview();
    measureBtn.classList.remove("active");
    calibrating = false;
    calibrationPending = null;
    calibrateBtn.classList.remove("active");
    calibratePanel.hidden = true;
    canvas.skipTargetFind = false;
    canvas.selection = selectMode;
    canvas.defaultCursor = selectMode ? "default" : "grab";
    canvas.requestRenderAll();
  }

  measureBtn.addEventListener("click", () => {
    if (measuring && !calibrating) {
      stopMeasuring();
      return;
    }
    stopMeasuring(); // in case it's calibrating
    stopErasing();
    measuring = true;
    measurePoints = [];
    measureBtn.classList.add("active");
    canvas.discardActiveObject();
    canvas.selection = false;
    canvas.skipTargetFind = true; // a drag over a road piece draws the measurement instead of moving the piece
    canvas.defaultCursor = "crosshair";
    canvas.requestRenderAll();
    if (mapImage && !mapImage.calibrated && !mapImage.measureWarned) {
      mapImage.measureWarned = true;
      window.displayNotification(
        "Ο χάρτης φόντου δεν έχει βαθμονομηθεί, οπότε οι αποστάσεις πάνω του δεν είναι ακριβείς.",
        "warning",
      );
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (measuring) return stopMeasuring();
    if (erasing) return stopErasing();
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (canvas.getActiveObject()) {
      canvas.discardActiveObject();
      canvas.requestRenderAll();
    }
  });

  canvas.on("mouse:down", (opt) => {
    if (!measuring || measurePoints.length > 0) return;
    const p = canvas.getPointer(opt.e);

    measurePoints.push(p);
    // Give the start tick a vertical default so it reads as a "|" mark
    // right away, before the line has a direction to derive it from.
    previewLine = new fabric.Line([p.x, p.y, p.x, p.y], {
      stroke: LINE_COLOR,
      strokeWidth: 2,
      strokeDashArray: [6, 4],
      selectable: false,
      evented: false,
    });
    previewTick1 = new fabric.Line(tickEndpoints(p, 0, 1), {
      stroke: LINE_COLOR,
      strokeWidth: 2,
      selectable: false,
      evented: false,
    });
    previewTick2 = new fabric.Line(tickEndpoints(p, 0, 1), {
      stroke: LINE_COLOR,
      strokeWidth: 2,
      selectable: false,
      evented: false,
    });
    previewLabel = new fabric.Text("0.00 m", {
      originX: "center", // centered over the line, so an edited label stays centered too
      left: p.x,
      top: p.y - 16,
      fontSize: 14,
      fill: LINE_COLOR,
      selectable: false,
      evented: false,
    });
    canvas.add(previewLine, previewTick1, previewTick2, previewLabel);
    canvas.defaultCursor = "none"; // hide the cursor while dragging the measurement out
    canvas.requestRenderAll();
  });

  canvas.on("mouse:up", (opt) => {
    if (!measuring || measurePoints.length === 0 || calibrationPending) return;
    const p1 = measurePoints[0];
    const p = canvas.getPointer(opt.e);
    if (calibrating) return finishCalibrationLine(p1, p);
    const distM = (Math.hypot(p.x - p1.x, p.y - p1.y) / ppm).toFixed(2);
    const { nx, ny } = perpUnit(p1, p);
    clearMeasurePreview();

    const line = new fabric.Line([p1.x, p1.y, p.x, p.y], {
      stroke: LINE_COLOR,
      strokeWidth: 2,
      selectable: false,
      evented: false,
    });
    const tick1 = new fabric.Line(tickEndpoints(p1, nx, ny), {
      stroke: LINE_COLOR,
      strokeWidth: 2,
      selectable: false,
      evented: false,
    });
    const tick2 = new fabric.Line(tickEndpoints(p, nx, ny), {
      stroke: LINE_COLOR,
      strokeWidth: 2,
      selectable: false,
      evented: false,
    });
    const label = new fabric.Text(`${distM} m`, {
      originX: "center",
      left: (p1.x + p.x) / 2,
      top: (p1.y + p.y) / 2 - 16,
      fontSize: 14,
      fill: LINE_COLOR,
      selectable: false,
      evented: false,
    });
    const measurement = new fabric.Group([line, tick1, tick2, label], {
      subTargetCheck: false,
    });
    measurement.isMeasurement = true; // double-click edits its label, see "Measurement labels"
    canvas.add(measurement);
    pushUndo(
      () => removeObjects([measurement]),
      () => {
        canvas.add(measurement);
        canvas.requestRenderAll();
      },
    );

    // stopMeasuring() resets the cursor straight to default/grab, so it
    // never flashes back to a crosshair before the tool deactivates.
    stopMeasuring();
  });

  canvas.on("mouse:move", (opt) => {
    if (!measuring || measurePoints.length === 0 || !previewLine || calibrationPending) return;
    const p1 = measurePoints[0];
    const p = canvas.getPointer(opt.e);
    const distM = (Math.hypot(p.x - p1.x, p.y - p1.y) / ppm).toFixed(2);
    const { nx, ny } = perpUnit(p1, p);

    previewLine.set({ x2: p.x, y2: p.y });
    const [t1x1, t1y1, t1x2, t1y2] = tickEndpoints(p1, nx, ny);
    previewTick1.set({ x1: t1x1, y1: t1y1, x2: t1x2, y2: t1y2 });
    const [t2x1, t2y1, t2x2, t2y2] = tickEndpoints(p, nx, ny);
    previewTick2.set({ x1: t2x1, y1: t2y1, x2: t2x2, y2: t2y2 });
    previewLabel.set({
      left: (p1.x + p.x) / 2,
      top: (p1.y + p.y) / 2 - 16,
      text: `${distM} m`,
    });
    canvas.requestRenderAll();
  });

  // ── Measurement labels ───────────────────────────────────────────
  // Double-clicking a measurement puts a temporary IText over its label,
  // so the officer can type anything instead of the measured distance
  // ("≈ 15 μ", "Α–Β", or nothing at all). The label itself stays a plain
  // Text inside the group; only its text changes.
  function setMeasurementLabel(group, label, text) {
    label.set("text", text);
    group.triggerLayout(); // refit the group's box to the new label width
    group.setCoords();
    canvas.requestRenderAll();
  }

  canvas.on("mouse:dblclick", (opt) => {
    const group = opt.target;
    if (!group || !group.isMeasurement || measuring || erasing) return;
    const label = group.getObjects().find((o) => o instanceof fabric.Text);
    const { translateX, translateY, angle, scaleX, scaleY } = fabric.util.qrDecompose(
      label.calcTransformMatrix(),
    );
    const editor = new fabric.IText(label.text, {
      originX: "center",
      originY: "center",
      left: translateX,
      top: translateY,
      angle,
      scaleX,
      scaleY,
      fontSize: label.fontSize,
      fontFamily: label.fontFamily,
      fill: label.fill,
    });
    label.set("visible", false);
    group.dirty = true;
    canvas.add(editor);
    canvas.setActiveObject(editor);
    editor.enterEditing();
    editor.selectAll();

    editor.on("editing:exited", () => {
      const prevText = label.text;
      label.set("visible", true);
      setMeasurementLabel(group, label, editor.text);
      canvas.remove(editor);
      const nextText = editor.text;
      if (nextText !== prevText)
        pushUndo(
          () => setMeasurementLabel(group, label, prevText),
          () => setMeasurementLabel(group, label, nextText),
        );
    });
  });

  // ── Map calibration ──────────────────────────────────────────────
  // The measure tool's drag-a-line gesture, over a distance the officer
  // knows (a lane, a road's width, the map's own scale bar). The map is
  // then rescaled so that line is exactly that many meters at the current
  // px/m, so vehicles and roads dropped on it come out the right size.
  // It scales around the line's midpoint, so that stretch stays in view.
  function startCalibrating() {
    stopMeasuring();
    stopErasing();
    measuring = true;
    calibrating = true;
    calibrateBtn.classList.add("active");
    canvas.discardActiveObject();
    canvas.selection = false;
    canvas.skipTargetFind = true; // a drag over the map (or a piece) draws the line instead of moving it
    canvas.defaultCursor = "crosshair";
    canvas.requestRenderAll();
  }
  calibrateBtn.addEventListener("click", () => {
    if (calibrating) stopMeasuring();
    else startCalibrating();
  });

  // The line stays drawn while the panel asks for its real length.
  function finishCalibrationLine(p1, p2) {
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 10) {
      clearMeasurePreview();
      measurePoints = [];
      canvas.defaultCursor = "crosshair";
      canvas.requestRenderAll();
      window.displayNotification(
        "Σύρετε μια γραμμή πάνω σε απόσταση του χάρτη που γνωρίζετε.",
        "warning",
      );
      return;
    }
    calibrationPending = { p1, p2 };
    canvas.defaultCursor = "crosshair";
    canvas.setCursor("crosshair");
    calibrateInput.value = "";
    calibratePanel.hidden = false;
    calibrateInput.focus();
  }

  function applyCalibration() {
    const realM = parseFloat(calibrateInput.value.replace(",", "."));
    if (!(realM > 0)) {
      window.displayNotification("Δώστε την πραγματική απόσταση σε μέτρα.", "warning");
      calibrateInput.focus();
      return;
    }
    const { p1, p2 } = calibrationPending;
    const k = (realM * ppm) / Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const cx = (p1.x + p2.x) / 2;
    const cy = (p1.y + p2.y) / 2;
    const map = mapImage;
    const prev = {
      left: map.left,
      top: map.top,
      scaleX: map.scaleX,
      scaleY: map.scaleY,
      calibrated: map.calibrated,
    };
    const next = {
      left: cx + (map.left - cx) * k,
      top: cy + (map.top - cy) * k,
      scaleX: map.scaleX * k,
      scaleY: map.scaleY * k,
      calibrated: true,
    };
    const setMap = (state) => {
      map.set(state);
      map.setCoords();
      canvas.requestRenderAll();
    };
    setMap(next);
    pushUndo(
      () => setMap(prev),
      () => setMap(next),
    );
    stopMeasuring();
    const upscale = mapUpscale();
    window.displayNotification(
      upscale > 1.5
        ? `Η κλίμακα ρυθμίστηκε. Ο χάρτης εμφανίζεται μεγεθυμένος ×${upscale.toFixed(1).replace(".", ",")}, γι' αυτό είναι θολός· πατήστε «1:1» για πιο καθαρή εικόνα.`
        : "Η κλίμακα του χάρτη φόντου ρυθμίστηκε.",
    );
  }
  document
    .getElementById("btn-map-calibrate-apply")
    .addEventListener("click", applyCalibration);
  document
    .getElementById("btn-map-calibrate-cancel")
    .addEventListener("click", stopMeasuring);
  calibrateInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") applyCalibration();
  });

  // ── Undo / redo ──────────────────────────────────────────────────
  // Flat stacks of steps, pushed by whatever just mutated the canvas
  // (add/delete/rotate/drag/erase…). Each step carries its own pair of
  // functions, one putting things back exactly as they were and one doing
  // the change again, so this file doesn't need a single shared notion of
  // "canvas state" to snapshot. Undoing moves a step onto the redo stack;
  // doing anything new empties it, as in any editor.
  const undoBtn = document.getElementById("btn-undo");
  const redoBtn = document.getElementById("btn-redo");
  function updateUndoButtons() {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  }
  // Each step also remembers the zoom it was recorded at: steps restore raw
  // pixel positions and sizes, or re-add objects that missed every zoom
  // since. So undo/redo puts the scene back at that zoom, runs the step,
  // then zooms everything (now including whatever it re-added) back again.
  function pushUndo(undo, redo) {
    undoStack.push({ undo, redo, view: { ...view } });
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    redoStack.length = 0;
    updateUndoButtons();
  }
  function replayStep(from, to, run) {
    const step = from.pop();
    if (!step) return;
    const current = { ...view };
    setView(step.view);
    step[run]();
    setView(current);
    to.push(step);
    refreshConnectorMarkers(); // any the step rebuilt were rebuilt at its zoom
    canvas.requestRenderAll();
    updateUndoButtons();
  }
  undoBtn.addEventListener("click", () => replayStep(undoStack, redoStack, "undo"));
  redoBtn.addEventListener("click", () => replayStep(redoStack, undoStack, "redo"));
  updateUndoButtons();
  // Ctrl+Z undoes; Ctrl+Y or Ctrl+Shift+Z redoes
  document.addEventListener("keydown", (e) => {
    if ((!e.ctrlKey && !e.metaKey) || e.altKey) return;
    const redo = e.code === "KeyY" || (e.code === "KeyZ" && e.shiftKey);
    if (e.code !== "KeyZ" && !redo) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    e.preventDefault(); // stop the browser's own undo (e.g. in a contenteditable) from also firing
    (redo ? redoBtn : undoBtn).click();
  });

  // ── Eraser ───────────────────────────────────────────────────────
  // Reuses Fabric's own free-drawing brush to track the drag into a Path,
  // then discards that path and reapplies its shape as an inverted
  // clipPath on every piece it overlaps — punching a permanent hole rather
  // than deleting the object. The clip lives in the piece's own local
  // coordinates, so the hole moves, rotates and scales (zoom included)
  // with the piece without any help. Multiple erases on the
  // same piece accumulate into a new clipPath group each time (rather than
  // mutating the existing one in place), so undo is just restoring
  // whichever clipPath (or none) was there right before this stroke.
  const eraseBtn = document.getElementById("btn-erase");
  const ERASER_WIDTH_PX = 24;

  // A ring cursor the same size as the brush, so it's obvious how wide a
  // stroke will land before clicking. Fabric only honors freeDrawingCursor
  // (not defaultCursor/hoverCursor) while isDrawingMode is on.
  const ERASER_CURSOR = (() => {
    const r = ERASER_WIDTH_PX / 2;
    const size = ERASER_WIDTH_PX + 4; // pad so the stroke outline isn't clipped
    const c = size / 2;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      `<circle cx="${c}" cy="${c}" r="${r}" fill="rgba(255,255,255,0.35)" stroke="#333" stroke-width="2"/>` +
      `</svg>`;
    return `url('data:image/svg+xml;utf8,${encodeURIComponent(svg)}') ${c} ${c}, crosshair`;
  })();

  // Rebuilt from raw stroke data every time, never by reusing a prior
  // clip's actual Path objects: adding an object to a new Group
  // reparents it, which would silently hollow out that prior group —
  // corrupting it for anyone (e.g. undo) still holding a reference.
  function buildEraserClip(strokes) {
    const cuts = strokes.map((d) => new fabric.Path(d.path, { ...d, fill: null }));
    const clip = new fabric.Group(cuts, { inverted: true });
    clip.isEraserClip = true;
    clip.eraserStrokes = strokes;
    return clip;
  }

  // Raw data for a stroke `path` placed by `matrix` instead of its own
  // transform — how a canvas-space stroke is re-expressed in a piece's
  // local plane, where its clipPath lives.
  function strokeDataAt(path, matrix, overrides) {
    const placed = new fabric.Path(path.path, { ...path.toObject(), ...overrides });
    fabric.util.applyTransformToObject(placed, matrix);
    return placed.toObject();
  }
  const canvasToLocal = (obj) => fabric.util.invertTransform(obj.calcTransformMatrix());

  // A loaded clip is a plain group, without the raw strokes a later erase
  // rebuilds from (and, from sketches saved before holes moved with their
  // pieces, in absolute canvas coordinates): rebuild it from its own
  // paths, in the piece's local plane.
  function adoptLoadedClip(obj) {
    const clip = obj.clipPath;
    if (!clip) return;
    const toLocal = clip.absolutePositioned ? canvasToLocal(obj) : [1, 0, 0, 1, 0, 0];
    obj.clipPath = buildEraserClip(
      clip
        .getObjects()
        .map((p) =>
          strokeDataAt(p, fabric.util.multiplyTransformMatrices(toLocal, p.calcTransformMatrix())),
        ),
    );
  }

  function applyEraseStroke(erasePath) {
    const strokeBounds = erasePath.getBoundingRect();
    const changes = [];

    canvas.getObjects().forEach((obj) => {
      if (obj.isConnectorIndicator || obj.isMapImage) return;
      const b = obj.getBoundingRect();
      const overlaps =
        strokeBounds.left < b.left + b.width &&
        strokeBounds.left + strokeBounds.width > b.left &&
        strokeBounds.top < b.top + b.height &&
        strokeBounds.top + strokeBounds.height > b.top;
      if (!overlaps) return;

      // The live drag-preview brush is translucent for UX (see the eraseBtn
      // click handler), but the clip mask itself needs a fully opaque stroke
      // — a translucent one only partially masks, rendering "erased" areas
      // faded instead of actually removed.
      const strokeData = strokeDataAt(
        erasePath,
        fabric.util.multiplyTransformMatrices(canvasToLocal(obj), erasePath.calcTransformMatrix()),
        { stroke: "rgba(0,0,0,1)", opacity: 1 },
      );
      const prevClipPath = obj.clipPath;
      const prevStrokes = prevClipPath && prevClipPath.isEraserClip ? prevClipPath.eraserStrokes : [];
      const newClipPath = buildEraserClip([...prevStrokes, strokeData]);

      changes.push({ obj, prevClipPath, newClipPath });
      obj.clipPath = newClipPath;
      obj.dirty = true;
    });

    if (changes.length > 0) {
      const setClips = (which) => {
        changes.forEach((c) => {
          c.obj.clipPath = c[which];
          c.obj.dirty = true;
        });
        canvas.requestRenderAll();
      };
      pushUndo(
        () => setClips("prevClipPath"),
        () => setClips("newClipPath"),
      );
    }
    canvas.requestRenderAll();
  }

  function stopErasing() {
    erasing = false;
    canvas.isDrawingMode = false;
    // If this cancels a stroke mid-drag (e.g. Escape while the mouse is
    // still held down), Fabric's own mouseup handler for drawing mode never
    // runs — it only fires when isDrawingMode is still true — so its
    // internal "currently drawing" flag would otherwise stay stuck on,
    // making the very next mousemove after re-entering eraser mode resume
    // drawing without a new mousedown. Reset it by hand along with the
    // live brush preview (drawn to contextTop, not a real object), which
    // likewise never gets to clean itself up the way a completed stroke's
    // own path:created flow does.
    canvas._isCurrentlyDrawing = false;
    canvas.clearContext(canvas.contextTop);
    eraseBtn.classList.remove("active");
    canvas.selection = selectMode;
    canvas.defaultCursor = selectMode ? "default" : "grab";
  }

  eraseBtn.addEventListener("click", () => {
    if (erasing) {
      stopErasing();
      return;
    }
    stopMeasuring();
    erasing = true;
    eraseBtn.classList.add("active");
    canvas.freeDrawingBrush = new fabric.PencilBrush(canvas);
    canvas.freeDrawingBrush.width = ERASER_WIDTH_PX;
    canvas.freeDrawingBrush.color = "rgba(255,255,255,0.5)"; // live drag preview only — the real erase is an invisible clip, see path:created
    canvas.isDrawingMode = true;
    canvas.selection = false;
    canvas.freeDrawingCursor = ERASER_CURSOR;
  });

  canvas.on("path:created", (e) => {
    if (!erasing) return;
    canvas.remove(e.path);
    applyEraseStroke(e.path);
  });

  // ── Grid toggle ──────────────────────────────────────────────────
  const gridBtn = document.getElementById("btn-grid");
  gridBtn.addEventListener("click", () => {
    gridVisible = !gridVisible;
    gridBtn.classList.toggle("active", gridVisible);
    gridBtn.setAttribute("aria-checked", String(gridVisible));
    gridBtn.title = gridVisible ? "Απόκρυψη κανάβου (H)" : "Εμφάνιση κανάβου (H)";
    applyGrid();
    // Hide/show the connector markers along with the grid — purely visual, snapping doesn't depend on them being drawn.
    connectorMarkers.forEach((m) => m.set("visible", gridVisible));
    canvas.requestRenderAll();
  });

  // ── Tool keybindings ─────────────────────────────────────────────
  // Letter shortcuts toggle the same tool buttons a click would, so all
  // the mutual-exclusion/cleanup logic in their click handlers (stopping
  // whichever other tool was active, etc.) is reused rather than duplicated.
  const TOOL_KEY_BUTTONS = {
    KeyV: selectToolBtn, // pointer/select — "V" as in most design tools
    KeyM: measureBtn,
    KeyE: eraseBtn,
    KeyH: gridBtn, // "H" toggles the grid
    KeyP: { click: togglePalette }, // "P" shows/hides the palette
  };
  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    const obj = canvas.getActiveObject();
    if (obj && obj.isEditing) return; // don't hijack letters typed into a Textbox
    const btn = TOOL_KEY_BUTTONS[e.code]; // e.code = physical key, layout-independent (works with Greek layout too)
    if (btn) btn.click();
  });

  // ── Scale (px per meter) ─────────────────────────────────────────
  // Changing the scale re-scales everything already on the canvas too —
  // position and size are both multiplied by the same ratio, around the
  // center of the current viewport (not the canvas origin), so whatever
  // is on screen stays roughly centered instead of zooming away toward
  // one corner of the much-bigger 6000x4200 canvas.
  const scaleInput = document.getElementById("scale-input");
  // Zooming maps every canvas position p to r·p + t and scales sizes by r.
  // `view` accumulates that mapping since startup (canvas px = k·world + x/y),
  // so undo can tell which zoom each of its steps was recorded at.
  const view = { k: 1, x: 0, y: 0 };
  function transformObjects(objects, r, tx, ty) {
    objects.forEach((obj) => {
      obj.set({
        left: r * obj.left + tx,
        top: r * obj.top + ty,
        scaleX: obj.scaleX * r,
        scaleY: obj.scaleY * r,
      });
      obj.setCoords();
    });
  }
  // Rescales the whole scene to the `next` view (undo uses this as well).
  function setView(next) {
    const r = next.k / view.k;
    transformObjects(canvas.getObjects(), r, next.x - r * view.x, next.y - r * view.y);
    Object.assign(view, next);
  }

  scaleInput.addEventListener("change", (e) => {
    const newPpm = parseFloat(e.target.value) || 40;
    if (newPpm !== ppm) {
      const r = newPpm / ppm;
      const cx = scrollWrap.scrollLeft + scrollWrap.clientWidth / 2;
      const cy = scrollWrap.scrollTop + scrollWrap.clientHeight / 2;
      setView({ k: view.k * r, x: cx + (view.x - cx) * r, y: cy + (view.y - cy) * r });
      ppm = newPpm;
    }
    applyGrid();
    canvas.requestRenderAll();
  });

  const ZOOM_STEP = 5;
  function stepZoom(delta) {
    const min = parseFloat(scaleInput.min) || 5;
    const next = Math.max(min, (parseFloat(scaleInput.value) || 40) + delta);
    scaleInput.value = next;
    scaleInput.dispatchEvent(new Event("change"));
  }
  document
    .getElementById("btn-zoom-in")
    .addEventListener("click", () => stepZoom(ZOOM_STEP));
  document
    .getElementById("btn-zoom-out")
    .addEventListener("click", () => stepZoom(-ZOOM_STEP));
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    if (e.key === "=" || e.key === "+") {
      e.preventDefault(); // stop the browser's own page-zoom
      stepZoom(ZOOM_STEP);
    } else if (e.key === "-") {
      e.preventDefault();
      stepZoom(-ZOOM_STEP);
    } else if (e.key === "0") {
      e.preventDefault();
      scaleInput.value = 40; // the default scale — see its initial value in the markup
      scaleInput.dispatchEvent(new Event("change"));
    }
  });

  // ── Map background ───────────────────────────────────────────────
  // An optional screenshot of the scene's map (Google Maps etc.) to draw
  // over. It's an ordinary canvas object kept at the very bottom, so the
  // px/m zoom above rescales it along with everything else, but it's
  // locked unless "adjust" is on, and left out of the export crop, the
  // eraser, Clear and saved sketches. One map at a time; it's never stored.
  const mapFileInput = document.getElementById("map-file-input");
  const mapControls = document.getElementById("map-controls");
  const mapAdjustBtn = document.getElementById("btn-map-adjust");
  const mapOpacityInput = document.getElementById("map-opacity");
  let mapAdjusting = false;

  function sendMapToBack() {
    if (mapImage) canvas.sendObjectToBack(mapImage);
  }

  // Bicubic rather than the browser's default bilinear when the map is
  // drawn enlarged, so it's less blocky. Set on every render because
  // exports draw to a fresh context.
  canvas.on("before:render", ({ ctx }) => {
    ctx.imageSmoothingQuality = "high";
  });

  // How much the map is enlarged in device pixels; past ~1.5× the
  // screenshot visibly blurs.
  function mapUpscale() {
    return mapImage.scaleX * window.devicePixelRatio;
  }

  // Locked, the map ignores the mouse entirely: drags pan the canvas and
  // rubber-band selection skips it. Unlocked, it moves and rotates with
  // Fabric's own handles; its scale stays whatever calibration set.
  function applyMapLock() {
    if (!mapImage) return;
    mapImage.set({ selectable: mapAdjusting, evented: mapAdjusting });
    if (!mapAdjusting && canvas.getActiveObjects().includes(mapImage))
      canvas.discardActiveObject();
  }

  function updateMapControls() {
    mapControls.hidden = !mapImage;
    if (!mapImage) mapAdjusting = false;
    mapAdjustBtn.classList.toggle("active", mapAdjusting);
    mapAdjustBtn.setAttribute("aria-pressed", String(mapAdjusting));
    if (mapImage) mapOpacityInput.value = Math.round(mapImage.opacity * 100);
  }

  // Swaps the current map for `next` (either may be null) without an undo
  // step, so undo itself can use it. Returns the map it replaced.
  function swapMap(next) {
    const prev = mapImage;
    if (calibrating) stopMeasuring(); // a calibration line drawn on the old map
    if (prev) {
      if (canvas.getActiveObjects().includes(prev)) canvas.discardActiveObject();
      canvas.remove(prev);
    }
    mapImage = next;
    if (next) {
      canvas.add(next);
      sendMapToBack();
    }
    applyMapLock();
    updateMapControls();
    canvas.requestRenderAll();
    return prev;
  }
  function replaceMap(next) {
    const prev = swapMap(next);
    pushUndo(
      () => swapMap(prev),
      () => swapMap(next),
    );
  }

  function importMapFile(file) {
    if (mapImage && !confirm("Αντικατάσταση του υπάρχοντος χάρτη φόντου;")) return;
    const reader = new FileReader();
    reader.onload = () =>
      fabric.Image.fromURL(reader.result)
        .then((img) => {
          // Natural size, shrunk to fit the visible area if bigger;
          // calibrating sets its real scale afterwards.
          const fit = Math.min(
            1,
            scrollWrap.clientWidth / img.width,
            scrollWrap.clientHeight / img.height,
          );
          img.set({
            originX: "center",
            originY: "center",
            left: scrollWrap.scrollLeft + scrollWrap.clientWidth / 2,
            top: scrollWrap.scrollTop + scrollWrap.clientHeight / 2,
            scaleX: fit,
            scaleY: fit,
            opacity: mapOpacityInput.value / 100,
            lockScalingX: true,
            lockScalingY: true,
            lockSkewingX: true,
            lockSkewingY: true,
            hoverCursor: "move",
          });
          // Rotation handle only; the corner/side handles would rescale it.
          img.setControlsVisibility({
            tl: false, tr: false, bl: false, br: false,
            ml: false, mr: false, mt: false, mb: false,
          });
          img.isMapImage = true;
          img.calibrated = false;
          replaceMap(img);
          startCalibrating();
          window.displayNotification(
            "Ο χάρτης φόντου προστέθηκε. Βαθμονομήστε τον: σύρετε μια γραμμή πάνω σε απόσταση που γνωρίζετε (π.χ. πλάτος δρόμου).",
          );
        })
        .catch(() =>
          window.displayNotification("Η εικόνα δεν μπόρεσε να φορτωθεί.", "warning"),
        );
    reader.readAsDataURL(file);
  }

  document
    .getElementById("btn-map-import")
    .addEventListener("click", () => mapFileInput.click());
  mapFileInput.addEventListener("change", () => {
    const file = mapFileInput.files[0];
    mapFileInput.value = ""; // so picking the same file again still fires "change"
    if (file) importMapFile(file);
  });
  // Ctrl+V straight from a screenshot tool. Dropping an image file onto the
  // canvas is handled by the palette's drop handler above.
  document.addEventListener("paste", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    const item = [...e.clipboardData.items].find(
      (i) => i.kind === "file" && i.type.startsWith("image/"),
    );
    if (item) {
      e.preventDefault();
      importMapFile(item.getAsFile());
      return;
    }
    // Otherwise it's copied sketch objects: from this window (the internal
    // clipboard) or, tagged on the system clipboard, from another one.
    const text = e.clipboardData.getData("text/plain");
    if (text.startsWith(CLIPBOARD_TAG)) {
      try {
        sketchClipboard = JSON.parse(text.slice(CLIPBOARD_TAG.length));
        pasteBtn.disabled = false;
      } catch {
        /* malformed — fall back to the internal clipboard */
      }
    }
    if (!sketchClipboard) return;
    e.preventDefault();
    pasteClipboard();
  });
  mapAdjustBtn.addEventListener("click", () => {
    if (measuring) stopMeasuring();
    if (erasing) stopErasing();
    mapAdjusting = !mapAdjusting;
    applyMapLock();
    if (mapAdjusting) canvas.setActiveObject(mapImage);
    updateMapControls();
    canvas.requestRenderAll();
  });
  // "1:1" sets the sketch zoom so the map shows at the screenshot's own
  // resolution, the sharpest it can look. Sizes and distances don't change,
  // since the zoom rescales the whole sketch together.
  document.getElementById("btn-map-native").addEventListener("click", () => {
    if (!mapImage) return;
    const min = parseFloat(scaleInput.min) || 5;
    scaleInput.value = Math.max(min, Math.round(ppm / mapUpscale()));
    scaleInput.dispatchEvent(new Event("change"));
  });
  mapOpacityInput.addEventListener("input", () => {
    if (!mapImage) return;
    mapImage.set("opacity", mapOpacityInput.value / 100);
    canvas.requestRenderAll();
  });
  document
    .getElementById("btn-map-remove")
    .addEventListener("click", () => replaceMap(null));
  updateMapControls();

  // ── Export / clear ───────────────────────────────────────────────
  // Shared by both export buttons: bounding box of everything drawn,
  // padded and clamped to the canvas — crops out the mostly-blank working
  // area. Excludes connector markers (transient editing aid, would pad
  // the crop by a few px). A map counts too, unpadded, so the export is
  // exactly the screenshot unless something is drawn past its edges.
  function getExportCropBounds(pad) {
    const objects = canvas.getObjects().filter((o) => !o.isConnectorIndicator);
    if (objects.length === 0) return null;

    canvas.discardActiveObject();

    const bounds = objects.reduce(
      (acc, o) => {
        const r = o.getBoundingRect();
        const p = o.isMapImage ? 0 : pad;
        return {
          left: Math.min(acc.left, r.left - p),
          top: Math.min(acc.top, r.top - p),
          right: Math.max(acc.right, r.left + r.width + p),
          bottom: Math.max(acc.bottom, r.top + r.height + p),
        };
      },
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );

    const left = Math.max(0, bounds.left);
    const top = Math.max(0, bounds.top);
    const width = Math.min(CANVAS_W, bounds.right) - left;
    const height = Math.min(CANVAS_H, bounds.bottom) - top;
    return { left, top, width, height };
  }

  // Both exports produce the same landscape A4 page at 300 DPI: the crop is
  // re-rendered (vectors stay sharp) at whatever multiplier makes it fill the
  // page inside the margins, then centred on white. Shrinking is unlimited;
  // enlarging stops at 3× natural size (1 canvas unit = 1pt), so a lone car
  // doesn't balloon to fill the sheet.
  const A4_DPI = 300;
  const A4_PX = { w: 3508, h: 2480 }; // landscape A4 at 300 DPI
  const A4_PT = { w: 841.89, h: 595.28 }; // landscape A4 in PDF points
  const A4_MARGIN_PX = 125; // ≈ 1 cm
  const MAX_ENLARGE = 3;

  function renderA4Page(crop) {
    const fit = Math.min(
      (A4_PX.w - 2 * A4_MARGIN_PX) / crop.width,
      (A4_PX.h - 2 * A4_MARGIN_PX) / crop.height,
    );
    const multiplier = Math.min(fit, (MAX_ENLARGE * A4_DPI) / 72);
    const sketch = captureInLightPalette(() =>
      canvas.toCanvasElement(multiplier, crop),
    );

    const page = document.createElement("canvas");
    page.width = A4_PX.w;
    page.height = A4_PX.h;
    const ctx = page.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, page.width, page.height);
    ctx.drawImage(
      sketch,
      Math.round((page.width - sketch.width) / 2),
      Math.round((page.height - sketch.height) / 2),
    );
    return page;
  }

  function getExportCropOrWarn() {
    const crop = getExportCropBounds(30);
    if (!crop)
      window.displayNotification(
        "Δεν υπάρχει σκαρίφημα για εξαγωγή.",
        "warning",
      );
    return crop;
  }

  document.getElementById("btn-export").addEventListener("click", () => {
    const crop = getExportCropOrWarn();
    if (!crop) return;
    const a = document.createElement("a");
    a.href = renderA4Page(crop).toDataURL("image/png");
    a.download = "skarifima.png";
    a.click();
  });

  document
    .getElementById("btn-export-pdf")
    .addEventListener("click", async () => {
      const crop = getExportCropOrWarn();
      if (!crop) return;

      const pngDataUrl = renderA4Page(crop).toDataURL("image/png");
      const pngBytes = Uint8Array.from(atob(pngDataUrl.split(",")[1]), (c) =>
        c.charCodeAt(0),
      );

      const { PDFDocument } = PDFLib;
      const doc = await PDFDocument.create();
      const embedded = await doc.embedPng(pngBytes);
      const page = doc.addPage([A4_PT.w, A4_PT.h]);
      page.drawImage(embedded, { x: 0, y: 0, width: A4_PT.w, height: A4_PT.h });

      const bytes = await doc.save();
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/pdf" }),
      );
      Object.assign(document.createElement("a"), {
        href: url,
        download: "skarifima.pdf",
      }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });

  document.getElementById("btn-clear").addEventListener("click", () => {
    if (!confirm("Καθαρισμός όλου του σκαριφήματος;")) return;
    // Clears the drawing only; the map has its own remove button. Connector
    // markers are dropped rather than kept for undo, which rebuilds them.
    clearConnectorMarkers();
    const objs = canvas.getObjects().filter((o) => !o.isMapImage);
    // A cleared canvas is no longer the working sketch; undo brings it back.
    const prevSketchName = currentSketchName;
    const clear = () => {
      canvas.discardActiveObject();
      canvas.remove(...objs);
      currentSketchName = null;
      refreshConnectorMarkers();
      applyGrid();
      canvas.requestRenderAll();
    };
    clear();
    pushUndo(
      () => {
        currentSketchName = prevSketchName;
        addRestacked(objs);
        refreshConnectorMarkers();
        applyGrid();
        canvas.requestRenderAll();
      },
      clear,
    );
  });

  // ── Save / load sketches (localStorage) ─────────────────────────────
  const SAVED_SKETCHES_KEY = "sketcher-saved-sketches";

  function loadSavedSketches() {
    try {
      return JSON.parse(localStorage.getItem(SAVED_SKETCHES_KEY)) || {};
    } catch {
      return {};
    }
  }
  function persistSavedSketches(sketches) {
    localStorage.setItem(SAVED_SKETCHES_KEY, JSON.stringify(sketches));
  }

  // Connector-indicator markers, and the live `.marker` reference each one
  // leaves on its road piece's roadConnections entry (see
  // refreshConnectorMarkers), are transient UI state, not sketch content —
  // strip both before serializing. Left in, `.marker` points at a fabric
  // object that references the canvas back, and JSON.stringify throws on
  // the circular structure. The map is never saved either, only what
  // was drawn on it.
  const SAVED_PROPS = [
    "isGroundMarking",
    "roadConnections",
    "isMapImage",
    "isMeasurement",
    "curveLen",
    "curveSag",
    "padding",
  ];
  const stripMarkers = (o) => {
    if (o.roadConnections) {
      o.roadConnections = o.roadConnections.map(({ marker, ...rest }) => rest);
    }
    return o;
  };
  function serializeSketch() {
    clearConnectorMarkers();
    const json = canvas.toObject(SAVED_PROPS);
    refreshConnectorMarkers();
    json.objects = json.objects.filter((o) => !o.isMapImage);
    json.ppm = ppm; // the zoom its pixel sizes are at, see placeSerialized
    json.objects.forEach(stripMarkers);
    return json;
  }
  // Same, for just some objects (copy/paste). They must not be inside an
  // ActiveSelection, whose members' coordinates are relative to it.
  function serializeObjects(objs) {
    clearConnectorMarkers();
    const out = objs.map((o) => stripMarkers(o.toObject(SAVED_PROPS)));
    refreshConnectorMarkers();
    return out;
  }

  const saveSketchPanel = document.getElementById("save-sketch-panel");
  const saveSketchNameInput = document.getElementById("save-sketch-name");
  const loadSketchPanel = document.getElementById("load-sketch-panel");
  const sketchListEl = document.getElementById("sketch-list");

  // The "working sketch": the save the canvas currently is. Set by saving
  // under a name, or by loading a save onto an empty canvas (loading onto
  // a non-empty one mixes sketches, so it's left alone). Clear and deleting
  // that save forget it. It prefills the save panel and lets Ctrl+S save
  // straight back to it, so work in progress doesn't pile up new saves.
  let currentSketchName = null;
  const saveSketchExisting = document.getElementById("save-sketch-existing");
  const saveSketchListEl = document.getElementById("save-sketch-list");

  function isCanvasEmpty() {
    return canvas.getObjects().every((o) => o.isConnectorIndicator || o.isMapImage);
  }

  function openSavePanel() {
    loadSketchPanel.hidden = true;
    saveSketchPanel.hidden = false;
    renderSaveList();
    saveSketchNameInput.value = currentSketchName || "";
    saveSketchNameInput.focus();
    saveSketchNameInput.select();
  }

  document.getElementById("btn-save-sketch").addEventListener("click", () => {
    if (saveSketchPanel.hidden) openSavePanel();
    else saveSketchPanel.hidden = true;
  });

  // Saves the canvas as `name`. Overwriting the working sketch needs no
  // confirm (that's the point of it); overwriting any other save does,
  // unless the caller already asked.
  function saveSketchAs(name, { confirmed = false } = {}) {
    if (!name) {
      window.displayNotification("Δώστε ένα όνομα στο σκαρίφημα.", "warning");
      return;
    }
    if (isCanvasEmpty()) {
      window.displayNotification(
        "Δεν υπάρχει σκαρίφημα για αποθήκευση.",
        "warning",
      );
      return;
    }
    const sketches = loadSavedSketches();
    if (
      sketches[name] &&
      name !== currentSketchName &&
      !confirmed &&
      !confirm(`Υπάρχει ήδη σκαρίφημα με το όνομα "${name}". Αντικατάσταση;`)
    )
      return;
    sketches[name] = serializeSketch();
    persistSavedSketches(sketches);
    currentSketchName = name;
    saveSketchPanel.hidden = true;
    window.displayNotification(`Το σκαρίφημα αποθηκεύτηκε: «${name}».`);
  }
  const storeSketch = () => saveSketchAs(saveSketchNameInput.value.trim());
  document
    .getElementById("btn-store-sketch")
    .addEventListener("click", storeSketch);
  saveSketchNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") storeSketch();
  });

  // Existing saves under the name field: clicking a name puts it in the
  // field, "Αντικατάσταση" overwrites that save with the canvas right away.
  function renderSaveList() {
    const names = Object.keys(loadSavedSketches()).sort((a, b) => a.localeCompare(b, "el"));
    saveSketchExisting.hidden = names.length === 0;
    saveSketchListEl.innerHTML = "";
    names.forEach((name) => {
      const item = document.createElement("div");
      item.className = "sketch-list-item";

      const nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "sketch-list-name";
      if (name === currentSketchName) nameBtn.classList.add("is-current");
      nameBtn.textContent = name;
      nameBtn.title = name === currentSketchName ? `${name} (τρέχον σκαρίφημα)` : name;
      nameBtn.addEventListener("click", () => {
        saveSketchNameInput.value = name;
        saveSketchNameInput.focus();
      });
      item.appendChild(nameBtn);

      const overwriteBtn = document.createElement("button");
      overwriteBtn.type = "button";
      overwriteBtn.className = "sketch-list-overwrite";
      overwriteBtn.textContent = "Αντικατάσταση";
      overwriteBtn.title = `Αντικατάσταση του "${name}" με το τρέχον σκαρίφημα`;
      overwriteBtn.addEventListener("click", () => {
        if (
          name !== currentSketchName &&
          !confirm(`Αντικατάσταση του "${name}" με το τρέχον σκαρίφημα;`)
        )
          return;
        saveSketchAs(name, { confirmed: true });
      });
      item.appendChild(overwriteBtn);

      saveSketchListEl.appendChild(item);
    });
  }

  // Ctrl+S saves straight back to the working sketch, like any editor. With
  // none (or if that save was removed meanwhile) it opens the save panel.
  document.addEventListener("keydown", (e) => {
    if (e.code !== "KeyS" || (!e.ctrlKey && !e.metaKey)) return;
    e.preventDefault(); // stop the browser's own save-page dialog
    if (currentSketchName && loadSavedSketches()[currentSketchName]) {
      saveSketchAs(currentSketchName);
    } else {
      openSavePanel();
    }
  });

  const viewportCenter = () => ({
    x: scrollWrap.scrollLeft + scrollWrap.clientWidth / 2,
    y: scrollWrap.scrollTop + scrollWrap.clientHeight / 2,
  });

  // Turns serialized objects (a saved sketch, or the copy/paste clipboard)
  // back into canvas objects centered on `at`, as one undo step, and
  // selects them so they can be dragged into place as one piece right away.
  async function placeSerialized(objectsJson, fromPpm, at) {
    const objects = await fabric.util.enlivenObjects(objectsJson || []);
    if (objects.length === 0) return objects;

    objects.forEach(adoptLoadedClip);
    // Pixel sizes are at the zoom they were stored at; bring them to the
    // current one, or a 7 m piece comes back 3.5 m after zooming in.
    // Sketches saved before the zoom was stored are taken as the default.
    transformObjects(objects, ppm / (fromPpm || 40), 0, 0);

    // Stored coordinates are wherever the pieces sat on the (much bigger)
    // canvas back then — recenter the group on `at` instead.
    const bounds = objects.reduce(
      (acc, o) => {
        const r = o.getBoundingRect();
        return {
          left: Math.min(acc.left, r.left),
          top: Math.min(acc.top, r.top),
          right: Math.max(acc.right, r.left + r.width),
          bottom: Math.max(acc.bottom, r.top + r.height),
        };
      },
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );
    const dx = at.x - (bounds.left + bounds.right) / 2;
    const dy = at.y - (bounds.top + bounds.bottom) / 2;

    canvas.discardActiveObject();
    objects.forEach((obj) => {
      obj.set({ left: obj.left + dx, top: obj.top + dy });
      obj.setCoords();
    });
    addRestacked(objects);
    pushUndo(
      () => removeObjects(objects),
      () => {
        addRestacked(objects);
        refreshConnectorMarkers();
        canvas.requestRenderAll();
      },
    );

    if (objects.length === 1) canvas.setActiveObject(objects[0]);
    else canvas.setActiveObject(new fabric.ActiveSelection(objects, { canvas }));
    refreshConnectorMarkers();
    canvas.requestRenderAll();
    return objects;
  }

  // Adds the saved sketch's pieces alongside whatever's already on the
  // canvas (nothing is cleared) — this is how a recurring local layout
  // (a known junction, a common set-up) gets reused across sketches.
  function loadSketch(name) {
    const sketches = loadSavedSketches();
    const data = sketches[name];
    if (!data) return;
    const wasEmpty = isCanvasEmpty();

    placeSerialized(data.objects, data.ppm, viewportCenter()).then((objects) => {
      if (objects.length === 0) return;
      loadSketchPanel.hidden = true;
      if (wasEmpty) currentSketchName = name;
      window.displayNotification("Το σκαρίφημα προστέθηκε στον καμβά.");
    });
  }

  // ── Copy / paste / duplicate ─────────────────────────────────────
  // Ctrl+C (or the toolbar button) copies the selection; Ctrl+V pastes it
  // centered on the mouse pointer if it's over the canvas, else on the
  // middle of the view, like palette items. Ctrl+D duplicates in place,
  // offset a little. The copy also goes onto the system clipboard as tagged
  // text: that replaces any screenshot there, so Ctrl+V pastes whichever was
  // copied last (a screenshot still becomes the background map), and lets a
  // copy be pasted into another sketcher window.
  const CLIPBOARD_TAG = "vaxyp-sketcher-objects:";
  const DUPLICATE_OFFSET_M = 1.5;
  const PASTE_CASCADE_M = 1; // repeat pastes at one spot step apart, not stack
  let sketchClipboard = null; // { objects, ppm }
  let pointer = null; // last mouse position on the canvas, in canvas px
  let pointerOnCanvas = false;
  let lastPaste = null; // { x, y, n }: where the last paste was aimed

  canvas.on("mouse:move", (opt) => {
    pointer = canvas.getScenePoint(opt.e);
  });
  canvas.upperCanvasEl.addEventListener("pointerenter", () => (pointerOnCanvas = true));
  canvas.upperCanvasEl.addEventListener("pointerleave", () => (pointerOnCanvas = false));

  // Serializes the selection (in stacking order, never the map), keeping it
  // selected. Returns null when there's nothing to copy, or while a text box
  // is being typed in (its own copy/paste must keep working).
  function copySelection() {
    const active = canvas.getActiveObject();
    if (!active || active.isEditing) return null;
    const stack = canvas.getObjects();
    const objs = canvas
      .getActiveObjects()
      .filter((o) => !o.isMapImage && !o.isConnectorIndicator)
      .sort((a, b) => stack.indexOf(a) - stack.indexOf(b));
    if (objs.length === 0) return null;
    canvas.discardActiveObject();
    const box = objs.reduce(
      (acc, o) => {
        const r = o.getBoundingRect();
        return {
          left: Math.min(acc.left, r.left),
          top: Math.min(acc.top, r.top),
          right: Math.max(acc.right, r.left + r.width),
          bottom: Math.max(acc.bottom, r.top + r.height),
        };
      },
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );
    const clip = {
      objects: serializeObjects(objs),
      ppm,
      center: { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 },
    };
    if (objs.length === 1) canvas.setActiveObject(objs[0]);
    else canvas.setActiveObject(new fabric.ActiveSelection(objs, { canvas }));
    canvas.requestRenderAll();
    return clip;
  }

  function storeClipboard(clip) {
    sketchClipboard = { objects: clip.objects, ppm: clip.ppm };
    lastPaste = null;
    pasteBtn.disabled = false;
    const n = clip.objects.length;
    window.displayNotification(n === 1 ? "Αντιγράφηκε 1 στοιχείο." : `Αντιγράφηκαν ${n} στοιχεία.`);
    return `${CLIPBOARD_TAG}${JSON.stringify(sketchClipboard)}`;
  }

  function pasteClipboard() {
    if (!sketchClipboard) return;
    let at = pointerOnCanvas && pointer ? { x: pointer.x, y: pointer.y } : viewportCenter();
    if (lastPaste && Math.hypot(at.x - lastPaste.x, at.y - lastPaste.y) < 1) {
      lastPaste.n++;
    } else {
      lastPaste = { x: at.x, y: at.y, n: 0 };
    }
    const step = lastPaste.n * PASTE_CASCADE_M * ppm;
    at = { x: at.x + step, y: at.y + step };
    placeSerialized(sketchClipboard.objects, sketchClipboard.ppm, at);
  }

  function duplicateSelection() {
    const clip = copySelection();
    if (!clip) return;
    const off = DUPLICATE_OFFSET_M * ppm;
    placeSerialized(clip.objects, clip.ppm, { x: clip.center.x + off, y: clip.center.y + off });
  }

  const isTypingTarget = (t) => t.tagName === "INPUT" || t.tagName === "TEXTAREA";

  document.addEventListener("copy", (e) => {
    if (isTypingTarget(e.target)) return;
    const clip = copySelection();
    if (!clip) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", storeClipboard(clip));
  });
  document.getElementById("btn-copy").addEventListener("click", () => {
    const clip = copySelection();
    if (!clip) return;
    const text = storeClipboard(clip);
    navigator.clipboard?.writeText(text).catch(() => {}); // best effort
  });
  pasteBtn.addEventListener("click", pasteClipboard);
  document.getElementById("btn-duplicate").addEventListener("click", duplicateSelection);
  document.addEventListener("keydown", (e) => {
    if (e.code !== "KeyD" || (!e.ctrlKey && !e.metaKey) || e.shiftKey) return;
    if (isTypingTarget(e.target)) return;
    e.preventDefault(); // stop the browser's own bookmark shortcut
    duplicateSelection();
  });

  function deleteSketch(name) {
    if (!confirm(`Διαγραφή του σκαριφήματος "${name}";`)) return;
    const sketches = loadSavedSketches();
    delete sketches[name];
    persistSavedSketches(sketches);
    if (name === currentSketchName) currentSketchName = null;
    renderSketchList();
    window.displayNotification("Το σκαρίφημα διαγράφηκε.");
  }

  // Native <select> can't hold a delete button per row, so the saved-sketch
  // list is a plain button per entry (load) paired with its own delete
  // button, rather than a <select>+one shared delete button.
  function renderSketchList() {
    const sketches = loadSavedSketches();
    const names = Object.keys(sketches).sort((a, b) => a.localeCompare(b, "el"));
    sketchListEl.innerHTML = "";
    if (names.length === 0) {
      const empty = document.createElement("div");
      empty.className = "sketch-list-empty";
      empty.textContent = "Δεν υπάρχουν αποθηκευμένα σκαριφήματα.";
      sketchListEl.appendChild(empty);
      return;
    }
    names.forEach((name) => {
      const item = document.createElement("div");
      item.className = "sketch-list-item";

      const nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "sketch-list-name";
      nameBtn.textContent = name;
      nameBtn.title = name;
      nameBtn.addEventListener("click", () => loadSketch(name));
      item.appendChild(nameBtn);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "sketch-list-delete";
      delBtn.title = `Διαγραφή του σκαριφήματος "${name}"`;
      delBtn.setAttribute("aria-label", delBtn.title);
      delBtn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>';
      delBtn.addEventListener("click", () => deleteSketch(name));
      item.appendChild(delBtn);

      sketchListEl.appendChild(item);
    });
  }

  document.getElementById("btn-load-sketch").addEventListener("click", () => {
    saveSketchPanel.hidden = true;
    loadSketchPanel.hidden = !loadSketchPanel.hidden;
    if (!loadSketchPanel.hidden) renderSketchList();
  });

  // ── «Αρχείο» menu ────────────────────────────────────────────────
  // Save, load, PNG/PDF export and clear, used once or twice per sketch,
  // behind one toolbar button. Picking an item closes the menu and runs
  // the item's own handler (save and load open their panels under it).
  // A click anywhere else, or Escape, closes the menu and those panels.
  const fileMenu = document.getElementById("file-menu");
  const fileMenuBtn = document.getElementById("btn-file-menu");
  const fileMenuList = document.getElementById("file-menu-list");

  function setFileMenuOpen(open) {
    fileMenuList.hidden = !open;
    fileMenuBtn.setAttribute("aria-expanded", String(open));
  }
  fileMenuBtn.addEventListener("click", () => {
    const open = fileMenuList.hidden;
    saveSketchPanel.hidden = true;
    loadSketchPanel.hidden = true;
    setFileMenuOpen(open);
  });
  // capture: closes before the item's own handler opens a panel or a confirm
  fileMenuList.addEventListener("click", (e) => {
    if (e.target.closest("button")) setFileMenuOpen(false);
  }, true);
  document.addEventListener("mousedown", (e) => {
    if (fileMenu.contains(e.target)) return;
    setFileMenuOpen(false);
    saveSketchPanel.hidden = true;
    loadSketchPanel.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || fileMenu.querySelector(":scope > :not([hidden]):not(button)") === null) return;
    setFileMenuOpen(false);
    saveSketchPanel.hidden = true;
    loadSketchPanel.hidden = true;
    fileMenuBtn.focus();
  });

  // ── Tour sample ──────────────────────────────────────────────────
  // The selection bar only exists while something is selected, so the tour
  // borrows a car to show it when nothing is. The car stays out of the undo
  // history, and shortcuts are held back while it's there: a Delete or Ctrl+S
  // would otherwise record or save it.
  let tourSample = null;
  const holdShortcuts = (e) => {
    if (["Tab", "Enter", " ", "Escape"].includes(e.key)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  };
  window.showTourSample = () => {
    if (tourSample || !selectionBar.hidden) return;
    tourSample = SHAPE_FACTORIES.car(ppm);
    tourSample.set({
      left: scrollWrap.scrollLeft + scrollWrap.clientWidth / 2,
      top: scrollWrap.scrollTop + scrollWrap.clientHeight / 2,
    });
    canvas.add(tourSample);
    canvas.setActiveObject(tourSample);
    canvas.requestRenderAll();
    window.addEventListener("keydown", holdShortcuts, true);
  };
  window.hideTourSample = () => {
    if (!tourSample) return;
    removeObjects([tourSample]);
    tourSample = null;
    window.removeEventListener("keydown", holdShortcuts, true);
  };
})();
