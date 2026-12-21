/**
 * Live Feeds Manager (Bloomberg-Grade Real-Time Worker + Static GitHub Fallback):
 * - When workerProxyUrl is set (in config.js or localStorage):
 *   * Normal load: GET <worker>/api/news (<30ms edge KV read)
 *   * Clicking "刷新": POST <worker>/api/scrape-now (~2-4s live parallel sweep across all HK media — NO GitHub redirect!)
 * - Merges with static GitHub Actions data/news.geojson so historical records are never lost!
 */
window.LiveFeeds = (function () {
  const HKO_WARN_URL = "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum&lang=tc";
  const HKO_RAIN_URL = "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=tc";

  function getWorkerBaseUrl() {
    const ls = (localStorage.getItem("wiser_worker_url") || "").trim();
    const cfg = (window.WISER_CONFIG.workerProxyUrl || "").trim();
    return (ls || cfg).replace(/\/$/, "");
  }

  async function fetchStaticNewsGeoJSON() {
    try {
      const resp = await fetch(`data/news.geojson?t=${Date.now()}`, { cache: "no-store" });
      if (resp.ok) return await resp.json();
    } catch {}
    if (window.WISER_NEWS_DATA) return window.WISER_NEWS_DATA;
    return { type: "FeatureCollection", metadata: {}, features: [] };
  }

  async function fetchNewsGeoJSON() {
    const workerUrl = getWorkerBaseUrl();
    const [staticRes, edgeRes] = await Promise.allSettled([
      fetchStaticNewsGeoJSON(),
      workerUrl
        ? fetch(`${workerUrl}/api/news?t=${Date.now()}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
        : Promise.resolve(null)
    ]);

    const staticData = staticRes.status === "fulfilled" && staticRes.value ? staticRes.value : { metadata: {}, features: [] };
    const edgeData = edgeRes.status === "fulfilled" && edgeRes.value ? edgeRes.value : null;

    if (!edgeData) {
      return {
        ...staticData,
        features: window.WiserConsolidate
          ? window.WiserConsolidate.consolidateFeatures(staticData.features || [])
          : staticData.features || []
      };
    }

    // Combine Edge KV real-time features + static GitHub features, then run multi-signal consolidation
    const combined = [...(edgeData.features || []), ...(staticData.features || [])];
    const features = window.WiserConsolidate
      ? window.WiserConsolidate.consolidateFeatures(combined)
      : combined;

    return {
      type: "FeatureCollection",
      metadata: {
        ...(staticData.metadata || {}),
        ...(edgeData.metadata || {}),
        engine: "cloudflare-edge-3m"
      },
      features
    };
  }

  /**
   * Direct In-App Live Scrape (~2-4s parallel sweep across all HK media — ZERO GitHub redirect!)
   */
  async function triggerInstantScrape() {
    const workerUrl = getWorkerBaseUrl();
    if (!workerUrl) return null;
    try {
      const resp = await fetch(`${workerUrl}/api/scrape-now?t=${Date.now()}`, {
        method: "POST",
        cache: "no-store"
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (err) {
      console.warn("Instant Worker scrape failed:", err);
      return null;
    }
  }

  async function fetchLayersMeta() {
    try {
      const resp = await fetch(`data/layers_meta.json?t=${Date.now()}`, { cache: "no-store" });
      if (resp.ok) return await resp.json();
    } catch {}
    return window.WISER_LAYERS_META || null;
  }

  async function fetchHKOData() {
    const [warnRes, rainRes] = await Promise.allSettled([
      fetch(HKO_WARN_URL).then((r) => r.json()),
      fetch(HKO_RAIN_URL).then((r) => r.json())
    ]);

    const warnings = [];
    if (warnRes.status === "fulfilled" && warnRes.value) {
      for (const key of Object.keys(warnRes.value)) {
        const w = warnRes.value[key];
        if (w && w.name) {
          warnings.push({ code: w.code || key, name: w.name, type: w.type || "", issueTime: w.issueTime || "" });
        }
      }
    }

    const rainfallFeatures = [];
    let rainfallTime = "";
    if (rainRes.status === "fulfilled" && rainRes.value && rainRes.value.rainfall) {
      rainfallTime = rainRes.value.rainfall.endTime || rainRes.value.updateTime || "";
      const coordsMap = window.WISER_CONFIG.hkDistrictCoords;
      for (const item of rainRes.value.rainfall.data || []) {
        const coord = coordsMap[item.place];
        if (!coord) continue;
        const mm = typeof item.max === "number" ? item.max : 0;
        rainfallFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: coord },
          properties: { place: item.place, mm, label: `${item.place}\n${mm}mm`, unit: item.unit || "mm", time: rainfallTime }
        });
      }
    }

    return {
      warnings,
      rainfallGeoJSON: { type: "FeatureCollection", features: rainfallFeatures },
      rainfallTime
    };
  }

  return {
    getWorkerBaseUrl,
    fetchNewsGeoJSON,
    triggerInstantScrape,
    fetchLayersMeta,
    fetchHKOData
  };
})();
