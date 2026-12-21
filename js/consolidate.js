/**
 * Wiser HK — Client-Side Sanitization, Gazetteer Fallback & Multi-Signal Event Consolidation
 * - Drops merchandise/ads/roundups/drills/hearings & non-HK foreign disasters
 * - Reclassifies suicide/self-harm ("珍惜生命", "墮樓" without worker context) from industrial -> other (P3)
 * - Supplies expanded 95+ HK gazetteer fallback when backend geometry is missing
 * - Consolidates multi-outlet reports using canonical URL, topic tag, overlap coefficient,
 *   sub-district + keyword overlap, related categories, and precision-aware spatial proximity
 */
window.WiserConsolidate = (function () {
  const HK_LANDMARKS = {
    "銅鑼灣百德新街": { lat: 22.28045, lon: 114.18525, district: "銅鑼灣" },
    "百德新街": { lat: 22.28045, lon: 114.18525, district: "銅鑼灣" },
    "尖沙咀站": { lat: 22.29742, lon: 114.17220, district: "尖沙咀" },
    "大埔公路沙田嶺段": { lat: 22.35780, lon: 114.16560, district: "沙田" },
    "啟德站": { lat: 22.33134, lon: 114.19990, district: "啟德" },
    "啟德車站廣場": { lat: 22.33134, lon: 114.19990, district: "啟德" },
    "啟德體育園": { lat: 22.32280, lon: 114.19720, district: "啟德" },
    "愛蝶灣": { lat: 22.28238, lon: 114.22856, district: "筲箕灣" },
    "筲箕灣愛賢街及愛禮街": { lat: 22.28238, lon: 114.22856, district: "筲箕灣" },
    "赤柱廣場": { lat: 22.21860, lon: 114.20930, district: "赤柱" },
    "沙田石門大涌橋路": { lat: 22.38790, lon: 114.20840, district: "石門" },
    "大埔頌雅苑": { lat: 22.45960, lon: 114.16690, district: "大埔" },
    "油塘油美苑": { lat: 22.29620, lon: 114.23850, district: "油塘" },
    "葵涌美適工業大廈": { lat: 22.35680, lon: 114.12920, district: "葵涌" },
    "中環站": { lat: 22.28193, lon: 114.15813, district: "中環" },
    "金鐘站": { lat: 22.27898, lon: 114.16469, district: "金鐘" },
    "旺角站": { lat: 22.31926, lon: 114.16935, district: "旺角" },
    "旺角朗豪坊": { lat: 22.31823, lon: 114.16866, district: "旺角" },
    "太子站": { lat: 22.32450, lon: 114.16826, district: "太子" },
    "紅隧": { lat: 22.30140, lon: 114.18120, district: "紅磡" },
    "海底隧道": { lat: 22.30140, lon: 114.18120, district: "紅磡" },
    "西隧": { lat: 22.30460, lon: 114.15710, district: "油麻地" },
    "東隧": { lat: 22.29950, lon: 114.23040, district: "油塘" },
    "獅子山隧道": { lat: 22.35680, lon: 114.17820, district: "沙田" },
    "大欖隧道": { lat: 22.41760, lon: 114.06310, district: "元朗" },
    "吐露港公路": { lat: 22.42620, lon: 114.20540, district: "大埔" },
    "屯門公路": { lat: 22.36520, lon: 114.03720, district: "屯門" },
    "呈祥道": { lat: 22.34180, lon: 114.14920, district: "深水埗" },
    "龍翔道": { lat: 22.34260, lon: 114.19040, district: "黃大仙" },
    "觀塘繞道": { lat: 22.31250, lon: 114.21950, district: "觀塘" },
    "東區走廊": { lat: 22.28780, lon: 114.21360, district: "北角" },
    "港珠澳大橋": { lat: 22.31640, lon: 113.95080, district: "機場" },
    "香港國際機場": { lat: 22.30800, lon: 113.91850, district: "機場" },
    "香港科學園": { lat: 22.42600, lon: 114.21160, district: "科學園" },
    "廣華醫院": { lat: 22.31490, lon: 114.17220, district: "油麻地" },
    "瑪麗醫院": { lat: 22.27040, lon: 114.13120, district: "薄扶林" },
    "威爾斯親王醫院": { lat: 22.37970, lon: 114.20160, district: "沙田" },
    "伊利沙伯醫院": { lat: 22.30890, lon: 114.17530, district: "油麻地" },
    "屯門醫院": { lat: 22.40740, lon: 113.97620, district: "屯門" },
    "東區醫院": { lat: 22.26950, lon: 114.23610, district: "柴灣" }
  };

  // 70+ HK districts / new towns (district-centroid precision)
  const HK_DISTRICTS = {
    "中西區": [22.2819, 114.1549], "中環": [22.2819, 114.1581], "金鐘": [22.2790, 114.1647], "上環": [22.2864, 114.1517],
    "西營盤": [22.2860, 114.1422], "堅尼地城": [22.2812, 114.1277], "半山": [22.2782, 114.1502], "山頂": [22.2711, 114.1490],
    "灣仔": [22.2770, 114.1751], "銅鑼灣": [22.2804, 114.1852], "跑馬地": [22.2697, 114.1855], "天后": [22.2827, 114.1917],
    "炮台山": [22.2877, 114.1939], "北角": [22.2910, 114.2008], "鰂魚涌": [22.2879, 114.2098], "太古": [22.2846, 114.2165],
    "西灣河": [22.2821, 114.2225], "筲箕灣": [22.2788, 114.2292], "杏花邨": [22.2768, 114.2398], "柴灣": [22.2643, 114.2367],
    "小西灣": [22.2625, 114.2496], "香港仔": [22.2481, 114.1553], "鴨脷洲": [22.2435, 114.1542], "黃竹坑": [22.2481, 114.1682],
    "薄扶林": [22.2654, 114.1329], "赤柱": [22.2186, 114.2119], "淺水灣": [22.2366, 114.1972],
    "尖沙咀": [22.2974, 114.1722], "西九龍": [22.3046, 114.1615], "佐敦": [22.3049, 114.1717], "油麻地": [22.3129, 114.1710],
    "旺角": [22.3193, 114.1694], "太子": [22.3245, 114.1683], "大角咀": [22.3214, 114.1618], "深水埗": [22.3307, 114.1622],
    "長沙灣": [22.3355, 114.1563], "荔枝角": [22.3372, 114.1483], "美孚": [22.3378, 114.1376], "石硤尾": [22.3320, 114.1684],
    "紅磡": [22.3046, 114.1869], "土瓜灣": [22.3175, 114.1886], "何文田": [22.3156, 114.1802], "九龍塘": [22.3369, 114.1761],
    "九龍城": [22.3282, 114.1916], "啟德": [22.3254, 114.1967], "黃大仙": [22.3420, 114.1937], "鑽石山": [22.3401, 114.2017],
    "慈雲山": [22.3489, 114.2008], "新蒲崗": [22.3357, 114.1973], "樂富": [22.3381, 114.1872], "彩虹": [22.3349, 114.2089],
    "九龍灣": [22.3232, 114.2142], "牛頭角": [22.3155, 114.2190], "觀塘": [22.3121, 114.2264], "秀茂坪": [22.3198, 114.2317],
    "藍田": [22.3068, 114.2333], "油塘": [22.2977, 114.2377], "將軍澳": [22.3075, 114.2598], "坑口": [22.3156, 114.2644],
    "寶琳": [22.3225, 114.2582], "調景嶺": [22.3046, 114.2525], "日出康城": [22.2957, 114.2707], "西貢": [22.3814, 114.2708],
    "清水灣": [22.3247, 114.2943], "荃灣": [22.3707, 114.1178], "深井": [22.3672, 114.0604], "葵涌": [22.3569, 114.1286],
    "葵芳": [22.3569, 114.1277], "青衣": [22.3583, 114.1066], "沙田": [22.3821, 114.1877], "大圍": [22.3729, 114.1786],
    "火炭": [22.3953, 114.1983], "石門": [22.3879, 114.2084], "馬鞍山": [22.4245, 114.2317], "科學園": [22.4260, 114.2116],
    "大埔": [22.4508, 114.1642], "粉嶺": [22.4922, 114.1387], "上水": [22.5011, 114.1277], "古洞": [22.5072, 114.1008],
    "新田": [22.5023, 114.0757], "落馬洲": [22.5150, 114.0715], "元朗": [22.4445, 114.0222], "天水圍": [22.4586, 114.0033],
    "洪水橋": [22.4337, 113.9949], "厦村": [22.4437, 113.9927], "屯門": [22.3908, 113.9770], "掃管笏": [22.3712, 113.9947],
    "東涌": [22.2891, 113.9410], "赤鱲角": [22.3080, 113.9185], "機場": [22.3080, 113.9185], "愉景灣": [22.2974, 114.0170],
    "大嶼山": [22.2614, 113.9461], "長洲": [22.2085, 114.0282], "南丫島": [22.2266, 114.1114]
  };

  const NOISE_RX = /現貨發售|合金車仔|玩具|模型|優惠碼|限時優惠|好人好事合集|懶人包|今日新聞\d+分鐘|(?:火警|消防|疏散|逃生|防火|防汛|救援|應急)[\u4e00-\u9fff]{0,6}演習|防災應急活動|應急教育日|防火應急|火警調查犬|火警偵測系統|專題講座|攤位遊戲|聖誕好去處|賞楓好去處|親子好去處|火災危險警告|十級火警|過熱火警風險|海關發禁售令|公開聆訊|帳目委員會|預言|靈媒|行貨\s*[•・,，]?\s*\d+\s*手|0首|先驗後買|高價收車|保證(?:車輛)?(?:冇|無|沒有)[\u4e00-\u9fff，,、\/]{0,10}水浸|(?:冇|無)撞過[，,\s]*(?:冇|無)水浸/;
  const FOREIGN_RX = /秘魯|東京|日本|台灣|台北|高雄|韓國|首爾|泰國|曼谷|印尼|菲律賓|馬來西亞|新加坡|美國|英國|倫敦|紐約|加拿大|澳洲|俄羅斯|烏克蘭|以色列|四川|華盛頓|彰化|捷運|巡防艦|宜陽號|人民幣|以色利/;
  const SUICIDE_RX = /珍惜生命|防止自殺|求助熱線|撒瑪利亞|生命熱線|輕生|尋短|自殺|燒炭|企圖自殺|企跳|危坐|墮樓/;
  const WORKER_CONTEXT_RX = /地盤|工地|工人|男工|女工|工友|工業意外|工程意外|棚架|吊船|竹棚/;
  const FIRE_FP_STRIP_RX = /爆炸頭|爆炸性|爆炸糖|火警逃生|火警演習|火警調查犬|火警偵測|火警風險|火災危險警告|十級火警/g;
  const FLOOD_FP_STRIP_RX = /(?:熱|溫|冷|冰|鹽|藥|無|冇|未|防)水浸|水浸(?:熱|軟|泡|車)|沒有[\u4e00-\u9fff，,、\/]{0,10}水浸/g;
  const WATER_VALVE_STRIP_RX = /關上水掣|上水掣|關上水喉/g;

  const STOP_BIGRAMS = new Set([
    "香港", "新聞", "今日", "表示", "政府", "發生", "懷疑", "初步", "現場",
    "警方", "消防", "水務", "務署", "渠務", "路政", "處長", "當局", "市民",
    "附近", "對開", "一帶", "進行", "完成", "恢復", "影響", "消息", "報導",
    "報道", "事件", "情況", "目前", "人員", "工程"
  ]);

  const GENERIC_TOPIC_TAGS = new Set(["有片", "車cam直擊", "突發", "快訊", "珍惜生命", "今日新聞", "即時新聞"]);
  const RELATED_CATS = new Set(["water", "flooding", "traffic", "fire", "industrial"]);
  const AREA_INFRA_CATS = new Set(["water", "flooding", "slope", "power", "tree", "industrial", "construction"]);
  const PRIO_RANK = { P1: 1, P2: 2, P3: 3 };

  function hasHKPlaceKeyword(text) {
    if (!text) return false;
    for (const k of Object.keys(HK_LANDMARKS)) if (text.includes(k)) return true;
    for (const k of Object.keys(HK_DISTRICTS)) if (text.includes(k)) return true;
    return false;
  }

  function decodeHtmlEntities(s) {
    let out = String(s || "");
    for (let i = 0; i < 2; i++) {
      out = out
        .replace(/&amp;/gi, "&")
        .replace(/&nbsp;/gi, " ")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, n) => {
          const code = Number(n);
          return code >= 32 && code <= 1114111 ? String.fromCodePoint(code) : " ";
        })
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
          const code = parseInt(h, 16);
          return code >= 32 && code <= 1114111 ? String.fromCodePoint(code) : " ";
        });
    }
    return out;
  }

  function cleanHtmlText(s) {
    return decodeHtmlEntities((s || "").replace(/<!\[CDATA\[|\]\]>/g, ""))
      .replace(/<[^>]*>/g, " ")
      .replace(/<[a-zA-Z!/][^>]*$/, "")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function sanitizeSummary(rawSummary, title) {
    const clean = cleanHtmlText(rawSummary)
      .replace(/(?:記得Follow埋我哋|【立即下載】|最多香港人用的新聞App)[\s\S]*$/i, "")
      .trim();
    const norm = (x) => (x || "").replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
    const sN = norm(clean);
    const tN = norm(coreTitle(title));
    if (sN.length < 6) return "";
    if (tN && (sN === tN || (sN.startsWith(tN) && sN.length - tN.length <= 24))) return "";
    return clean.slice(0, 120);
  }

  function isFalsePositiveCategory(title, summary, category) {
    const raw = `${title || ""} ${summary || ""}`;
    if (category === "fire") {
      const stripped = raw.replace(FIRE_FP_STRIP_RX, "");
      if (!/火警|三級火|二級火|四級火|起火|冒煙|縱火|祝融|爆炸|煤氣洩漏/.test(stripped)) return true;
    } else if (category === "flooding") {
      const stripped = raw.replace(FLOOD_FP_STRIP_RX, "");
      if (!/水浸|渠務署|雨水渠|排水渠|明渠|排洪|淤塞|水深/.test(stripped)) return true;
    }
    return false;
  }

  function isNoiseOrForeign(title, summary) {
    const t = `${title || ""} ${summary || ""}`;
    if (NOISE_RX.test(t)) return true;
    if (FOREIGN_RX.test(t) && !hasHKPlaceKeyword(t)) return true;
    return false;
  }

  function normalizeCategory(props) {
    const p = { ...(props || {}) };
    const text = `${p.title || ""} ${p.summary || ""}`;
    if (SUICIDE_RX.test(text) && !WORKER_CONTEXT_RX.test(text)) {
      p.category = "other";
      p.department = "警務處 / 救護";
      p.priority = "P3";
    }
    if (!p.priority) {
      if (["water", "flooding", "slope", "industrial", "fire"].includes(p.category)) p.priority = "P1";
      else if (["power", "tree", "traffic"].includes(p.category)) p.priority = "P2";
      else p.priority = "P3";
    }
    return p;
  }

  function findGazetteerMatch(rawText) {
    const text = (rawText || "").replace(WATER_VALVE_STRIP_RX, "");
    if (!text) return null;
    let bestLm = "";
    for (const k of Object.keys(HK_LANDMARKS)) {
      if (text.includes(k) && k.length > bestLm.length) bestLm = k;
    }
    if (bestLm) {
      const lm = HK_LANDMARKS[bestLm];
      return { name: bestLm, lat: lm.lat, lon: lm.lon, precision: "exact", district: lm.district };
    }
    let bestDist = "";
    for (const k of Object.keys(HK_DISTRICTS)) {
      if (text.includes(k) && k.length > bestDist.length) bestDist = k;
    }
    if (bestDist) {
      const c = HK_DISTRICTS[bestDist];
      return { name: bestDist, lat: c[0], lon: c[1], precision: "district", district: bestDist };
    }
    return null;
  }

  function detectSubDistrict(f) {
    const p = f.properties || {};
    const hay = `${p.location_name || ""} ${p.title || ""}`.replace(WATER_VALVE_STRIP_RX, "");
    let best = "";
    for (const k of Object.keys(HK_DISTRICTS)) {
      if (hay.includes(k) && k.length > best.length) best = k;
    }
    if (!best) {
      for (const k of Object.keys(HK_LANDMARKS)) {
        if (hay.includes(k)) return HK_LANDMARKS[k].district || "";
      }
    }
    return best;
  }

  function canonicalUrl(u) {
    if (!u) return "";
    try {
      const url = new URL(u);
      const newsId = url.searchParams.get("newsId");
      url.search = newsId ? `?newsId=${newsId}` : "";
      url.hash = "";
      return url.toString().replace(/\/+$/, "");
    } catch {
      return String(u).split("#")[0].replace(/\/+$/, "");
    }
  }

  function coreTitle(t) {
    let s = (t || "").trim();
    s = s.replace(/\s*[-｜|︱—]\s*(香港01|HK01|on\.cc東網|東網|TVB|無綫新聞|Now\s*新聞|明報|星島頭條|星島|香港電台\S*|RTHK|Yahoo\S*|東周刊|有線新聞|dotdotnews|metrohk\S*|www\.\S+).*$/i, "");
    s = s.replace(/^(?:有片|車cam直擊|突發|快訊|珍惜生命)\s*[｜|︱：:]\s*/i, "");
    return s.trim();
  }

  function topicTag(t) {
    const clean = (t || "").trim();
    const m = clean.match(/^([\u4e00-\u9fffA-Za-z0-9]{4,12})\s*[｜︱]/);
    if (!m) return "";
    const tag = m[1];
    if (GENERIC_TOPIC_TAGS.has(tag) || /^今日新聞\d+分鐘/.test(tag)) return "";
    return tag;
  }

  function meaningfulBigrams(t) {
    const clean = coreTitle(t).replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "");
    const set = new Set();
    for (let i = 0; i < clean.length - 1; i++) {
      const bg = clean.slice(i, i + 2);
      if (!STOP_BIGRAMS.has(bg)) set.add(bg);
    }
    return set;
  }

  function overlapCoeff(b1, b2, excludeSet) {
    let s1 = 0, s2 = 0, inter = 0;
    for (const k of b1) if (!excludeSet || !excludeSet.has(k)) s1++;
    for (const k of b2) if (!excludeSet || !excludeSet.has(k)) s2++;
    const minSz = Math.min(s1, s2);
    if (minSz < 2) return { coeff: 0, shared: 0, minSz };
    for (const k of b1) {
      if (excludeSet && excludeSet.has(k)) continue;
      if (b2.has(k)) inter++;
    }
    return { coeff: inter / minSz, shared: inter, minSz };
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const rad = (d) => (d * Math.PI) / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
      Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function hoursApart(iso1, iso2) {
    const d1 = Date.parse(iso1 || "");
    const d2 = Date.parse(iso2 || "");
    if (isNaN(d1) || isNaN(d2)) return 0;
    return Math.abs(d1 - d2) / 36e5;
  }

  function cloneWithEnrichment(feat) {
    const props = normalizeCategory(feat.properties);
    props.title = cleanHtmlText(props.title);
    props.summary = sanitizeSummary(props.summary, props.title);
    let geom = feat.geometry && Array.isArray(feat.geometry.coordinates) && feat.geometry.coordinates.length >= 2
      ? { type: "Point", coordinates: [Number(feat.geometry.coordinates[0]), Number(feat.geometry.coordinates[1])] }
      : null;

    if (props.location_name === "上水" && !`${props.title} ${props.summary}`.replace(WATER_VALVE_STRIP_RX, "").includes("上水")) {
      geom = null;
      props.location_name = "";
      props.has_location = false;
      props.loc_precision = null;
    }

    if (geom && !props.loc_precision) {
      const locN = (props.location_name || "").trim();
      props.loc_precision = locN && HK_DISTRICTS[locN] ? "district" : "exact";
    }

    // Gazetteer fallback when geometry is missing
    if (!geom) {
      const gm = findGazetteerMatch(`${props.location_name || ""} ${props.title || ""} ${props.summary || ""}`);
      if (gm) {
        geom = { type: "Point", coordinates: [gm.lon, gm.lat] };
        props.location_name = props.location_name || gm.name;
        props.has_location = true;
        props.loc_precision = gm.precision;
        if (window.HK80 && (!props.hk80_northing || !props.hk80_easting)) {
          const hk = window.HK80.wgs84ToHk80(gm.lat, gm.lon);
          props.hk80_northing = hk.northing;
          props.hk80_easting = hk.easting;
        }
      }
    }

    const baseReports = Array.isArray(props.reports) && props.reports.length > 0
      ? props.reports.map((r) => ({ ...r }))
      : [{
          source: props.source || "新聞",
          title: props.title || "",
          url: props.url || "",
          published_at: props.published_at || "",
          tier: props.source_tier || "media"
        }];
    props.reports = baseReports;
    props.report_count = baseReports.length;

    return { type: "Feature", geometry: geom, properties: props };
  }

  function shouldMerge(a, b) {
    const ap = a.properties, bp = b.properties;
    if (hoursApart(ap.published_at, bp.published_at) > 18) return false;

    // 1. Canonical URL or coreTitle exact match
    const ua = canonicalUrl(ap.url), ub = canonicalUrl(bp.url);
    if (ua && ub && ua === ub) return true;
    const ca = coreTitle(ap.title), cb = coreTitle(bp.title);
    if (ca && cb && ca === cb) return true;

    // 2. Same explicit topicTag (e.g., 啟德綠色集運, 筲箕灣爆水管)
    const ta = topicTag(ap.title), tb = topicTag(bp.title);
    if (ta && tb && ta === tb) return true;

    const ba = meaningfulBigrams(ap.title);
    const bb = meaningfulBigrams(bp.title);
    const ov = overlapCoeff(ba, bb, null);
    const sameCat = ap.category === bp.category;

    // 3. Same category & overlapCoeff >= 0.36 (>= 3 shared bigrams)
    if (sameCat && ov.shared >= 3 && ov.coeff >= 0.36) return true;

    // 4. Same category & shared HK sub-district + >= 2 non-district shared bigrams & coeff >= 0.24
    const da = detectSubDistrict(a), db = detectSubDistrict(b);
    if (sameCat && da && db && da === db) {
      const distBigrams = meaningfulBigrams(da);
      const ovNoDist = overlapCoeff(ba, bb, distBigrams);
      if (ovNoDist.shared >= 2 && ovNoDist.coeff >= 0.24) return true;
    }

    // 5. Related emergency categories & strong title overlap
    if (RELATED_CATS.has(ap.category) && RELATED_CATS.has(bp.category) && ov.shared >= 4 && ov.coeff >= 0.48) {
      return true;
    }

    // 6. Spatial merge within 8 hours
    if (sameCat && a.geometry && b.geometry && hoursApart(ap.published_at, bp.published_at) <= 8) {
      const d = haversineM(
        a.geometry.coordinates[1], a.geometry.coordinates[0],
        b.geometry.coordinates[1], b.geometry.coordinates[0]
      );
      const aExact = ap.loc_precision !== "district";
      const bExact = bp.loc_precision !== "district";

      if (aExact && bExact && d <= 380) {
        if ((ap.category === "traffic" || ap.category === "other") && ov.coeff < 0.22) {
          return false;
        }
        return true;
      }

      if (aExact !== bExact && da && db && da === db && d <= 1400 && AREA_INFRA_CATS.has(ap.category)) {
        return true;
      }
    }

    return false;
  }

  function mergeInto(target, incoming) {
    const tp = target.properties;
    const ip = incoming.properties;

    // Merge reports deduplicated by canonical URL & source
    const reports = [...(tp.reports || [])];
    for (const r of ip.reports || []) {
      const rUrl = canonicalUrl(r.url);
      const dup = reports.some(
        (x) => (rUrl && canonicalUrl(x.url) === rUrl) || (x.source === r.source && coreTitle(x.title) === coreTitle(r.title))
      );
      if (!dup) reports.push(r);
    }
    tp.reports = reports;
    tp.report_count = reports.length;
    tp.sources_list = Array.from(new Set(reports.map((r) => r.source)));

    if (reports.some((r) => r.tier === "media")) tp.source_tier = "media";
    if (reports.some((r) => r.tier === "social" || r.tier === "manual")) tp.has_social = true;

    // Precision-aware geometry & location winner
    const tExact = tp.loc_precision !== "district";
    const iExact = ip.loc_precision !== "district";
    const incomingBetterGeom =
      (!target.geometry && incoming.geometry) ||
      (incoming.geometry && !tExact && iExact) ||
      (incoming.geometry && tExact === iExact && (ip.location_name || "").length > (tp.location_name || "").length);

    if (incomingBetterGeom) {
      target.geometry = incoming.geometry;
      tp.location_name = ip.location_name || tp.location_name;
      tp.has_location = true;
      tp.loc_precision = ip.loc_precision;
      if (ip.hk80_northing) tp.hk80_northing = ip.hk80_northing;
      if (ip.hk80_easting) tp.hk80_easting = ip.hk80_easting;
      if (ip.nearest_lamppost && !tp.nearest_lamppost) tp.nearest_lamppost = ip.nearest_lamppost;
    }

    // Highest severity priority (unless reclassified to other suicide)
    if (tp.category !== "other" && ip.category !== "other") {
      if ((PRIO_RANK[ip.priority] || 3) < (PRIO_RANK[tp.priority] || 3)) {
        tp.priority = ip.priority;
      }
    }

    // Keep latest published_at so active stories stay in 2h / 24h windows
    if (Date.parse(ip.published_at || "") > Date.parse(tp.published_at || "")) {
      tp.published_at = ip.published_at;
    }

    // Prefer crisp non-truncated summary if target summary is empty
    if ((!tp.summary || tp.summary === tp.title) && ip.summary && ip.summary !== ip.title) {
      tp.summary = ip.summary;
    }
  }

  function consolidateFeatures(features) {
    if (!Array.isArray(features)) return [];

    // 1. Sanitize HTML, filter noise/foreign/false-positive categories, normalize suicide & enrich coords
    const cleaned = [];
    for (const f of features) {
      if (!f || !f.properties) continue;
      const cleanT = cleanHtmlText(f.properties.title);
      const cleanS = sanitizeSummary(f.properties.summary, cleanT);
      if (isNoiseOrForeign(cleanT, cleanS)) continue;
      if (isFalsePositiveCategory(cleanT, cleanS, f.properties.category)) continue;
      cleaned.push(cloneWithEnrichment(f));
    }

    // Sort newest first & exact-precision first so best anchor tends to initialize cluster
    cleaned.sort((a, b) => {
      const ta = Date.parse(a.properties.published_at || "") || 0;
      const tb = Date.parse(b.properties.published_at || "") || 0;
      return tb - ta;
    });

    // 2. Greedy multi-signal consolidation
    const consolidated = [];
    for (const feat of cleaned) {
      let matched = null;
      for (const existing of consolidated) {
        if (shouldMerge(existing, feat)) {
          matched = existing;
          break;
        }
      }
      if (matched) {
        mergeInto(matched, feat);
      } else {
        consolidated.push(feat);
      }
    }

    return consolidated;
  }

  return {
    cleanHtmlText,
    sanitizeSummary,
    isNoiseOrForeign,
    isFalsePositiveCategory,
    normalizeCategory,
    findGazetteerMatch,
    consolidateFeatures
  };
})();
