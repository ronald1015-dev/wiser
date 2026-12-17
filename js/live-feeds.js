/**
 * Live Feeds Manager:
 * - Loads news.geojson (with automatic fallback to window.WISER_NEWS_DATA for local file:// viewing!)
 * - Loads layers_meta.json (with fallback to window.WISER_LAYERS_META)
 * - Loads real-time HKO Weather Warnings & District Rainfall directly from data.weather.gov.hk
 * - Optional 5-Minute Emergency Fast Mode (reloads HKO + news.geojson + optional Cloudflare Worker live RSS)
 */
window.LiveFeeds = (function () {
  const HKO_WARN_URL = "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum&lang=tc";
  const HKO_RAIN_URL = "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=tc";

  async function fetchNewsGeoJSON() {
    try {
      const resp = await fetch(`data/news.geojson?t=${Date.now()}`, { cache: "no-store" });
      if (resp.ok) {
        return await resp.json();
      }
    } catch {
      // Expected when opening index.html directly via file://
    }
    if (window.WISER_NEWS_DATA) {
      return window.WISER_NEWS_DATA;
    }
    return { type: "FeatureCollection", metadata: {}, features: [] };
  }

  async function fetchLayersMeta() {
    try {
      const resp = await fetch(`data/layers_meta.json?t=${Date.now()}`);
      if (resp.ok) {
        return await resp.json();
      }
    } catch {
      // Expected when opening index.html directly via file://
    }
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
          warnings.push({
            code: w.code || key,
            name: w.name,
            type: w.type || "",
            issueTime: w.issueTime || ""
          });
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
          properties: {
            place: item.place,
            mm: mm,
            label: `${item.place}\n${mm}mm`,
            unit: item.unit || "mm",
            time: rainfallTime
          }
        });
      }
    }

    return {
      warnings,
      rainfallGeoJSON: {
        type: "FeatureCollection",
        features: rainfallFeatures
      },
      rainfallTime
    };
  }

  async function fetchLiveWorkerNews() {
    const proxyUrl = (window.WISER_CONFIG.workerProxyUrl || "").trim();
    if (!proxyUrl) return null;
    try {
      const resp = await fetch(`${proxyUrl.replace(/\/$/, "")}/live-news?t=${Date.now()}`);
      if (!resp.ok) return null;
      return resp.json();
    } catch (err) {
      console.warn("Worker live news fetch failed:", err);
      return null;
    }
  }

  return {
    fetchNewsGeoJSON,
    fetchLayersMeta,
    fetchHKOData,
    fetchLiveWorkerNews
  };
})();
