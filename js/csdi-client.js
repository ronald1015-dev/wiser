/**
 * Polite Rate-Limited CSDI Client & Nearest Lamppost Lookup
 * Serializes requests to portal.csdi.gov.hk to avoid Azure Front Door 403 rate limits.
 */
window.CSDIClient = (function () {
  const queue = [];
  let processing = false;
  const MIN_GAP_MS = 650;
  let lastReqTime = 0;

  // In-memory cache to avoid redundant WFS calls
  const cache = new Map();

  function enqueue(fn) {
    return new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      processQueue();
    });
  }

  async function processQueue() {
    if (processing || queue.length === 0) return;
    processing = true;
    while (queue.length > 0) {
      const item = queue.shift();
      const now = Date.now();
      const wait = Math.max(0, MIN_GAP_MS - (now - lastReqTime));
      if (wait > 0) {
        await new Promise((r) => setTimeout(r, wait));
      }
      lastReqTime = Date.now();
      try {
        const res = await item.fn();
        item.resolve(res);
      } catch (err) {
        item.reject(err);
      }
    }
    processing = false;
  }

  /**
   * Fetch GeoJSON from a CSDI OGC WFS endpoint with optional bounding box [west, south, east, north]
   */
  async function fetchWFS(serviceId, typeName, bbox, maxFeatures = 350) {
    // CSDI WFS 2.0 bbox order is south,west,north,east (EPSG:4326)
    let bboxParam = "";
    if (bbox) {
      const [w, s, e, n] = bbox.map((v) => v.toFixed(4));
      bboxParam = `&bbox=${s},${w},${n},${e}`;
    }
    const url =
      `https://portal.csdi.gov.hk/server/services/${serviceId}/MapServer/WFSServer` +
      `?service=WFS&request=GetFeature&typenames=${encodeURIComponent(typeName)}` +
      `&outputFormat=geojson&maxFeatures=${maxFeatures}${bboxParam}`;

    const cacheKey = url;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    const data = await enqueue(async () => {
      const resp = await fetch(url);
      if (!resp.ok) {
        throw new Error(`CSDI WFS HTTP ${resp.status}`);
      }
      return resp.json();
    });

    // Keep cache bounded
    if (cache.size > 120) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(cacheKey, data);
    return data;
  }

  /**
   * Haversine distance in meters between two WGS84 points
   */
  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /**
   * Find nearest HyD Lamppost (路政署燈柱編號) within ~250m of (lat, lon)
   */
  async function findNearestLamppost(lat, lon) {
    const key = `lp_${lat.toFixed(4)}_${lon.toFixed(4)}`;
    if (cache.has(key)) return cache.get(key);

    // ~250m bounding box in degrees
    const dLat = 0.0023;
    const dLon = 0.0025;
    const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat];

    try {
      const geojson = await fetchWFS(
        "common/hyd_rcd_1629267205229_84645",
        "Lamppost",
        bbox,
        80
      );
      if (!geojson || !geojson.features || geojson.features.length === 0) {
        return null;
      }

      let best = null;
      let bestDist = Infinity;
      for (const f of geojson.features) {
        const coords = f.geometry && f.geometry.coordinates;
        if (!coords || coords.length < 2) continue;
        const d = haversineMeters(lat, lon, coords[1], coords[0]);
        if (d < bestDist) {
          bestDist = d;
          const p = f.properties || {};
          best = {
            lampNo: p.Lamp_Post_Number || p.LAMP_NO || p.Lamp_No || p.lamp_no || "未知",
            street: p.Location || p.PRIMARY_ST || p.Primary_St || "",
            district: p.District || p.DISTRICT || "",
            distanceM: Math.round(d),
            lat: coords[1],
            lon: coords[0]
          };
        }
      }
      if (best) cache.set(key, best);
      return best;
    } catch (err) {
      console.warn("Lamppost lookup failed:", err);
      return null;
    }
  }

  return {
    fetchWFS,
    findNearestLamppost,
    haversineMeters
  };
})();
