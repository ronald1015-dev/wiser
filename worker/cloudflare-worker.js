/**
 * Optional 100% Free Cloudflare Worker for Wiser HK "5-Minute Emergency Fast Mode"
 * Free tier: 100,000 requests/day.
 *
 * Deployment (2 minutes):
 * 1. Go to https://dash.cloudflare.com -> Workers & Pages -> Create Worker
 * 2. Paste this file and click Deploy
 * 3. Copy your Worker URL (e.g. https://wiser-live.yourname.workers.dev)
 *    into js/config.js -> workerProxyUrl
 */
export default {
  async fetch(request) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Content-Type": "application/json; charset=utf-8"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (url.pathname === "/live-news") {
      try {
        // Fetch Transport Dept real-time special traffic news XML
        const tdResp = await fetch("https://resource.data.one.gov.hk/td/tc/specialtrafficnews.xml");
        const xml = await tdResp.text();
        const messages = [...xml.matchAll(/<ChinText>([\s\S]*?)<\/ChinText>/g)].slice(0, 10);

        const features = [];
        for (let i = 0; i < messages.length; i++) {
          const text = messages[i][1].replace(/<!\[CDATA\[|\]\]>|<[^>]+>/g, "").trim();
          if (!text) continue;
          // Quick ALS geocode on first 22 chars of road/location phrase
          const locMatch = text.match(/([\u4e00-\u9fff]{2,8}(?:道|街|路|公路|隧道|大橋|交匯處))/);
          if (!locMatch) continue;
          const loc = locMatch[1];
          const alsResp = await fetch(
            `https://www.als.gov.hk/lookup?q=${encodeURIComponent(loc)}&n=1`,
            { headers: { Accept: "application/json" } }
          );
          if (!alsResp.ok) continue;
          const alsData = await alsResp.json();
          const geo = alsData?.SuggestedAddress?.[0]?.Address?.PremisesAddress?.GeospatialInformation;
          const g = Array.isArray(geo) ? geo[0] : geo;
          if (!g?.Latitude || !g?.Longitude) continue;

          features.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: [Number(g.Longitude), Number(g.Latitude)] },
            properties: {
              id: `live_td_${i}_${loc}`,
              title: text.slice(0, 60) + (text.length > 60 ? "..." : ""),
              summary: text.slice(0, 110),
              category: "traffic",
              department: "運輸署 (TD 實時)",
              location_name: loc,
              source: "運輸署 5分鐘實時",
              url: "https://www.td.gov.hk/tc/special_news/spnews.htm",
              published_at: new Date().toISOString()
            }
          });
        }

        return new Response(JSON.stringify({ type: "FeatureCollection", features }), {
          headers: corsHeaders
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message, features: [] }), {
          status: 500,
          headers: corsHeaders
        });
      }
    }

    return new Response(JSON.stringify({ status: "Wiser HK Live Worker OK" }), {
      headers: corsHeaders
    });
  }
};
