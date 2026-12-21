/**
 * Wiser HK — World-Class Spatial Civic Intelligence Engine
 * Full-Bleed MapLibre GL + Cinematic 3D Intro + Animated SVG Radar Markers & Clusters
 * + Obsidian Glass / Swiss Daylight Dual Theme + LandsD/Google/CSDI/HKO + Self-Learning Geocoding
 */
(function () {
  const CFG = window.WISER_CONFIG;
  const ICO = window.WISER_ICONS;

  let map;
  let activeBasemap = "landsd_topo";
  let allNewsFeatures = [];
  let currentMappedFeatures = [];
  let newsMeta = {};
  let layersMeta = {};
  let selectedCategory = "all";
  let selectedLocMode = "all";
  let selectedTier = "all";
  let selectedHours = 24;
  let searchQuery = "";
  let emergencyMode = false;
  let emergencyTimer = null;
  let edgePollTimer = null;
  let breakingFeature = null;
  let dismissedBreakingId = null;
  let viewportDebounce = null;
  let pickingEvent = null;
  let editingEvent = null;
  let activePopup = null;
  let selectedDockId = null;
  let mobileDockCollapsed = false;
  const activeGovLayers = new Set();
  const customLayers = [];
  const activeHtmlMarkers = new Map(); // id -> MapLibre Marker

  const REGIONS = {
    hk: { center: [114.1694, 22.312], zoom: 11.4 },
    hki: { center: [114.180, 22.273], zoom: 13.2 },
    kln: { center: [114.185, 22.323], zoom: 13.3 },
    nt: { center: [114.115, 22.425], zoom: 11.6 }
  };

  const $ = (id) => document.getElementById(id);

  function hydrateIcons() {
    document.querySelectorAll(".ico-slot[data-ico]").forEach((el) => {
      const fn = ICO.UI[el.dataset.ico];
      if (fn) el.innerHTML = fn();
    });
  }

  function getCorrectionsStore() {
    const base = window.WISER_CORRECTIONS || { places: {}, eventOverrides: {}, merges: {}, hiddenIds: [] };
    let local = { places: {}, eventOverrides: {}, merges: {}, hiddenIds: [] };
    try {
      local = JSON.parse(localStorage.getItem("wiser_corrections_v1") || "null") || local;
    } catch {}
    return {
      places: { ...(base.places || {}), ...(local.places || {}) },
      eventOverrides: { ...(base.eventOverrides || {}), ...(local.eventOverrides || {}) },
      merges: { ...(base.merges || {}), ...(local.merges || {}) },
      hiddenIds: Array.from(new Set([...(base.hiddenIds || []), ...(local.hiddenIds || [])]))
    };
  }

  function saveLocalCorrection(updater) {
    let local = { places: {}, eventOverrides: {}, merges: {}, hiddenIds: [] };
    try {
      local = JSON.parse(localStorage.getItem("wiser_corrections_v1") || "null") || local;
    } catch {}
    updater(local);
    localStorage.setItem("wiser_corrections_v1", JSON.stringify(local));
  }

  function hasValidCoords(f) {
    return (
      f &&
      f.geometry &&
      Array.isArray(f.geometry.coordinates) &&
      f.geometry.coordinates.length >= 2 &&
      typeof f.geometry.coordinates[0] === "number" &&
      typeof f.geometry.coordinates[1] === "number"
    );
  }

  function showToast(msg, duration = 3400) {
    const el = $("mapToast");
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(el._t);
    el._t = setTimeout(() => {
      el.style.display = "none";
    }, duration);
  }

  function formatHKTime(isoStr) {
    if (!isoStr) return "未有紀錄";
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      return d.toLocaleString("zh-HK", {
        timeZone: "Asia/Hong_Kong",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      });
    } catch {
      return isoStr;
    }
  }

  /* ==================== THEME SWITCHING (OBSIDIAN <-> SWISS DAYLIGHT) ==================== */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("wiser_theme", theme);
    const slot = $("themeIcoSlot");
    if (slot) slot.innerHTML = theme === "dark" ? ICO.UI.sun() : ICO.UI.moon();
  }

  /* ==================== MAP INITIALIZATION + CINEMATIC 3D INTRO ==================== */
  function buildInitialMapStyle(bmKey) {
    const bm = CFG.basemaps[bmKey];
    return {
      version: 8,
      glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
      sources: {
        basemap_tiles: {
          type: "raster",
          tiles: bm.tiles,
          tileSize: 256,
          attribution: bm.attribution
        },
        label_tiles: {
          type: "raster",
          tiles: bm.labelTiles,
          tileSize: 256
        }
      },
      layers: [
        { id: "basemap-layer", type: "raster", source: "basemap_tiles" },
        { id: "label-layer", type: "raster", source: "label_tiles" }
      ]
    };
  }

  function initMap() {
    map = new maplibregl.Map({
      container: "map",
      style: buildInitialMapStyle(activeBasemap),
      center: REGIONS.hk.center,
      zoom: REGIONS.hk.zoom,
      pitch: 0,
      bearing: 0,
      maxPitch: 0,
      dragRotate: false,
      touchPitch: false,
      pitchWithRotate: false,
      minZoom: CFG.minZoom,
      maxZoom: CFG.maxZoom,
      attributionControl: false
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }), "bottom-right");

    map.on("load", async () => {
      setupNewsLayers();
      setupHKOOverlay();
      await loadLayersMeta();
      renderLayerControls();
      await refreshAllLiveData(false);

      for (const l of CFG.govLayers) {
        if (l.defaultOn) activeGovLayers.add(l.id);
      }
      syncGovLayersVisibility();
    });

    map.on("mousemove", (e) => {
      const { lat, lng } = e.lngLat;
      const hk = window.HK80.wgs84ToHk80(lat, lng);
      $("coordBar").textContent =
        `WGS84 ${lat.toFixed(5)}, ${lng.toFixed(5)}  ·  HK80 N ${hk.northing} E ${hk.easting}  ·  Z ${map.getZoom().toFixed(1)}`;
    });

    map.on("click", async (e) => {
      if (pickingEvent) {
        const { lat, lng } = e.lngLat;
        const targetEv = pickingEvent;
        const locLabel = ($("fixLocName").value || targetEv.properties.location_name || "").trim();
        exitPickMode();
        await applyLocationCorrection(targetEv, lat, lng, locLabel);
        return;
      }

      const hitLayers = ["news-points-core", ...Array.from(activeGovLayers).map((id) => `gov-${id}`)].filter(
        (lid) => map.getLayer(lid)
      );
      const features = map.queryRenderedFeatures(e.point, { layers: hitLayers });
      if (features.length > 0) return;

      const { lat, lng } = e.lngLat;
      const hk = window.HK80.wgs84ToHk80(lat, lng);
      const popup = new maplibregl.Popup({ maxWidth: "310px" })
        .setLngLat([lng, lat])
        .setHTML(`
          <div class="popup-title">${ICO.UI.pin(15)}<span>地點工程資訊</span></div>
          <div class="popup-eng-box">
            WGS84: ${lat.toFixed(5)}, ${lng.toFixed(5)}<br/>
            HK80 : N ${hk.northing}, E ${hk.easting}<br/>
            最近燈柱：查詢中...
          </div>
        `)
        .addTo(map);

      const lp = await window.CSDIClient.findNearestLamppost(lat, lng);
      const lpText = lp
        ? `<strong>${lp.lampNo}</strong>（約 ${lp.distanceM}m · ${lp.street || lp.district}）`
        : "250m 內未搵到路政署燈柱";
      popup.setHTML(`
        <div class="popup-title">${ICO.UI.pin(15)}<span>地點工程資訊</span></div>
        <div class="popup-eng-box">
          WGS84: ${lat.toFixed(5)}, ${lng.toFixed(5)}<br/>
          HK80 : N ${hk.northing}, E ${hk.easting}<br/>
          最近燈柱：${lpText}
        </div>
        <div class="popup-actions">
          <a class="popup-btn" target="_blank" href="https://www.google.com/maps?q=${lat},${lng}">${ICO.UI.external(11)} Google Maps</a>
          <button class="popup-btn" onclick="window._wiserEnableLayer('hyd_lamppost')">${ICO.UI.lamp(12)} 顯示附近燈柱</button>
        </div>
      `);
    });

    map.on("moveend", () => {
      clearTimeout(viewportDebounce);
      viewportDebounce = setTimeout(() => {
        refreshActiveViewportWFS();
      }, 450);
    });
  }

  /* ==================== BASEMAP SWITCHING ==================== */
  function switchBasemap(bmKey) {
    if (!CFG.basemaps[bmKey] || bmKey === activeBasemap) return;
    activeBasemap = bmKey;
    const bm = CFG.basemaps[bmKey];

    const src = map.getSource("basemap_tiles");
    if (src && src.setTiles) src.setTiles(bm.tiles);
    if (map.getLayer("label-layer")) {
      map.setLayoutProperty("label-layer", "visibility", bm.showLandsdLabel === false ? "none" : "visible");
    }
    $("landsdCredit").textContent = `${bm.attribution} · CSDI / HKO`;
    document.querySelectorAll(".basemap-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.basemap === bmKey);
    });
  }

  /* ==================== ANIMATED SVG RADAR MARKERS + GLOWING MAP POINTS ==================== */
  function setupNewsLayers() {
    map.addSource("news-source", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });

    // Native WebGL glowing halo + core underneath DOM radar markers (instant, zero-lag at all zoom levels)
    map.addLayer({
      id: "news-points-halo",
      type: "circle",
      source: "news-source",
      paint: {
        "circle-radius": 18,
        "circle-color": ["get", "color"],
        "circle-opacity": 0.28,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": ["get", "color"]
      }
    });

    map.addLayer({
      id: "news-points-core",
      type: "circle",
      source: "news-source",
      paint: {
        "circle-radius": 7,
        "circle-color": ["get", "color"],
        "circle-opacity": 0.95,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff"
      }
    });

    map.on("mouseenter", "news-points-core", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "news-points-core", () => (map.getCanvas().style.cursor = ""));
    map.on("click", "news-points-core", (e) => {
      const f = e.features && e.features[0];
      if (!f) return;
      const full = currentMappedFeatures.find((x) => x.properties.id === f.properties.id) || f;
      openNewsPopup(full);
    });
  }

  function haversineApproxM(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function renderAllRadarMarkers(mappedFeatures) {
    clearAllRadarMarkers();
    if (!map) return;

    // Track marker positions to prevent distinct events at identical coords (<20m) from overlapping 100%
    const placedCoords = [];

    for (const fullFeat of mappedFeatures) {
      if (!hasValidCoords(fullFeat)) continue;
      const p = fullFeat.properties;
      const id = p.id || `${fullFeat.geometry.coordinates.join(",")}_${p.title}`;
      const count = (Array.isArray(p.reports) && p.reports.length) || p.report_count || 1;
      const isSocial = p.source_tier === "social";

      let [lon, lat] = fullFeat.geometry.coordinates;
      let clusterIdx = 0;
      for (const pc of placedCoords) {
        if (haversineApproxM(lat, lon, pc[1], pc[0]) < 20) clusterIdx++;
      }
      placedCoords.push([lon, lat]);

      let dispLon = lon;
      let dispLat = lat;
      if (clusterIdx > 0) {
        const angle = ((clusterIdx - 1) * 2 * Math.PI) / Math.max(6, clusterIdx + 2);
        const radius = 0.00020; // ~20m deterministic ring offset
        dispLon = lon + radius * Math.cos(angle);
        dispLat = lat + radius * Math.sin(angle);
      }

      const prio = inferPriority(p);
      const anchorEl = document.createElement("div");
      anchorEl.className = "radar-marker-anchor";

      const el = document.createElement("div");
      el.className = `radar-marker ${isSocial ? "social-pin" : ""} ${prio === "P1" ? "prio-p1" : ""}`.trim();
      el.style.setProperty("--m-color", p.color || "#38bdf8");
      el.title = `${p.location_name || "香港"} · ${p.title}`;
      el.innerHTML = `
        <span class="radar-ring"></span>
        <span class="radar-core">${ICO.catIcon(p.category, 14)}</span>
        ${count > 1 ? `<span class="radar-multi-count">${count}</span>` : ""}
        ${p.location_name ? `<span class="radar-label">${p.location_name.slice(0, 8)}</span>` : ""}
      `;
      el.onclick = (ev) => {
        ev.stopPropagation();
        openNewsPopup(fullFeat);
      };
      anchorEl.appendChild(el);

      const marker = new maplibregl.Marker({ element: anchorEl, anchor: "center" })
        .setLngLat([dispLon, dispLat])
        .addTo(map);
      activeHtmlMarkers.set(id, marker);
    }
  }

  function inferPriority(p) {
    if (p.priority) return p.priority;
    if (["water", "flooding", "slope", "industrial", "fire"].includes(p.category)) return "P1";
    if (["power", "tree", "traffic"].includes(p.category)) return "P2";
    return "P3";
  }

  function prioRank(p) {
    const pr = inferPriority(p || {});
    if (pr === "P1") return 1;
    if (pr === "P2") return 2;
    return 3;
  }

  function sortFeaturesByPriority(list) {
    return [...list].sort((a, b) => {
      const pa = a.properties || {};
      const pb = b.properties || {};
      const rd = prioRank(pa) - prioRank(pb);
      if (rd !== 0) return rd;
      const ta = Date.parse(pa.published_at || "") || 0;
      const tb = Date.parse(pb.published_at || "") || 0;
      if (tb !== ta) return tb - ta;
      return (pb.report_count || 1) - (pa.report_count || 1);
    });
  }

  function formatRelativeAge(isoStr) {
    const ts = Date.parse(isoStr || "");
    if (isNaN(ts)) return "";
    const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (diffMin < 2) return "剛剛";
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    return `${Math.floor(diffHr / 24)}d`;
  }

  function cleanMiniTitle(title, locName) {
    let s = (title || "").trim();
    s = s.replace(/\s*[-｜|︱—]\s*(?:香港01|HK01|on\.cc東網|東網|TVB|無綫新聞|Now\s*新聞|明報|星島頭條|星島|香港電台\S*|RTHK|Yahoo\S*|東周刊|有線新聞|dotdotnews|metrohk\S*|www\.\S+).*$/i, "");
    s = s.replace(/^(?:有片|車cam直擊|突發|快訊|珍惜生命)\s*[｜|︱：:]\s*/i, "");
    if (locName && s.startsWith(locName) && s.length > locName.length + 4) {
      s = s.slice(locName.length).replace(/^[｜|︱：:\s\-]+/, "");
    }
    return s.trim() || (title || "").trim();
  }

  function renderMobileTop3(features) {
    const row = $("mobileTop3Row");
    if (!row) return;
    if (!features || features.length === 0) {
      row.innerHTML = `<div class="mob-dock-empty">目前篩選暫無突發新聞，請於「全部」放寬時段或分類</div>`;
      return;
    }

    const dockTier = (f) => {
      const pr = inferPriority(f.properties || {});
      if (pr === "P1") return f._mapped ? 0 : 1;
      if (pr === "P2") return f._mapped ? 2 : 4;
      return f._mapped ? 3 : 5;
    };

    const top3 = [...features]
      .sort((a, b) => {
        const td = dockTier(a) - dockTier(b);
        if (td !== 0) return td;
        const ta = Date.parse(a.properties?.published_at || "") || 0;
        const tb = Date.parse(b.properties?.published_at || "") || 0;
        return tb - ta;
      })
      .slice(0, 3);

    row.innerHTML = "";
    for (const f of top3) {
      const p = f.properties || {};
      const prio = inferPriority(p);
      const shortCat = (p.category_label || "突發").split(" / ")[0].slice(0, 4);
      const badgeLabel = prio === "P1" ? `P1 ${shortCat}` : prio === "P2" ? `P2 ${shortCat}` : shortCat;
      const locLabel = f._mapped ? (p.location_name || "香港") : "未定位 · 詳情";
      const ageLabel = formatRelativeAge(p.published_at);

      const card = document.createElement("button");
      card.type = "button";
      card.className = `mob-mini-card prio-${prio} ${selectedDockId === p.id ? "selected" : ""}`.trim();
      card.dataset.eventId = p.id;
      card.innerHTML = `
        <div class="mc-top">
          <span class="mc-prio">${badgeLabel}</span>
          <span class="mc-age">${ageLabel}</span>
        </div>
        <div class="mc-loc">${locLabel}</div>
        <div class="mc-title">${cleanMiniTitle(p.title, p.location_name)}</div>
      `;
      card.onclick = () => {
        selectedDockId = p.id;
        row.querySelectorAll(".mob-mini-card").forEach((c) => c.classList.toggle("selected", c === card));
        if (f._mapped && map) {
          setMobileView("map");
          const [lon, lat] = f.geometry.coordinates;
          map.flyTo({
            center: [lon, lat],
            zoom: 16.2,
            pitch: 0,
            speed: 1.45,
            padding: { top: 96, bottom: 165, left: 16, right: 16 }
          });
          openNewsPopup(f);
        } else {
          if (selectedLocMode === "mapped") {
            selectedLocMode = "all";
            document.querySelectorAll(".loc-mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.locmode === "all"));
            applyNewsFilters();
          }
          setMobileView("news");
          requestAnimationFrame(() => {
            const targetCard = document.querySelector(`.news-card[data-event-id="${CSS.escape ? CSS.escape(p.id) : p.id}"]`);
            if (targetCard) targetCard.scrollIntoView({ behavior: "smooth", block: "center" });
          });
        }
      };
      row.appendChild(card);
    }
  }

  function updateBreakingTicker() {
    const ticker = $("breakingTicker");
    if (!ticker) return;
    const cutoff = Date.now() - 12 * 3600 * 1000;
    const p1 = allNewsFeatures.find((f) => {
      const p = f.properties || {};
      if (p.id === dismissedBreakingId) return false;
      const pr = inferPriority(p);
      const ts = new Date(p.published_at || 0).getTime();
      return pr === "P1" && hasValidCoords(f) && !isNaN(ts) && ts >= cutoff;
    });

    if (!p1) {
      ticker.style.display = "none";
      breakingFeature = null;
      return;
    }

    breakingFeature = p1;
    const p = p1.properties;
    $("breakingText").textContent = `${p.location_name ? "[" + p.location_name + "] " : ""}${p.title}`;
    ticker.style.display = "flex";
  }
  function clearAllRadarMarkers() {
    for (const m of activeHtmlMarkers.values()) m.remove();
    activeHtmlMarkers.clear();
  }

  /* ==================== CATEGORY CHIPS & FILTERS ==================== */
  function renderCategoryChips(counts = {}) {
    const wrap = $("catChips");
    wrap.innerHTML = "";
    const totalCount = counts._total || 0;
    const allChip = document.createElement("button");
    allChip.className = `cat-chip ${selectedCategory === "all" ? "active" : ""}`;
    allChip.innerHTML = `<span>全部</span><span class="mono">(${totalCount})</span>`;
    allChip.onclick = () => {
      selectedCategory = "all";
      applyNewsFilters();
    };
    wrap.appendChild(allChip);

    for (const [key, cat] of Object.entries(CFG.categories)) {
      const n = counts[key] || 0;
      const chip = document.createElement("button");
      chip.className = `cat-chip ${selectedCategory === key ? "active" : ""}`;
      chip.innerHTML = `${ICO.catIcon(key, 12)}<span>${cat.label.split(" / ")[0]}</span><span class="mono">(${n})</span>`;
      if (n === 0 && selectedCategory !== key) chip.style.opacity = "0.48";
      chip.onclick = () => {
        selectedCategory = key;
        applyNewsFilters();
      };
      wrap.appendChild(chip);
    }
  }

  function applyNewsFilters() {
    const now = Date.now();
    const q = searchQuery.trim().toLowerCase();
    const corr = getCorrectionsStore();
    const hiddenSet = new Set(corr.hiddenIds || []);

    const preCategory = allNewsFeatures.filter((f) => {
      const p = f.properties || {};
      if (hiddenSet.has(p.id)) return false;
      const tier = p.source_tier || "media";
      if (selectedTier === "media" && tier !== "media") return false;
      if (selectedTier === "social" && tier !== "social" && tier !== "manual" && !p.has_social) return false;
      if (selectedHours > 0 && p.published_at) {
        const ts = new Date(p.published_at).getTime();
        if (!isNaN(ts) && now - ts > selectedHours * 3600 * 1000) return false;
      }
      if (q) {
        const hay = `${p.title || ""} ${p.summary || ""} ${p.location_name || ""} ${p.nearest_lamppost || ""} ${p.department || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const catCounts = { _total: preCategory.length };
    for (const f of preCategory) {
      const c = (f.properties && f.properties.category) || "other";
      catCounts[c] = (catCounts[c] || 0) + 1;
    }
    renderCategoryChips(catCounts);

    const baseFiltered =
      selectedCategory === "all"
        ? preCategory
        : preCategory.filter((f) => ((f.properties && f.properties.category) || "other") === selectedCategory);

    const enrichedAll = sortFeaturesByPriority(
      baseFiltered.map((f) => {
        const cat = CFG.categories[f.properties.category] || CFG.categories.other;
        const mapped = hasValidCoords(f);
        return {
          ...f,
          _mapped: mapped,
          properties: {
            ...f.properties,
            color: cat.color,
            category_label: cat.label
          }
        };
      })
    );

    const mappedItems = enrichedAll.filter((f) => f._mapped);
    const unmappedItems = enrichedAll.filter((f) => !f._mapped);
    currentMappedFeatures = mappedItems;

    $("cntAll").textContent = enrichedAll.length;
    $("cntMapped").textContent = mappedItems.length;
    $("cntUnmapped").textContent = unmappedItems.length;
    $("newsCount").textContent = enrichedAll.length;
    $("fabNewsCount").textContent = enrichedAll.length;
    $("mobNewsCount").textContent = enrichedAll.length;
    $("kpiTotal").textContent = preCategory.length;

    if (map && map.getSource("news-source")) {
      map.getSource("news-source").setData({
        type: "FeatureCollection",
        features: mappedItems
      });
    }
    renderAllRadarMarkers(mappedItems);

    let listToRender = enrichedAll;
    if (selectedLocMode === "mapped") listToRender = mappedItems;
    else if (selectedLocMode === "unmapped") listToRender = unmappedItems;

    renderNewsList(listToRender);
    renderMobileTop3(enrichedAll);
  }

  function renderNewsList(features) {
    const list = $("newsList");
    if (features.length === 0) {
      list.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:28px 10px;font-size:12px;">此篩選條件下暫無新聞，可向左或向右撥動時間軸（如 7日）。</div>`;
      return;
    }

    list.innerHTML = "";
    for (const f of features) {
      const p = f.properties;
      const isMapped = f._mapped;
      const reports =
        Array.isArray(p.reports) && p.reports.length > 0
          ? p.reports
          : [{ source: p.source || "新聞", title: p.title, url: p.url }];
      const reportCount = reports.length;

      const prio = inferPriority(p);
      const card = document.createElement("div");
      card.className = `news-card ${isMapped ? "" : "unmapped"} ${prio === "P1" ? "is-p1" : ""}`.trim();
      card.style.borderLeftColor = isMapped ? p.color : "var(--text-muted)";
      card.dataset.eventId = p.id;

      const locSuffix = p.loc_precision === "district" ? " (分區概略)" : "";
      const locBadge = isMapped
        ? `<span class="loc-tag">${ICO.UI.pin(11)}<span>${p.location_name || "香港"}${locSuffix}</span></span>`
        : `<span class="loc-tag unmapped-tag">未定位（無明確地點）</span>`;

      const multiBadge =
        reportCount > 1 ? `<span class="multi-src-badge mono">${reportCount} 間報道</span>` : "";

      const prioBadge =
        prio === "P1"
          ? `<span class="prio-badge prio-P1">P1</span>`
          : prio === "P2"
          ? `<span class="prio-badge prio-P2">P2</span>`
          : "";

      const tier = p.source_tier || "media";
      const tierBadge =
        tier === "social"
          ? `<span class="social-tier-badge">${ICO.UI.chat(10)}<span>網民報料</span></span>`
          : tier === "manual"
          ? `<span class="manual-tier-badge">手動報料</span>`
          : p.has_social
          ? `<span class="social-tier-badge">${ICO.UI.check(10)}<span>傳媒+網民</span></span>`
          : "";

      const sourceLinksHtml = reports
        .map((r) =>
          r.url
            ? `<a class="src-link-chip" target="_blank" rel="noopener" href="${r.url}" onclick="event.stopPropagation()"><span>${r.source}</span>${ICO.UI.external(10)}</a>`
            : `<span class="src-link-chip">${r.source}</span>`
        )
        .join("");

      card.innerHTML = `
        <div class="news-card-header">
          <div class="badge-row">
            ${prioBadge}
            <span class="news-badge" style="background:${p.color}">${ICO.catIcon(p.category, 11)}<span>${p.category_label.split(" / ")[0]}</span></span>
            ${multiBadge}
            ${tierBadge}
          </div>
          <span class="news-time mono">${formatHKTime(p.published_at)}</span>
        </div>
        <div class="news-title">${p.title}</div>
        ${p.summary && p.summary !== p.title ? `<div class="news-summary">${p.summary}</div>` : ""}
        <div class="news-footer">
          <div class="news-footer-tags">
            ${locBadge}
            ${isMapped && p.nearest_lamppost ? `<span class="loc-tag mono">${ICO.UI.lamp(11)}<span>${p.nearest_lamppost}</span></span>` : ""}
          </div>
          <div style="display:flex;gap:4px;">
            <button class="card-action-btn" data-act="fix" title="修正位置或合併事件">${ICO.UI.edit(11)}<span>${isMapped ? "改位置" : "上圖"}</span></button>
            <button class="card-action-btn" data-act="hide" title="隱藏無關新聞">${ICO.UI.eyeOff(11)}</button>
          </div>
        </div>
        <div class="src-links-row">${sourceLinksHtml}</div>
      `;

      card.querySelector('[data-act="fix"]').onclick = (ev) => {
        ev.stopPropagation();
        openFixLocModal(f);
      };
      card.querySelector('[data-act="hide"]').onclick = (ev) => {
        ev.stopPropagation();
        saveLocalCorrection((loc) => {
          loc.hiddenIds = Array.from(new Set([...(loc.hiddenIds || []), p.id]));
        });
        applyNewsFilters();
        showToast("已隱藏該新聞");
      };

      card.onclick = () => {
        if (isMapped) {
          const [lon, lat] = f.geometry.coordinates;
          const isMob = window.innerWidth <= 980;
          if (isMob) setMobileView("map");
          map.flyTo({
            center: [lon, lat],
            zoom: isMob ? 16.2 : 16.5,
            pitch: 0,
            speed: 1.4,
            padding: isMob ? { top: 96, bottom: 165, left: 16, right: 16 } : { top: 40, bottom: 40, left: 40, right: 40 }
          });
          openNewsPopup(f);
        } else {
          showToast("此新聞未有明確地點，可按「改位置 / 上圖」或點擊下方連結閱讀原文");
        }
      };
      list.appendChild(card);
    }
  }

  async function openNewsPopup(feature) {
    const p = feature.properties;
    const [lon, lat] = feature.geometry.coordinates;
    const hk =
      p.hk80_northing && p.hk80_easting
        ? { northing: p.hk80_northing, easting: p.hk80_easting }
        : window.HK80.wgs84ToHk80(lat, lon);
    const cat = CFG.categories[p.category] || CFG.categories.other;

    let reports = p.reports;
    if (typeof reports === "string") {
      try { reports = JSON.parse(reports); } catch { reports = []; }
    }
    if (!Array.isArray(reports) || reports.length === 0) {
      reports = [{ source: p.source || "新聞", title: p.title, url: p.url }];
    }

    const mediaLinksHtml = reports
      .map((r) =>
        r.url
          ? `<a class="popup-btn" target="_blank" rel="noopener" href="${r.url}"><span>${r.source}</span>${ICO.UI.external(10)}</a>`
          : ""
      )
      .join("");

    const locSuffix = p.loc_precision === "district" ? " (分區概略)" : "";
    const renderHTML = (lpText) => `
      <div class="popup-title"><span style="color:${cat.color}">${ICO.catIcon(p.category, 15)}</span><span>${p.title}</span></div>
      <div class="popup-meta mono">${formatHKTime(p.published_at)} · 共 ${reports.length} 間報道 · ${p.department || "相關部門"}</div>
      <div class="popup-summary">${p.summary || ""}</div>
      <div class="popup-eng-box">
        地點：${p.location_name || "香港"}${locSuffix}<br/>
        WGS84: ${lat.toFixed(5)}, ${lon.toFixed(5)}<br/>
        HK80 : N ${hk.northing}, E ${hk.easting}<br/>
        最近燈柱：${lpText}
      </div>
      <div class="popup-actions">
        <button class="popup-btn" onclick="window._wiserEnableCategoryLayers('${p.category}', ${lon}, ${lat})">
          ${ICO.UI.bolt(11)}<span>相關部門圖層</span>
        </button>
        <button class="popup-btn" onclick="window._wiserFixEventById('${p.id}')">
          ${ICO.UI.edit(11)}<span>改位置 / 合併</span>
        </button>
        ${mediaLinksHtml}
      </div>
    `;

    if (activePopup) {
      activePopup.remove();
      activePopup = null;
    }
    const initialLp = p.nearest_lamppost ? `<strong>${p.nearest_lamppost}</strong>` : "查詢路政署 API 中...";
    const popup = new maplibregl.Popup({ maxWidth: window.innerWidth <= 980 ? "300px" : "350px" })
      .setLngLat([lon, lat])
      .setHTML(renderHTML(initialLp))
      .addTo(map);
    activePopup = popup;
    popup.on("close", () => {
      if (activePopup === popup) activePopup = null;
    });

    if (!p.nearest_lamppost) {
      const lp = await window.CSDIClient.findNearestLamppost(lat, lon);
      if (activePopup !== popup) return;
      const lpText = lp ? `<strong>${lp.lampNo}</strong>（約 ${lp.distanceM}m）` : "250m 內未搵到燈柱";
      popup.setHTML(renderHTML(lpText));
    }
  }

  /* ==================== LOCATION CORRECTION & MERGE ENGINE ==================== */
  window._wiserFixEventById = function (id) {
    const f = allNewsFeatures.find((x) => x.properties && x.properties.id === id);
    if (f) openFixLocModal(f);
  };

  function openFixLocModal(feature) {
    editingEvent = feature;
    const p = feature.properties || {};
    $("fixLocEventTitle").textContent = p.title || "";
    $("fixLocName").value = p.location_name || "";
    $("fixAlsQuery").value = p.location_name || "";
    $("fixAlsResults").innerHTML = "";
    $("fixMergeSearch").value = "";
    renderMergeCandidates("");
    $("fixLocModal").style.display = "flex";
  }

  function renderMergeCandidates(query) {
    const box = $("fixMergeResults");
    if (!box || !editingEvent) return;
    const srcId = editingEvent.properties.id;
    const srcCat = editingEvent.properties.category;
    const q = (query || "").trim().toLowerCase();
    const corr = getCorrectionsStore();
    const hiddenSet = new Set(corr.hiddenIds || []);

    const candidates = allNewsFeatures
      .filter((f) => {
        const p = f.properties || {};
        if (p.id === srcId || hiddenSet.has(p.id) || !hasValidCoords(f)) return false;
        if (q) {
          const hay = `${p.title || ""} ${p.location_name || ""} ${p.source || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aSame = a.properties.category === srcCat ? 1 : 0;
        const bSame = b.properties.category === srcCat ? 1 : 0;
        if (aSame !== bSame) return bSame - aSame;
        return new Date(b.properties.published_at || 0) - new Date(a.properties.published_at || 0);
      })
      .slice(0, 12);

    if (candidates.length === 0) {
      box.innerHTML = `<div style="font-size:11px;color:var(--text-muted);">搵唔到其他已上圖新聞可合併。</div>`;
      return;
    }

    box.innerHTML = "";
    for (const target of candidates) {
      const tp = target.properties;
      const btn = document.createElement("button");
      btn.className = "als-cand-item";
      btn.innerHTML = `
        <strong>${tp.location_name || "香港"}</strong>
        <span class="mono" style="color:var(--accent);font-size:10px;"> (${(tp.reports && tp.reports.length) || 1}間報)</span><br/>
        <span style="font-size:11px;color:var(--text-secondary);">${(tp.title || "").slice(0, 48)}</span>
      `;
      btn.onclick = () => mergeEventIntoTarget(editingEvent, target);
      box.appendChild(btn);
    }
  }

  function mergeEventIntoTarget(sourceFeat, targetFeat) {
    const sp = sourceFeat.properties;
    const tp = targetFeat.properties;
    const srcReports =
      Array.isArray(sp.reports) && sp.reports.length > 0
        ? sp.reports
        : [{ source: sp.source || "新聞", title: sp.title, url: sp.url, published_at: sp.published_at, tier: sp.source_tier || "media" }];
    const tgtReports =
      Array.isArray(tp.reports) && tp.reports.length > 0
        ? [...tp.reports]
        : [{ source: tp.source || "新聞", title: tp.title, url: tp.url, published_at: tp.published_at, tier: tp.source_tier || "media" }];

    for (const r of srcReports) {
      if (!tgtReports.some((x) => (r.url && x.url === r.url) || (x.source === r.source && x.title === r.title))) {
        tgtReports.push(r);
      }
    }

    tp.reports = tgtReports;
    tp.report_count = tgtReports.length;
    if (tgtReports.some((r) => r.tier === "media")) tp.source_tier = "media";
    if (tgtReports.some((r) => r.tier === "social" || r.tier === "manual")) tp.has_social = true;

    saveLocalCorrection((store) => {
      store.merges = store.merges || {};
      store.merges[sp.id] = tp.id;
      store.hiddenIds = Array.from(new Set([...(store.hiddenIds || []), sp.id]));
    });

    $("fixLocModal").style.display = "none";
    applyNewsFilters();
    if (hasValidCoords(targetFeat)) {
      map.flyTo({ center: targetFeat.geometry.coordinates, zoom: Math.max(map.getZoom(), 15.5) });
      openNewsPopup(targetFeat);
    }
    showToast(`已合併入「${tp.location_name || tp.title.slice(0, 18)}」（共 ${tp.report_count} 間報道）`);
  }

  function exitPickMode() {
    pickingEvent = null;
    $("pickBanner").style.display = "none";
    if (map) map.getCanvas().style.cursor = "";
  }

  async function applyLocationCorrection(feature, lat, lon, locName) {
    const p = feature.properties;
    const hk = window.HK80.wgs84ToHk80(lat, lon);
    showToast("正在更新坐標並查詢最近路政署燈柱...");
    const lp = await window.CSDIClient.findNearestLamppost(lat, lon);
    const lpStr = lp ? `${lp.lampNo} (${lp.distanceM}m)` : "";

    const finalLocName = locName || p.location_name || "已手動修正位置";
    feature.geometry = { type: "Point", coordinates: [lon, lat] };
    p.location_name = finalLocName;
    p.has_location = true;
    p.loc_precision = "exact";
    p.hk80_northing = hk.northing;
    p.hk80_easting = hk.easting;
    p.nearest_lamppost = lpStr;

    saveLocalCorrection((store) => {
      store.eventOverrides = store.eventOverrides || {};
      store.eventOverrides[p.id] = {
        lat, lon, location_name: finalLocName, hk80_northing: hk.northing, hk80_easting: hk.easting, nearest_lamppost: lpStr
      };
      if (finalLocName && finalLocName.length >= 2 && finalLocName !== "已手動修正位置") {
        store.places = store.places || {};
        store.places[finalLocName] = { lat, lon, hk80_northing: hk.northing, hk80_easting: hk.easting };
      }
    });

    applyNewsFilters();
    map.flyTo({ center: [lon, lat], zoom: 16.5 });
    showToast(`已修正「${finalLocName}」並記低學習${lpStr ? " · 燈柱 " + lpStr : ""}`);
  }

  window._wiserEnableCategoryLayers = function (catKey, lon, lat) {
    const cat = CFG.categories[catKey] || CFG.categories.other;
    for (const lid of cat.relatedLayers || []) {
      activeGovLayers.add(lid);
      const cb = document.querySelector(`input[data-layer-id="${lid}"]`);
      if (cb) cb.checked = true;
    }
    map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 16.5), speed: 1.4 });
    syncGovLayersVisibility();
    showToast(`已開啟「${cat.label}」相關政府工程圖層`);
  };

  window._wiserEnableLayer = function (lid) {
    activeGovLayers.add(lid);
    const cb = document.querySelector(`input[data-layer-id="${lid}"]`);
    if (cb) cb.checked = true;
    if (map.getZoom() < 16) map.zoomTo(16.5);
    syncGovLayersVisibility();
  };

  /* ==================== GOVERNMENT CSDI & HKO LAYERS ==================== */
  function setupHKOOverlay() {
    map.addSource("hko-rainfall-src", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });

    map.addLayer({
      id: "gov-hko_rainfall",
      type: "circle",
      source: "hko-rainfall-src",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["get", "mm"], 0, 12, 10, 18, 30, 24, 70, 30],
        "circle-color": ["step", ["get", "mm"], "#38bdf8", 1, "#2563eb", 20, "#f59e0b", 50, "#ef4444"],
        "circle-opacity": 0.36,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": "#bae6fd"
      }
    });

    map.addLayer({
      id: "gov-hko_rainfall-label",
      type: "symbol",
      source: "hko-rainfall-src",
      layout: { "text-field": ["get", "label"], "text-size": 10.5, "text-allow-overlap": true },
      paint: { "text-color": "#ffffff", "text-halo-color": "#060a13", "text-halo-width": 1.5 }
    });
  }

  async function loadLayersMeta() {
    layersMeta = (await window.LiveFeeds.fetchLayersMeta()) || {};
  }

  function renderLayerControls() {
    const container = $("govLayerGroups");
    container.innerHTML = "";
    const groups = {};
    for (const l of CFG.govLayers) {
      if (!groups[l.dept]) groups[l.dept] = { deptName: l.deptName, layers: [] };
      groups[l.dept].layers.push(l);
    }

    for (const [dept, g] of Object.entries(groups)) {
      const sec = document.createElement("div");
      sec.className = "glass-section";
      sec.style.marginBottom = "10px";

      const monthlyInfo = layersMeta.lastMonthlySync
        ? `月度同步 ${formatHKTime(layersMeta.lastMonthlySync)}`
        : "CSDI 實時";

      sec.innerHTML = `
        <div class="section-head">
          <span class="section-title">${g.deptName}</span>
          <span class="section-meta mono">${dept === "HKO" ? "LIVE API" : monthlyInfo}</span>
        </div>
      `;

      for (const l of g.layers) {
        const lm = layersMeta.layers && layersMeta.layers[l.id];
        const updatedText =
          l.mode === "live_hko"
            ? `<div class="layer-updated mono" id="meta-hko_rainfall">更新：實時載入中...</div>`
            : `<div class="layer-updated mono" id="meta-${l.id}">更新：${lm && lm.lastUpdated ? formatHKTime(lm.lastUpdated) : "按視野查詢 CSDI"}</div>`;

        const row = document.createElement("div");
        row.className = "layer-item";
        row.innerHTML = `
          <div class="layer-info">
            <div class="layer-name-row">
              <span class="color-dot" style="background:${l.color};color:${l.color}"></span>
              <span>${l.name}</span>
            </div>
            <div class="layer-desc">${l.description}</div>
            ${updatedText}
          </div>
          <label class="switch">
            <input type="checkbox" data-layer-id="${l.id}" ${l.defaultOn ? "checked" : ""} />
            <span class="slider"></span>
          </label>
        `;

        const cb = row.querySelector("input");
        cb.onchange = () => {
          if (cb.checked) {
            activeGovLayers.add(l.id);
            if (l.mode === "wfs_viewport" && map.getZoom() < l.minZoom) {
              showToast(`請放大至 Zoom ${l.minZoom}+ 以載入「${l.name}」`);
            }
          } else {
            activeGovLayers.delete(l.id);
          }
          syncGovLayersVisibility();
        };
        sec.appendChild(row);
      }
      container.appendChild(sec);
    }
  }

  function ensureGovMapLayer(layerDef) {
    const srcId = `src-${layerDef.id}`;
    const lid = `gov-${layerDef.id}`;
    if (map.getSource(srcId)) return;

    map.addSource(srcId, { type: "geojson", data: { type: "FeatureCollection", features: [] } });

    if (layerDef.geomType === "line") {
      map.addLayer(
        { id: lid, type: "line", source: srcId, paint: { "line-color": layerDef.color, "line-width": layerDef.lineWidth || 2.5, "line-opacity": 0.9 } },
        "news-points-halo"
      );
    } else if (layerDef.geomType === "polygon") {
      map.addLayer(
        { id: lid, type: "fill", source: srcId, paint: { "fill-color": layerDef.color, "fill-opacity": 0.3, "fill-outline-color": layerDef.color } },
        "news-points-halo"
      );
    } else {
      map.addLayer(
        {
          id: lid,
          type: "circle",
          source: srcId,
          paint: {
            "circle-radius": layerDef.id === "hyd_lamppost" ? 4.5 : 6,
            "circle-color": layerDef.color,
            "circle-stroke-width": 1.2,
            "circle-stroke-color": "#060a13"
          }
        },
        "news-points-halo"
      );
    }

    map.on("mouseenter", lid, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", lid, () => (map.getCanvas().style.cursor = ""));
    map.on("click", lid, (e) => {
      const f = e.features && e.features[0];
      if (!f) return;
      const rows = Object.entries(f.properties || {})
        .filter(([k, v]) => v !== null && v !== "" && k !== "GmlID" && k !== "OBJECTID")
        .slice(0, 10)
        .map(([k, v]) => `<div><strong>${k}:</strong> ${v}</div>`)
        .join("");

      new maplibregl.Popup({ maxWidth: "320px" })
        .setLngLat(e.lngLat)
        .setHTML(`
          <div class="popup-title">${layerDef.deptName} · ${layerDef.name}</div>
          <div class="popup-eng-box" style="max-height:200px;overflow-y:auto;">${rows || "無詳細屬性"}</div>
        `)
        .addTo(map);
    });
  }

  async function syncGovLayersVisibility() {
    const hkoVis = activeGovLayers.has("hko_rainfall") ? "visible" : "none";
    if (map.getLayer("gov-hko_rainfall")) {
      map.setLayoutProperty("gov-hko_rainfall", "visibility", hkoVis);
      map.setLayoutProperty("gov-hko_rainfall-label", "visibility", hkoVis);
    }

    for (const l of CFG.govLayers) {
      if (l.mode === "live_hko") continue;
      const isOn = activeGovLayers.has(l.id);
      const lid = `gov-${l.id}`;
      if (isOn) {
        ensureGovMapLayer(l);
        map.setLayoutProperty(lid, "visibility", "visible");
        if (l.mode === "cached_or_wfs" && !l._loadedOnce) {
          l._loadedOnce = true;
          loadCachedOrWFSLayer(l);
        }
      } else if (map.getLayer(lid)) {
        map.setLayoutProperty(lid, "visibility", "none");
      }
    }
    await refreshActiveViewportWFS();
  }

  async function loadCachedOrWFSLayer(layerDef) {
    const src = map.getSource(`src-${layerDef.id}`);
    if (!src) return;
    try {
      if (layerDef.cacheFile) {
        try {
          const resp = await fetch(`${layerDef.cacheFile}?t=${Date.now()}`);
          if (resp.ok) {
            const data = await resp.json();
            if (data && data.features && data.features.length > 0) {
              src.setData(data);
              return;
            }
          }
        } catch {}
      }
      const data = await window.CSDIClient.fetchWFS(layerDef.serviceId, layerDef.typeName, null, layerDef.maxFeatures || 300);
      src.setData(data);
      const metaEl = $(`meta-${layerDef.id}`);
      if (metaEl) metaEl.textContent = `更新：${formatHKTime(new Date().toISOString())} (CSDI)`;
    } catch {
      showToast(`載入「${layerDef.name}」失敗`);
    }
  }

  async function refreshActiveViewportWFS() {
    if (!map) return;
    const zoom = map.getZoom();
    const b = map.getBounds();
    const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];

    for (const l of CFG.govLayers) {
      if (l.mode !== "wfs_viewport" || !activeGovLayers.has(l.id) || zoom < l.minZoom) continue;
      ensureGovMapLayer(l);
      try {
        const data = await window.CSDIClient.fetchWFS(l.serviceId, l.typeName, bbox, l.maxFeatures || 350);
        const src = map.getSource(`src-${l.id}`);
        if (src) src.setData(data);
        const metaEl = $(`meta-${l.id}`);
        if (metaEl) metaEl.textContent = `更新：${formatHKTime(new Date().toISOString())} (${data.features.length})`;
      } catch {}
    }
  }

  /* ==================== LIVE REFRESH & 5-MIN EMERGENCY MODE ==================== */
  async function refreshAllLiveData(showFeedback = true, runLiveScrape = false) {
    try {
      const hasWorker = Boolean(window.LiveFeeds.getWorkerBaseUrl());
      const [scrapeData, newsData, hkoData] = await Promise.all([
        runLiveScrape && hasWorker ? window.LiveFeeds.triggerInstantScrape() : Promise.resolve(null),
        window.LiveFeeds.fetchNewsGeoJSON().catch(() => ({ type: "FeatureCollection", features: [] })),
        window.LiveFeeds.fetchHKOData().catch(() => ({ warnings: [], rainfallGeoJSON: { type: "FeatureCollection", features: [] } }))
      ]);

      // Merge Edge KV + Static + Immediate Scrape + Manual reports, then run client consolidation & sanitization
      const combined = [];
      for (const f of (scrapeData && scrapeData.features) || []) combined.push(f);
      for (const f of newsData.features || []) combined.push(f);
      try {
        for (const mf of JSON.parse(localStorage.getItem("wiser_manual_reports") || "[]")) {
          combined.push(mf);
        }
      } catch {}

      allNewsFeatures = (window.WiserConsolidate
        ? window.WiserConsolidate.consolidateFeatures(combined)
        : combined
      ).sort(
        (a, b) => new Date(b.properties.published_at || 0) - new Date(a.properties.published_at || 0)
      );

      // Apply saved manual merges, event overrides & learned places
      const corr = getCorrectionsStore();
      const byId = new Map(allNewsFeatures.map((f) => [f.properties && f.properties.id, f]));
      for (const [srcId, tgtId] of Object.entries(corr.merges || {})) {
        const sf = byId.get(srcId), tf = byId.get(tgtId);
        if (!sf || !tf || sf === tf) continue;
        const sp = sf.properties, tp = tf.properties;
        const sReps = Array.isArray(sp.reports) && sp.reports.length ? sp.reports : [{ source: sp.source || "新聞", title: sp.title, url: sp.url, published_at: sp.published_at, tier: sp.source_tier || "media" }];
        const tReps = Array.isArray(tp.reports) && tp.reports.length ? [...tp.reports] : [{ source: tp.source || "新聞", title: tp.title, url: tp.url, published_at: tp.published_at, tier: tp.source_tier || "media" }];
        for (const r of sReps) {
          if (!tReps.some((x) => (r.url && x.url === r.url) || (x.source === r.source && x.title === r.title))) tReps.push(r);
        }
        tp.reports = tReps;
        tp.report_count = tReps.length;
        if (tReps.some((r) => r.tier === "media")) tp.source_tier = "media";
        if (tReps.some((r) => r.tier === "social" || r.tier === "manual")) tp.has_social = true;
      }

      for (const f of allNewsFeatures) {
        const p = f.properties || {};
        const ov = corr.eventOverrides && corr.eventOverrides[p.id];
        if (ov) {
          f.geometry = { type: "Point", coordinates: [ov.lon, ov.lat] };
          p.location_name = ov.location_name || p.location_name;
          p.has_location = true;
          p.loc_precision = "exact";
          p.hk80_northing = ov.hk80_northing;
          p.hk80_easting = ov.hk80_easting;
          if (ov.nearest_lamppost) p.nearest_lamppost = ov.nearest_lamppost;
        } else if (p.location_name && corr.places && corr.places[p.location_name]) {
          const cp = corr.places[p.location_name];
          f.geometry = { type: "Point", coordinates: [cp.lon, cp.lat] };
          p.has_location = true;
          p.loc_precision = "exact";
          if (cp.hk80_northing) p.hk80_northing = cp.hk80_northing;
          if (cp.hk80_easting) p.hk80_easting = cp.hk80_easting;
        }
      }

      newsMeta = (scrapeData && scrapeData.metadata) || newsData.metadata || {};
      $("newsLastUpdated").textContent = `更新 ${formatHKTime(newsMeta.generated_at || new Date().toISOString())}`;
      if (hasWorker && !emergencyMode) {
        $("newsCadenceTag").textContent = "EDGE 3分鐘自動打撈";
        $("liveText").textContent = "EDGE 3M";
        if (!edgePollTimer) {
          edgePollTimer = setInterval(() => refreshAllLiveData(false, false), 30 * 1000);
        }
      } else if (CFG.githubRepo && !emergencyMode) {
        $("newsCadenceTag").innerHTML =
          `每 2 小時 · <a href="https://github.com/${CFG.githubRepo}/actions/workflows/update-news.yml" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;">雲端抓取 ↗</a>`;
      }
      applyNewsFilters();
      updateBreakingTicker();

      // Update HKO warnings strip & Max Rainfall KPI
      const strip = $("warningStrip");
      strip.innerHTML = "";
      for (const w of hkoData.warnings || []) {
        const b = document.createElement("span");
        b.className = "warning-badge";
        b.innerHTML = `${ICO.UI.alert(11)}<span>${w.name}${w.type ? " " + w.type : ""}</span>`;
        strip.appendChild(b);
      }

      const rainFeats = (hkoData.rainfallGeoJSON && hkoData.rainfallGeoJSON.features) || [];
      if (rainFeats.length > 0) {
        let maxR = rainFeats[0];
        for (const rf of rainFeats) {
          if ((rf.properties.mm || 0) > (maxR.properties.mm || 0)) maxR = rf;
        }
        $("kpiRain").textContent =
          maxR.properties.mm > 0 ? `${maxR.properties.mm}mm ${maxR.properties.place}` : "0 mm";
      }

      if (map && map.getSource("hko-rainfall-src")) {
        map.getSource("hko-rainfall-src").setData(hkoData.rainfallGeoJSON);
        const hkoMetaEl = $("meta-hko_rainfall");
        if (hkoMetaEl) hkoMetaEl.textContent = `更新：${formatHKTime(hkoData.rainfallTime || new Date().toISOString())}`;
      }

      if (showFeedback) {
        const ms = newsMeta.scrape_duration_ms ? ` · ${(newsMeta.scrape_duration_ms / 1000).toFixed(1)}s` : "";
        const modeTag = runLiveScrape && hasWorker ? "⚡ 已即時重掃全港媒體" : "已刷新最新資料";
        showToast(`${modeTag}（${formatHKTime(newsMeta.generated_at || new Date().toISOString())}${ms} · 共 ${allNewsFeatures.length} 宗）`, 3800);
      }
    } catch {
      if (showFeedback) showToast("更新失敗，請檢查網絡連線");
    }
  }

  function toggleEmergencyMode() {
    emergencyMode = !emergencyMode;
    const btn = $("btnEmergency");
    const dot = $("liveDot");
    const liveTxt = $("liveText");

    if (emergencyMode) {
      btn.classList.add("active-emergency");
      dot.classList.add("emergency");
      liveTxt.textContent = "5M";
      $("emergencyLabel").textContent = "5分快刷:開";
      $("newsCadenceTag").textContent = "緊急模式：每 5 分鐘";
      showToast("已開啟緊急模式：每 5 分鐘自動刷新新聞與實時天氣");
      refreshAllLiveData(false);
      emergencyTimer = setInterval(() => refreshAllLiveData(false), 5 * 60 * 1000);
    } else {
      btn.classList.remove("active-emergency");
      dot.classList.remove("emergency");
      liveTxt.textContent = "LIVE";
      $("emergencyLabel").textContent = "5分快刷";
      clearInterval(emergencyTimer);
      emergencyTimer = null;
      refreshAllLiveData(false);
      showToast("已切回一般模式（每 2 小時自動更新）");
    }
  }

  /* ==================== CUSTOM GEOJSON / KML LOCAL IMPORT ==================== */
  function parseSimpleKMLToGeoJSON(xmlText) {
    const doc = new DOMParser().parseFromString(xmlText, "text/xml");
    const features = [];
    for (const pm of Array.from(doc.getElementsByTagName("Placemark"))) {
      const name = pm.getElementsByTagName("name")[0]?.textContent || "KML";
      const desc = pm.getElementsByTagName("description")[0]?.textContent || "";
      const coordEl = pm.getElementsByTagName("coordinates")[0];
      if (!coordEl) continue;
      const pts = coordEl.textContent.trim().split(/\s+/).map((p) => p.split(",").map(Number)).filter((a) => a.length >= 2 && !isNaN(a[0]) && !isNaN(a[1])).map((a) => [a[0], a[1]]);
      if (!pts.length) continue;
      const geometry = pm.getElementsByTagName("Polygon").length && pts.length >= 3
        ? { type: "Polygon", coordinates: [pts] }
        : pm.getElementsByTagName("LineString").length && pts.length >= 2
        ? { type: "LineString", coordinates: pts }
        : { type: "Point", coordinates: pts[0] };
      features.push({ type: "Feature", geometry, properties: { name, description: desc } });
    }
    return { type: "FeatureCollection", features };
  }

  function handleCustomFileUpload(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const geojson = file.name.toLowerCase().endsWith(".kml")
          ? parseSimpleKMLToGeoJSON(reader.result)
          : JSON.parse(reader.result);
        if (!geojson || !geojson.features) throw new Error("格式不正確");
        const cid = `custom-${Date.now()}`;
        map.addSource(cid, { type: "geojson", data: geojson });
        map.addLayer({ id: `${cid}-line`, type: "line", source: cid, paint: { "line-color": "#10b981", "line-width": 3 } });
        map.addLayer({ id: `${cid}-pt`, type: "circle", source: cid, paint: { "circle-radius": 5, "circle-color": "#10b981", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });
        customLayers.push({ id: cid, name: file.name, count: geojson.features.length });
        $("customLayerList").innerHTML = customLayers.map((c) => `<div>+ ${c.name} (${c.count})</div>`).join("");
        showToast(`已本地載入圖層：${file.name}`);
      } catch (err) {
        showToast(`匯入失敗：${err.message}`);
      }
    };
    reader.readAsText(file);
  }

  /* ==================== UI EVENT BINDING ==================== */
  function setMobileView(view) {
    $("leftSidebar").classList.toggle("mob-open", view === "layers");
    $("rightSidebar").classList.toggle("mob-open", view === "news");
    document.body.classList.toggle("mob-drawer-open", view !== "map");
  }

  function bindUI() {
    hydrateIcons();
    applyTheme(localStorage.getItem("wiser_theme") || "dark");
    renderCategoryChips();

    // Theme toggle
    $("btnTheme").onclick = () => {
      const cur = document.documentElement.getAttribute("data-theme") || "dark";
      applyTheme(cur === "dark" ? "light" : "dark");
    };

    // Region quick-jump
    document.querySelectorAll(".reg-btn").forEach((btn) => {
      btn.onclick = () => {
        const reg = REGIONS[btn.dataset.region];
        if (!reg) return;
        document.querySelectorAll(".reg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        map.flyTo({ center: reg.center, zoom: reg.zoom, pitch: 0, speed: 1.35 });
      };
    });

    // Mapped/Unmapped & Trust Tier switchers
    document.querySelectorAll(".loc-mode-btn").forEach((btn) => {
      btn.onclick = () => {
        selectedLocMode = btn.dataset.locmode;
        document.querySelectorAll(".loc-mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
        applyNewsFilters();
      };
    });
    document.querySelectorAll(".tier-mode-btn").forEach((btn) => {
      btn.onclick = () => {
        selectedTier = btn.dataset.tier;
        document.querySelectorAll(".tier-mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
        applyNewsFilters();
      };
    });

    // Basemaps
    document.querySelectorAll(".basemap-btn").forEach((btn) => {
      btn.onclick = () => switchBasemap(btn.dataset.basemap);
    });

    // Search + Tactile Time Slider
    $("searchInput").oninput = (e) => {
      searchQuery = e.target.value;
      applyNewsFilters();
    };

    const timeSlider = $("timeSlider");
    const timeThumb = $("timeSliderThumb");
    const timeBtns = Array.from(timeSlider.querySelectorAll(".time-seg-btn"));
    function selectTimeIndex(idx) {
      const clamped = Math.max(0, Math.min(timeBtns.length - 1, idx));
      selectedHours = Number(timeBtns[clamped].dataset.hours);
      timeThumb.style.transform = `translateX(${clamped * 100}%)`;
      timeBtns.forEach((b, i) => b.classList.toggle("active", i === clamped));
      applyNewsFilters();
    }
    timeBtns.forEach((btn, idx) => (btn.onclick = () => selectTimeIndex(idx)));
    let draggingSlider = false;
    const pickIdx = (x) => Math.floor(((x - timeSlider.getBoundingClientRect().left) / Math.max(1, timeSlider.getBoundingClientRect().width)) * timeBtns.length);
    timeSlider.addEventListener("pointerdown", (e) => { draggingSlider = true; timeSlider.setPointerCapture(e.pointerId); selectTimeIndex(pickIdx(e.clientX)); });
    timeSlider.addEventListener("pointermove", (e) => { if (draggingSlider) selectTimeIndex(pickIdx(e.clientX)); });
    timeSlider.addEventListener("pointerup", () => (draggingSlider = false));
    timeSlider.addEventListener("pointercancel", () => (draggingSlider = false));

    // Floating Glass Panel Collapse/Expand (mobile closes drawer back to map)
    const toggleLeft = () => {
      if (window.innerWidth <= 980) return setMobileView("map");
      $("leftSidebar").classList.toggle("collapsed");
    };
    const toggleRight = () => {
      if (window.innerWidth <= 980) return setMobileView("map");
      const collapsed = $("rightSidebar").classList.toggle("collapsed");
      document.body.classList.toggle("right-collapsed", collapsed);
    };
    $("btnToggleLeft").onclick = toggleLeft;
    $("btnCloseLeft").onclick = toggleLeft;
    $("btnToggleRight").onclick = toggleRight;
    $("btnCloseRight").onclick = toggleRight;

    // Mobile 1/5 Top-Priority Dock Controls
    if ($("mobDockBtnNews")) $("mobDockBtnNews").onclick = () => setMobileView("news");
    if ($("mobDockBtnLayers")) $("mobDockBtnLayers").onclick = () => setMobileView("layers");
    if ($("btnToggleDock")) {
      $("btnToggleDock").onclick = () => {
        mobileDockCollapsed = !mobileDockCollapsed;
        $("mobileNewsDock").classList.toggle("dock-collapsed", mobileDockCollapsed);
        document.body.classList.toggle("mob-dock-collapsed", mobileDockCollapsed);
        const chev = $("dockChevronSlot");
        if (chev) chev.innerHTML = mobileDockCollapsed ? ICO.UI.chevronUp() : ICO.UI.chevronDown();
      };
    }

    // Bloomberg Breaking Ticker buttons
    $("btnBreakingJump").onclick = () => {
      if (!breakingFeature || !hasValidCoords(breakingFeature)) return;
      map.flyTo({ center: breakingFeature.geometry.coordinates, zoom: 16.5, pitch: 0, speed: 1.5 });
      openNewsPopup(breakingFeature);
    };
    $("btnBreakingClose").onclick = () => {
      if (breakingFeature) dismissedBreakingId = breakingFeature.properties.id;
      $("breakingTicker").style.display = "none";
    };

    // Topbar actions
    $("btnEmergency").onclick = toggleEmergencyMode;
    $("btnRefreshNow").onclick = async () => {
      const btn = $("btnRefreshNow");
      const lbl = $("refreshLabel");
      const hasWorker = Boolean(window.LiveFeeds.getWorkerBaseUrl());
      btn.disabled = true;
      if (lbl) lbl.textContent = hasWorker ? "打撈中..." : "刷新中...";
      await refreshAllLiveData(true, true);
      if (lbl) lbl.textContent = "即刻打撈";
      btn.disabled = false;
    };

    $("btnLocateMe").onclick = () => {
      if (!navigator.geolocation) return showToast("瀏覽器不支援 GPS 定位");
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude: lat, longitude: lon } = pos.coords;
          map.flyTo({ center: [lon, lat], zoom: 17 });
          const hk = window.HK80.wgs84ToHk80(lat, lon);
          const lp = await window.CSDIClient.findNearestLamppost(lat, lon);
          new maplibregl.Popup()
            .setLngLat([lon, lat])
            .setHTML(`
              <div class="popup-title">${ICO.UI.locate(14)}<span>我的目前位置</span></div>
              <div class="popup-eng-box">
                WGS84: ${lat.toFixed(5)}, ${lon.toFixed(5)}<br/>
                HK80 : N ${hk.northing}, E ${hk.easting}<br/>
                最近燈柱：${lp ? `<strong>${lp.lampNo}</strong>（約 ${lp.distanceM}m）` : "250m 內未搵到"}
              </div>
            `)
            .addTo(map);
        },
        () => showToast("未能取得 GPS 位置，請允許定位權限")
      );
    };

    // Location Correction Modal & Export Learning Dictionary
    $("btnCloseFixLoc").onclick = () => ($("fixLocModal").style.display = "none");
    $("fixMergeSearch").oninput = (e) => renderMergeCandidates(e.target.value);
    $("btnPickOnMap").onclick = () => {
      if (!editingEvent) return;
      pickingEvent = editingEvent;
      $("fixLocModal").style.display = "none";
      $("pickBannerText").textContent = `請喺地圖點擊「${($("fixLocName").value || editingEvent.properties.title).slice(0, 20)}」嘅正確位置`;
      $("pickBanner").style.display = "flex";
      if (map) map.getCanvas().style.cursor = "crosshair";
      if (window.innerWidth <= 980) setMobileView("map");
    };
    $("btnCancelPick").onclick = exitPickMode;

    $("btnSearchAls").onclick = async () => {
      const q = ($("fixAlsQuery").value || "").trim();
      const box = $("fixAlsResults");
      if (!q) return;
      box.innerHTML = `<div style="font-size:11px;color:var(--text-muted);">查詢地政總署 ALS 中...</div>`;
      try {
        const resp = await fetch(`https://www.als.gov.hk/lookup?q=${encodeURIComponent(q)}&n=5`, { headers: { Accept: "application/json" } });
        const list = (await resp.json()).SuggestedAddress || [];
        if (!list.length) {
          box.innerHTML = `<div style="font-size:11px;color:var(--warning);">搵唔到相符地址，建議用上面「喺地圖直接點選」。</div>`;
          return;
        }
        box.innerHTML = "";
        for (const item of list) {
          const prem = item.Address?.PremisesAddress || {};
          const chi = prem.ChiPremisesAddress || {};
          const geo0 = Array.isArray(prem.GeospatialInformation) ? prem.GeospatialInformation[0] : prem.GeospatialInformation;
          if (!geo0?.Latitude || !geo0?.Longitude) continue;
          const dist = chi.ChiDistrict?.DcDistrict || chi.Region || "";
          const bldg = chi.BuildingName || chi.ChiStreet?.StreetName || q;
          const btn = document.createElement("button");
          btn.className = "als-cand-item";
          btn.innerHTML = `<strong>${bldg}</strong> <span style="color:var(--accent);">(${dist})</span><br/><span class="mono" style="font-size:10px;color:var(--text-muted);">${Number(geo0.Latitude).toFixed(5)}, ${Number(geo0.Longitude).toFixed(5)}</span>`;
          btn.onclick = async () => {
            const ev = editingEvent;
            const locLabel = ($("fixLocName").value || q).trim();
            $("fixLocModal").style.display = "none";
            await applyLocationCorrection(ev, Number(geo0.Latitude), Number(geo0.Longitude), locLabel);
          };
          box.appendChild(btn);
        }
      } catch {
        box.innerHTML = `<div style="font-size:11px;color:var(--danger);">ALS 查詢失敗，請改用地圖直接點選。</div>`;
      }
    };

    $("btnExportLearn").onclick = () => {
      const merged = getCorrectionsStore();
      merged.description = "Wiser HK Self-Learning Location Corrections Dictionary. Place into wiser/data/location_corrections.json";
      merged.updated_at = new Date().toISOString();
      const blob = new Blob([JSON.stringify(merged, null, 2)], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "location_corrections.json";
      a.click();
      showToast(`已匯出學習字典（${Object.keys(merged.places).length} 個地名規則）`, 4200);
    };

    // Manual Private Group Report Modal
    $("btnOpenManual").onclick = () => ($("manualModal").style.display = "flex");
    $("btnCloseManual").onclick = () => ($("manualModal").style.display = "none");
    $("btnClearManual").onclick = () => {
      localStorage.removeItem("wiser_manual_reports");
      $("manualModal").style.display = "none";
      refreshAllLiveData(false);
      showToast("已清除全部本地手動報料");
    };
    $("btnSubmitManual").onclick = async () => {
      const cat = $("manCategory").value;
      const src = ($("manSource").value || "私人群組報料").trim();
      const text = ($("manText").value || "").trim();
      let loc = ($("manLocation").value || "").trim();
      if (!text && !loc) return showToast("請填寫地點或貼上群組內容");
      if (!loc) {
        const gm = window.WiserConsolidate && window.WiserConsolidate.findGazetteerMatch(text);
        if (gm) loc = gm.name;
      }
      showToast("正在向地政總署 ALS 定位並查詢最近燈柱...");
      let geom = null, hkN = null, hkE = null, lpStr = "";
      if (loc) {
        try {
          const r = await fetch(`https://www.als.gov.hk/lookup?q=${encodeURIComponent(loc)}&n=1`, { headers: { Accept: "application/json" } });
          const g0 = (await r.json())?.SuggestedAddress?.[0]?.Address?.PremisesAddress?.GeospatialInformation;
          const g = Array.isArray(g0) ? g0[0] : g0;
          if (g?.Latitude && g?.Longitude) {
            const lat = Number(g.Latitude), lon = Number(g.Longitude);
            geom = { type: "Point", coordinates: [lon, lat] };
            hkN = Math.round(Number(g.Northing || 0)) || null;
            hkE = Math.round(Number(g.Easting || 0)) || null;
            const lp = await window.CSDIClient.findNearestLamppost(lat, lon);
            if (lp) lpStr = `${lp.lampNo} (${lp.distanceM}m)`;
          }
        } catch {}
      }
      const nowIso = new Date().toISOString();
      const title = text.length > 55 ? text.slice(0, 55) + "..." : (text || loc);
      const feat = {
        type: "Feature",
        geometry: geom,
        properties: {
          id: `manual_${Date.now()}`, title, summary: text || loc, category: cat, department: "手動群組報料",
          location_name: geom ? loc : "", has_location: Boolean(geom), hk80_northing: hkN, hk80_easting: hkE,
          nearest_lamppost: lpStr, source: src, source_tier: "manual", has_social: true, url: "",
          published_at: nowIso, report_count: 1,
          reports: [{ source: src, title, url: "", published_at: nowIso, tier: "manual" }]
        }
      };
      const saved = JSON.parse(localStorage.getItem("wiser_manual_reports") || "[]");
      saved.unshift(feat);
      localStorage.setItem("wiser_manual_reports", JSON.stringify(saved.slice(0, 100)));
      $("manText").value = "";
      $("manLocation").value = "";
      $("manualModal").style.display = "none";
      await refreshAllLiveData(false);
      if (geom) {
        map.flyTo({ center: geom.coordinates, zoom: 16.5 });
        showToast(`已成功定位「${loc}」並加入地圖`);
      } else {
        showToast("已加入右欄列表（未能自動搵到坐標）");
      }
    };

    $("customLayerFile").onchange = (e) => {
      if (e.target.files && e.target.files[0]) handleCustomFileUpload(e.target.files[0]);
    };
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindUI();
    initMap();
  });
})();
