/**
 * Wiser HK — Bloomberg-Grade Real-Time Edge Engine (Cloudflare Workers + KV + Cron)
 *
 * Capabilities:
 * - Parallel Fan-Out (Promise.allSettled): scrapes all major HK media & gov feeds simultaneously in ~1.5-2.5s
 * - Scheduled Cron Trigger (every 3 minutes): continuous 24/7 ingestion at HK edge
 * - Instant On-Demand Scrape (GET/POST /api/scrape-now): triggers live scrape directly from Wiser web app in ~3s (NO GitHub redirect!)
 * - Noise/Foreign Filtering & Suicide-to-Other Reclassification
 * - Gemini 2.5 Flash Turbo Extraction (optional GEMINI_API_KEY secret)
 * - 3-Layer Smart HK Geocoder (Landmark dict + District Fence + LandsD ALS Top-5 with Accept: application/json)
 * - Multi-Signal Cross-Media Event Consolidation & Self-Healing KV Cleanup
 * - Optional Outbound Telegram P1 Alert (set TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID secrets)
 *
 * Required Cloudflare Bindings (Free Tier, no credit card):
 * - KV Namespace Binding: WISER_KV
 * - Cron Trigger: every 3 minutes (set in Cloudflare Triggers UI)
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json; charset=utf-8"
};

// Built-in verified HK landmarks, MTR stations, tunnels, hospitals & highways (exact coordinates)
const LANDMARK_DICT = {
  "銅鑼灣百德新街": { lat: 22.28045, lon: 114.18525, hk80_northing: 815730, hk80_easting: 837133, district: "銅鑼灣" },
  "百德新街": { lat: 22.28045, lon: 114.18525, hk80_northing: 815730, hk80_easting: 837133, district: "銅鑼灣" },
  "尖沙咀站": { lat: 22.29742, lon: 114.17220, hk80_northing: 817609, hk80_easting: 835786, district: "尖沙咀" },
  "大埔公路沙田嶺段": { lat: 22.35780, lon: 114.16560, hk80_northing: 824295, hk80_easting: 835105, district: "沙田" },
  "啟德站": { lat: 22.33134, lon: 114.19990, hk80_northing: 821366, hk80_easting: 838640, district: "啟德" },
  "啟德車站廣場": { lat: 22.33134, lon: 114.19990, hk80_northing: 821366, hk80_easting: 838640, district: "啟德" },
  "啟德體育園": { lat: 22.32280, lon: 114.19720, hk80_northing: 820420, hk80_easting: 838362, district: "啟德" },
  "愛蝶灣": { lat: 22.28238, lon: 114.22856, hk80_northing: 815945, hk80_easting: 841595, district: "筲箕灣" },
  "筲箕灣愛賢街及愛禮街": { lat: 22.28238, lon: 114.22856, hk80_northing: 815945, hk80_easting: 841595, district: "筲箕灣" },
  "赤柱廣場": { lat: 22.21860, lon: 114.20930, hk80_northing: 808882, hk80_easting: 839611, district: "赤柱" },
  "沙田石門大涌橋路": { lat: 22.38790, lon: 114.20840, hk80_northing: 827629, hk80_easting: 839514, district: "石門" },
  "大埔頌雅苑": { lat: 22.45960, lon: 114.16690, hk80_northing: 835568, hk80_easting: 835238, district: "大埔" },
  "油塘油美苑": { lat: 22.29620, lon: 114.23850, hk80_northing: 817476, hk80_easting: 842619, district: "油塘" },
  "葵涌美適工業大廈": { lat: 22.35680, lon: 114.12920, hk80_northing: 824186, hk80_easting: 831356, district: "葵涌" },
  "中環站": { lat: 22.28193, lon: 114.15813, hk80_northing: 815894, hk80_easting: 834337, district: "中環" },
  "金鐘站": { lat: 22.27898, lon: 114.16469, hk80_northing: 815567, hk80_easting: 835013, district: "金鐘" },
  "旺角站": { lat: 22.31926, lon: 114.16935, hk80_northing: 820028, hk80_easting: 835493, district: "旺角" },
  "旺角朗豪坊": { lat: 22.31823, lon: 114.16866, hk80_northing: 819914, hk80_easting: 835422, district: "旺角" },
  "太子站": { lat: 22.32450, lon: 114.16826, hk80_northing: 820608, hk80_easting: 835380, district: "太子" },
  "紅隧": { lat: 22.30140, lon: 114.18120, hk80_northing: 818050, hk80_easting: 836714, district: "紅磡" },
  "海底隧道": { lat: 22.30140, lon: 114.18120, hk80_northing: 818050, hk80_easting: 836714, district: "紅磡" },
  "西隧": { lat: 22.30460, lon: 114.15710, hk80_northing: 818404, hk80_easting: 834230, district: "油麻地" },
  "東隧": { lat: 22.29950, lon: 114.23040, hk80_northing: 817841, hk80_easting: 841787, district: "油塘" },
  "獅子山隧道": { lat: 22.35680, lon: 114.17820, hk80_northing: 824184, hk80_easting: 836404, district: "沙田" },
  "大欖隧道": { lat: 22.41760, lon: 114.06310, hk80_northing: 830916, hk80_easting: 824546, district: "元朗" },
  "吐露港公路": { lat: 22.42620, lon: 114.20540, hk80_northing: 831870, hk80_easting: 839203, district: "大埔" },
  "屯門公路": { lat: 22.36520, lon: 114.03720, hk80_northing: 825115, hk80_easting: 821877, district: "屯門" },
  "呈祥道": { lat: 22.34180, lon: 114.14920, hk80_northing: 822523, hk80_easting: 833416, district: "深水埗" },
  "龍翔道": { lat: 22.34260, lon: 114.19040, hk80_northing: 822612, hk80_easting: 837661, district: "黃大仙" },
  "觀塘繞道": { lat: 22.31250, lon: 114.21950, hk80_northing: 819279, hk80_easting: 840661, district: "觀塘" },
  "東區走廊": { lat: 22.28780, lon: 114.21360, hk80_northing: 816544, hk80_easting: 840053, district: "北角" },
  "港珠澳大橋": { lat: 22.31640, lon: 113.95080, hk80_northing: 819718, hk80_easting: 812976, district: "機場" },
  "香港國際機場": { lat: 22.30800, lon: 113.91850, hk80_northing: 818794, hk80_easting: 809647, district: "機場" },
  "香港科學園": { lat: 22.42600, lon: 114.21160, hk80_northing: 831848, hk80_easting: 839842, district: "科學園" },
  "廣華醫院": { lat: 22.31490, lon: 114.17220, hk80_northing: 819545, hk80_easting: 835787, district: "油麻地" },
  "瑪麗醫院": { lat: 22.27040, lon: 114.13120, hk80_northing: 814618, hk80_easting: 831561, district: "薄扶林" },
  "威爾斯親王醫院": { lat: 22.37970, lon: 114.20160, hk80_northing: 826720, hk80_easting: 838814, district: "沙田" },
  "伊利沙伯醫院": { lat: 22.30890, lon: 114.17530, hk80_northing: 818881, hk80_easting: 836106, district: "油麻地" },
  "屯門醫院": { lat: 22.40740, lon: 113.97620, hk80_northing: 829789, hk80_easting: 815596, district: "屯門" },
  "東區醫院": { lat: 22.26950, lon: 114.23610, hk80_northing: 814519, hk80_easting: 842373, district: "柴灣" }
};

// Expanded 70+ HK sub-districts & new towns (district centroids)
const DISTRICT_CENTROIDS = {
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

const CATEGORY_RULES = [
  ["water", "水務署 (WSD)", "P1", /爆水管|爆喉|食水管|鹹水管|水管爆裂|暫停食水|爆鹹水|爆食水/],
  ["flooding", "渠務署 (DSD)", "P1", /嚴重水浸|水浸|渠務署|雨水渠|排水渠|明渠|排洪|水深/],
  ["slope", "土木工程拓展署 (CEDD)", "P1", /山泥傾瀉|塌山泥|斜坡倒塌|擋土牆|落石|斜坡/],
  ["industrial", "勞工處 / 屋宇署", "P1", /工業意外|工程意外|地盤意外|奪命工傷|致命工傷|工傷|工人墮|男工墮|女工墮|工友墮|墮棚|塌棚|裝修工|工人被壓|工人觸電|天秤倒塌|密閉空間/],
  ["fire", "消防處 (FSD)", "P1", /三級火|二級火|四級火|火警|棚架起火|棚網起火|起火|爆炸|煤氣洩漏/],
  ["power", "機電工程署 / 電力公司", "P2", /停電|電力故障|電壓驟降|電纜故障|變電站/],
  ["tree", "康文署 / 路政署", "P2", /塌樹|大樹倒塌|樹枝塌下/],
  ["traffic", "運輸署 (TD)", "P2", /全線封閉|路陷|地陷|封路|交通意外|相撞|翻側|直撼|交通受阻/],
  ["construction", "發展局 / 路政署 / 運流局", "P3", /集體運輸|綠色集運|綠色運輸|智軌|大型工程|基建工程|渠務工程|水務工程|隧道工程|北環綫|東九龍綫|填海|北部都會區|地盤|工程車|幹線/]
];

const DISTRICT_KEYS_DESC = Object.keys(DISTRICT_CENTROIDS).sort((a, b) => b.length - a.length);
const LANDMARK_KEYS_DESC = Object.keys(LANDMARK_DICT).sort((a, b) => b.length - a.length);
const HK_PLACE_RX = new RegExp(
  "((?:" +
    DISTRICT_KEYS_DESC.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") +
    ")(?:[\\u4e00-\\u9fff0-9]{0,12}(?:道|街|路|邨|苑|灣|廣場|中心|大廈|站|隧道|大橋|公路|交匯處|天橋|斜坡|公園|工業大廈|工廈|商場|花園))?)",
  "g"
);
const STANDALONE_PLACE_RX = /([\u4e00-\u9fff]{2,7}(?:街|道|路|邨|苑|花園|廣場|工業大廈|工廈|商場|大廈|醫院|碼頭|交匯處|天橋)(?:\d+號)?)/g;
const NON_PLACE_PREFIX_RX = /知道|報道|消息|街道|道路|一路|網路|電路|思路|心路|公眾|安全|立法|政府|工程|消防|警方|管理局|私家車|電單車|貨車|巴士|小巴|地鐵|港鐵|鐵路|行人|行車|馬路|車道|管道|渠道|明渠|污水|食水|鹹水|大樓|大堂|居民|市民|新聞/;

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

function cleanHtml(s) {
  return decodeHtmlEntities((s || "").replace(/<!\[CDATA\[|\]\]>/g, ""))
    .replace(/<[^>]*>/g, " ")
    .replace(/<[a-zA-Z!/][^>]*$/, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeSummary(rawSummary, title) {
  let clean = cleanHtml(rawSummary)
    .replace(/(?:記得Follow埋我哋|【立即下載】|最多香港人用的新聞App)[\s\S]*$/i, "")
    .trim();
  const norm = (x) => (x || "").replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
  const sN = norm(clean);
  const tN = norm(coreTitle(title));
  if (sN.length < 6) return "";
  if (tN && (sN === tN || (sN.startsWith(tN) && sN.length - tN.length <= 24))) return "";
  return clean.slice(0, 120);
}

function hashId(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function hasHKPlaceKeyword(text) {
  if (!text) return false;
  for (const k of LANDMARK_KEYS_DESC) if (text.includes(k)) return true;
  for (const k of DISTRICT_KEYS_DESC) if (text.includes(k)) return true;
  return false;
}

function isNoiseOrForeign(title, desc) {
  const t = `${title || ""} ${desc || ""}`;
  if (NOISE_RX.test(t)) return true;
  if (FOREIGN_RX.test(t) && !hasHKPlaceKeyword(t)) return true;
  return false;
}

function classifyRule(text) {
  if (SUICIDE_RX.test(text) && !WORKER_CONTEXT_RX.test(text)) {
    return { category: "other", department: "警務處 / 救護", priority: "P3" };
  }
  const stripped = (text || "").replace(FIRE_FP_STRIP_RX, "").replace(FLOOD_FP_STRIP_RX, "");
  for (const [cat, dept, prio, rx] of CATEGORY_RULES) {
    if (cat === "fire" || cat === "flooding") {
      if (rx.test(stripped)) return { category: cat, department: dept, priority: prio };
    } else if (rx.test(text)) {
      return { category: cat, department: dept, priority: prio };
    }
  }
  return null;
}

function normalizeEventProps(props) {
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

function extractBestHKLocation(title, desc) {
  const extractFromText = (rawTxt) => {
    const txt = (rawTxt || "").replace(WATER_VALVE_STRIP_RX, "");
    if (!txt) return "";
    // 1. Exact known landmark
    for (const k of LANDMARK_KEYS_DESC) {
      if (txt.includes(k)) return k;
    }
    // 2. District + street/estate
    const m1 = [...txt.matchAll(HK_PLACE_RX)].map((m) => m[1]);
    if (m1.length) {
      const longest = m1.sort((a, b) => b.length - a.length)[0];
      if (!DISTRICT_CENTROIDS[longest]) return longest;
    }
    // 3. Standalone street/estate/building
    const m2 = [...txt.matchAll(STANDALONE_PLACE_RX)]
      .map((m) => m[1])
      .filter((s) => !NON_PLACE_PREFIX_RX.test(s));
    if (m2.length) return m2.sort((a, b) => b.length - a.length)[0];
    // 4. Bare district name
    if (m1.length) return m1[0];
    return "";
  };

  const titleLoc = extractFromText(title);
  if (titleLoc && !DISTRICT_CENTROIDS[titleLoc]) return titleLoc;

  const descLoc = extractFromText(desc);
  if (titleLoc) {
    // Only upgrade bare district from title if desc gives a street/estate inside the same district
    if (descLoc && descLoc.includes(titleLoc) && descLoc.length > titleLoc.length) return descLoc;
    return titleLoc;
  }
  return descLoc;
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
  const m = (t || "").trim().match(/^([\u4e00-\u9fffA-Za-z0-9]{4,12})\s*[｜︱]/);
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
  if (minSz < 2) return { coeff: 0, shared: 0 };
  for (const k of b1) {
    if (excludeSet && excludeSet.has(k)) continue;
    if (b2.has(k)) inter++;
  }
  return { coeff: inter / minSz, shared: inter };
}

function detectSubDistrict(feat) {
  const p = feat.properties || {};
  const hay = `${p.location_name || ""} ${p.title || ""}`;
  for (const k of DISTRICT_KEYS_DESC) {
    if (hay.includes(k)) return k;
  }
  for (const k of LANDMARK_KEYS_DESC) {
    if (hay.includes(k)) return LANDMARK_DICT[k].district || "";
  }
  return "";
}

function parseRssXml(xml, source, tier = "media", limit = 25) {
  const out = [];
  const items = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const raw of items.slice(0, limit)) {
    const title = cleanHtml((raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    const link = cleanHtml((raw.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1]);
    const desc = cleanHtml((raw.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || [])[1]);
    const pubRaw = cleanHtml((raw.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1]);
    let pubIso = new Date().toISOString();
    if (pubRaw) {
      const d = new Date(pubRaw);
      if (!isNaN(d.getTime())) pubIso = d.toISOString();
    }
    if (title && link) {
      out.push({ id: hashId(`${source}|${title}|${link}`), title, desc: desc.slice(0, 320), url: link, source, tier, published_at: pubIso });
    }
  }
  return out;
}

async function safeFetch(url, timeoutMs = 4500, extraHeaders = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { headers: { "User-Agent": UA, ...extraHeaders }, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/* ==================== PARALLEL FAN-OUT SCRAPERS (~1.5s TOTAL!) ==================== */
async function collectParallelFeeds() {
  const tasks = [
    safeFetch("https://web-data.api.hk01.com/v2/feed/category/6?offset=0&limit=25").then(async (r) => {
      const j = await r.json();
      return (j.items || []).map((x) => x.data).filter((d) => d?.title && d?.canonicalUrl).map((d) => ({
        id: hashId(`HK01|${d.canonicalUrl}`),
        title: d.title,
        desc: (d.description || "").slice(0, 320),
        url: d.canonicalUrl,
        source: "HK01 香港01",
        tier: "media",
        published_at: d.publishTime ? new Date(d.publishTime * 1000).toISOString() : new Date().toISOString()
      }));
    }),
    safeFetch("https://web-data.api.hk01.com/v2/feed/category/2?offset=0&limit=25").then(async (r) => {
      const j = await r.json();
      return (j.items || []).map((x) => x.data).filter((d) => d?.title && d?.canonicalUrl).map((d) => ({
        id: hashId(`HK01|${d.canonicalUrl}`),
        title: d.title,
        desc: (d.description || "").slice(0, 320),
        url: d.canonicalUrl,
        source: "HK01 香港01",
        tier: "media",
        published_at: d.publishTime ? new Date(d.publishTime * 1000).toISOString() : new Date().toISOString()
      }));
    }),
    safeFetch("https://newsapi1.now.com/pccw-news-api/api/getNewsListv2?category=119&pageNo=1&pageSize=25").then(async (r) => {
      const rows = await r.json();
      return (Array.isArray(rows) ? rows : []).filter((x) => x?.title && x?.newsId).map((x) => ({
        id: hashId(`Now|${x.newsId}`),
        title: x.title,
        desc: cleanHtml(x.summary || "").slice(0, 320),
        url: `https://news.now.com/home/local/player?newsId=${x.newsId}`,
        source: "Now 新聞",
        tier: "media",
        published_at: x.publishDate > 1e11 ? new Date(x.publishDate).toISOString() : new Date().toISOString()
      }));
    }),
    safeFetch("https://rthk.hk/rthk/news/rss/c_expressnews_clocal.xml").then(async (r) => parseRssXml(await r.text(), "RTHK 本地新聞", "media", 25)),
    safeFetch("https://www.info.gov.hk/gia/rss/general_zh.xml").then(async (r) => parseRssXml(await r.text(), "政府新聞公報", "media", 25)),
    safeFetch("https://resource.data.one.gov.hk/td/tc/specialtrafficnews.xml").then(async (r) => {
      const xml = await r.text();
      const msgs = [...xml.matchAll(/<ChinText>([\s\S]*?)<\/ChinText>/gi)].slice(0, 15);
      return msgs.map((m) => {
        const txt = cleanHtml(m[1]);
        return {
          id: hashId(`TD|${txt.slice(0, 50)}`),
          title: txt.slice(0, 62) + (txt.length > 62 ? "..." : ""),
          desc: txt.slice(0, 320),
          url: "https://www.td.gov.hk/tc/special_news/spnews.htm",
          source: "運輸署實時交通",
          tier: "media",
          published_at: new Date().toISOString()
        };
      });
    }),
    safeFetch("https://news.mingpao.com/rss/ins/s00001.xml").then(async (r) => parseRssXml(await r.text(), "明報即時新聞", "media", 25)),
    safeFetch("https://hk.news.yahoo.com/rss/hong-kong").then(async (r) => parseRssXml(await r.text(), "Yahoo 香港新聞", "media", 25)),
    safeFetch("https://hk.on.cc/hk/news/index.html").then(async (r) => {
      const html = await r.text();
      const out = [];
      const seen = new Set();
      for (const m of html.matchAll(/href="(\/hk\/bkn\/cnt\/news\/[^"]+\.html)"[\s\S]{0,420}?<span[^>]*>([^<]{5,90})<\/span>/g)) {
        if (seen.has(m[1])) continue;
        seen.add(m[1]);
        const title = cleanHtml(m[2]);
        out.push({ id: hashId(`oncc|${m[1]}`), title, desc: "", url: `https://hk.on.cc${m[1]}`, source: "on.cc 東網", tier: "media", published_at: new Date().toISOString() });
      }
      return out;
    }),
    safeFetch(
      "https://news.google.com/rss/search?q=" +
        encodeURIComponent("香港 (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 工業意外 OR 地盤意外 OR 綠色集運) when:1d") +
        "&hl=zh-HK&gl=HK&ceid=HK:zh-Hant"
    ).then(async (r) => parseRssXml(await r.text(), "香港即時新聞", "media", 25)),
    safeFetch(
      "https://news.google.com/rss/search?q=" +
        encodeURIComponent("(site:lihkg.com OR site:facebook.com OR site:instagram.com OR site:threads.net) 香港 (爆水管 OR 水浸 OR 山泥傾瀉 OR 封路 OR 火警 OR 工業意外) when:1d") +
        "&hl=zh-HK&gl=HK&ceid=HK:zh-Hant"
    ).then(async (r) => parseRssXml(await r.text(), "社交報料", "social", 15))
  ];

  const settled = await Promise.allSettled(tasks);
  const items = [];
  for (const s of settled) {
    if (s.status === "fulfilled" && Array.isArray(s.value)) {
      items.push(...s.value);
    }
  }
  return items;
}

/* ==================== GEMINI 2.5 FLASH TURBO EXTRACTION ==================== */
async function extractWithGeminiFlash(items, apiKey) {
  if (!apiKey || !items.length) return {};
  const batch = items.slice(0, 18).map((it) => ({
    id: it.id,
    title: it.title,
    desc: it.desc.slice(0, 180),
    source: it.source
  }));

  const prompt =
    "你是 Bloomberg 級香港工程與基建突發快訊編輯。請篩選與「爆水管、水浸、山泥傾瀉、工業/工程意外、火警、停電、塌樹、封路/交通意外、大型基建」有關的真實香港事件（剔除廣告、玩具模型、火警演習、銀行財經、外地新聞）。\n" +
    '回傳合法 JSON Array：[{"id":"...","relevant":true,"priority":"P1|P2|P3","category":"water|flooding|slope|industrial|fire|power|tree|traffic|construction|other","department":"部門","location_name":"最精準香港街道/屋邨/地標(無則空字串)","summary":"25字內電報式繁中摘要"}]\n' +
    "規則：1) 住宅墮樓/輕生/「珍惜生命」新聞（非地盤工人）必須歸類 category='other' 及 priority='P3'；2) 爆水管/嚴重水浸/山泥傾瀉/地盤致命工傷/三級火 = P1；3) 封路/停電/塌樹/一般火警 = P2；4) 大型基建/招標 = P3。\n\n" +
    JSON.stringify(batch);

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 }
        })
      }
    );
    if (!resp.ok) return {};
    const j = await resp.json();
    const txt = j?.candidates?.[0]?.content?.parts?.[0]?.text;
    const arr = JSON.parse(txt || "[]");
    const map = {};
    for (const row of arr) {
      if (row && row.id && row.relevant) map[row.id] = row;
    }
    return map;
  } catch {
    return {};
  }
}

/* ==================== 3-LAYER SMART HK GEOCODER (WITH ALS JSON HEADER) ==================== */
async function geocodeSmartHK(locName, fullText) {
  const cleanFull = (fullText || "").replace(WATER_VALVE_STRIP_RX, "");
  const cleanLoc = (locName || "").replace(WATER_VALVE_STRIP_RX, "").trim();
  // Layer 1: Built-in verified landmark dictionary (exact precision)
  for (const k of LANDMARK_KEYS_DESC) {
    if ((cleanLoc && cleanLoc.includes(k)) || (cleanFull && cleanFull.includes(k))) {
      return { ...LANDMARK_DICT[k], resolvedName: cleanLoc || k, precision: "exact" };
    }
  }

  if (!cleanLoc) return null;

  // Layer 2: District Fence (check locName first, then fullText)
  let expCenter = null;
  for (const dk of DISTRICT_KEYS_DESC) {
    if (cleanLoc.includes(dk)) { expCenter = DISTRICT_CENTROIDS[dk]; break; }
  }
  if (!expCenter) {
    for (const dk of DISTRICT_KEYS_DESC) {
      if (cleanFull && cleanFull.includes(dk)) { expCenter = DISTRICT_CENTROIDS[dk]; break; }
    }
  }

  // Layer 3: LandsD ALS Top-5 with explicit Accept: application/json header & District Fence
  if (!DISTRICT_CENTROIDS[cleanLoc]) {
    try {
      const resp = await safeFetch(
        `https://www.als.gov.hk/lookup?q=${encodeURIComponent(cleanLoc)}&n=5`,
        3800,
        { Accept: "application/json" }
      );
      if (resp.ok) {
        const data = await resp.json();
        const suggs = data.SuggestedAddress || [];
        let fallbackCand = null;
        for (const s of suggs) {
          const g0 = s?.Address?.PremisesAddress?.GeospatialInformation;
          const g = Array.isArray(g0) ? g0[0] : g0;
          if (!g?.Latitude || !g?.Longitude) continue;
          const lat = Number(g.Latitude), lon = Number(g.Longitude);
          if (lat < 22.12 || lat > 22.58 || lon < 113.80 || lon > 114.45) continue;
          if (expCenter && haversineM(lat, lon, expCenter[0], expCenter[1]) > 4800) continue;

          const score = Number(s?.ValidationInformation?.Score ?? 100);
          const cand = {
            lat,
            lon,
            hk80_northing: Math.round(Number(g.Northing || 0)) || null,
            hk80_easting: Math.round(Number(g.Easting || 0)) || null,
            resolvedName: cleanLoc,
            precision: "exact"
          };
          if (score >= 50) return cand;
          if (!fallbackCand) fallbackCand = cand;
        }
        if (fallbackCand) return fallbackCand;
      }
    } catch {}
  }

  // District centroid fallback (transparently marked precision: "district")
  if (expCenter) {
    return {
      lat: expCenter[0],
      lon: expCenter[1],
      hk80_northing: null,
      hk80_easting: null,
      resolvedName: locName,
      precision: "district"
    };
  }
  return null;
}

/* ==================== MULTI-SIGNAL EVENT CONSOLIDATION ==================== */
function shouldMergeEvents(a, b) {
  const ap = a.properties, bp = b.properties;
  const hrs = Math.abs(new Date(ap.published_at || 0) - new Date(bp.published_at || 0)) / 36e5;
  if (hrs > 18) return false;

  const ua = canonicalUrl(ap.url), ub = canonicalUrl(bp.url);
  if (ua && ub && ua === ub) return true;
  if (coreTitle(ap.title) && coreTitle(ap.title) === coreTitle(bp.title)) return true;

  const ta = topicTag(ap.title), tb = topicTag(bp.title);
  if (ta && tb && ta === tb) return true;

  const ba = meaningfulBigrams(ap.title), bb = meaningfulBigrams(bp.title);
  const ov = overlapCoeff(ba, bb, null);
  const sameCat = ap.category === bp.category;

  if (sameCat && ov.shared >= 3 && ov.coeff >= 0.36) return true;

  const da = detectSubDistrict(a), db = detectSubDistrict(b);
  if (sameCat && da && db && da === db) {
    const ovNoDist = overlapCoeff(ba, bb, meaningfulBigrams(da));
    if (ovNoDist.shared >= 2 && ovNoDist.coeff >= 0.24) return true;
  }

  if (RELATED_CATS.has(ap.category) && RELATED_CATS.has(bp.category) && ov.shared >= 4 && ov.coeff >= 0.48) {
    return true;
  }

  if (sameCat && a.geometry && b.geometry && hrs <= 8) {
    const d = haversineM(a.geometry.coordinates[1], a.geometry.coordinates[0], b.geometry.coordinates[1], b.geometry.coordinates[0]);
    const aExact = ap.loc_precision !== "district";
    const bExact = bp.loc_precision !== "district";
    if (aExact && bExact && d <= 380) {
      if ((ap.category === "traffic" || ap.category === "other") && ov.coeff < 0.22) return false;
      return true;
    }
    if (aExact !== bExact && da && db && da === db && d <= 1400 && AREA_INFRA_CATS.has(ap.category)) {
      return true;
    }
  }
  return false;
}

function mergeEvents(target, incoming) {
  const tp = target.properties, ip = incoming.properties;
  const reps = Array.isArray(tp.reports) && tp.reports.length
    ? [...tp.reports]
    : [{ source: tp.source, title: tp.title, url: tp.url, published_at: tp.published_at, tier: tp.source_tier || "media" }];

  for (const r of ip.reports || [{ source: ip.source, title: ip.title, url: ip.url, published_at: ip.published_at, tier: ip.source_tier || "media" }]) {
    const rUrl = canonicalUrl(r.url);
    if (!reps.some((x) => (rUrl && canonicalUrl(x.url) === rUrl) || (x.source === r.source && coreTitle(x.title) === coreTitle(r.title)))) {
      reps.push(r);
    }
  }
  tp.reports = reps;
  tp.report_count = reps.length;
  tp.sources_list = [...new Set(reps.map((r) => r.source))];
  if (reps.some((r) => r.tier === "media")) tp.source_tier = "media";
  if (reps.some((r) => r.tier === "social")) tp.has_social = true;

  const tExact = tp.loc_precision !== "district";
  const iExact = ip.loc_precision !== "district";
  const betterGeom =
    (!target.geometry && incoming.geometry) ||
    (incoming.geometry && !tExact && iExact) ||
    (incoming.geometry && tExact === iExact && (ip.location_name || "").length > (tp.location_name || "").length);

  if (betterGeom) {
    target.geometry = incoming.geometry;
    tp.location_name = ip.location_name || tp.location_name;
    tp.has_location = true;
    tp.loc_precision = ip.loc_precision;
    tp.hk80_northing = ip.hk80_northing;
    tp.hk80_easting = ip.hk80_easting;
  }

  if (tp.category !== "other" && ip.category !== "other") {
    if ((PRIO_RANK[ip.priority] || 3) < (PRIO_RANK[tp.priority] || 3)) tp.priority = ip.priority;
  }
  if (Date.parse(ip.published_at || "") > Date.parse(tp.published_at || "")) {
    tp.published_at = ip.published_at;
  }
}

/* ==================== OPTIONAL OUTBOUND TELEGRAM P1 ALERT ==================== */
async function sendTelegramP1Alert(env, feat) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const p = feat.properties;
  const siteUrl = env.WISER_SITE_URL || "https://ronald1015-dev.github.io/wiser/";
  const msg =
    `🚨 *WISER HK [P1 緊急快訊]*\n` +
    `*${p.title}*\n` +
    `📍 地點：${p.location_name || "香港"}\n` +
    `🏛️ 部門：${p.department || "相關部門"}\n` +
    `📰 來源：${p.source}\n` +
    `🔗 [開啟 Wiser 地圖](${siteUrl})`;

  try {
    await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: msg,
        parse_mode: "Markdown",
        disable_web_page_preview: true
      })
    });
  } catch {}
}

/* ==================== CORE REAL-TIME INGESTION PIPELINE ==================== */
async function runRealtimeIngest(env, forceNow = false) {
  const t0 = Date.now();
  const hasKV = Boolean(env && env.WISER_KV);

  let rawExisting = [];
  let lastRunTs = 0;
  if (hasKV) {
    try {
      const cached = await env.WISER_KV.get("wiser_news_geojson", "json");
      if (cached && Array.isArray(cached.features)) {
        rawExisting = cached.features;
        lastRunTs = Number(cached.metadata?.last_run_ms || 0);
      }
    } catch {}
  }

  // Cooldown guard (18s) on public manual scrape-now to prevent abuse
  if (forceNow && lastRunTs && Date.now() - lastRunTs < 18000 && rawExisting.length > 0) {
    return {
      type: "FeatureCollection",
      metadata: {
        generated_at: new Date(lastRunTs).toISOString(),
        last_run_ms: lastRunTs,
        total_records: rawExisting.length,
        cached_cooldown: true,
        engine: "cloudflare-edge-3m"
      },
      features: rawExisting
    };
  }

  // Self-heal & consolidate existing KV events (cleans old misclassified/unmerged/HTML-dirty records!)
  const existing = [];
  for (const oldFeat of rawExisting) {
    if (!oldFeat || !oldFeat.properties) continue;
    oldFeat.properties.title = cleanHtml(oldFeat.properties.title);
    oldFeat.properties.summary = sanitizeSummary(oldFeat.properties.summary, oldFeat.properties.title);
    const oldText = `${oldFeat.properties.title} ${oldFeat.properties.summary}`;
    if (isNoiseOrForeign(oldFeat.properties.title, oldFeat.properties.summary)) continue;
    oldFeat.properties = normalizeEventProps(oldFeat.properties);
    if ((oldFeat.properties.category === "fire" || oldFeat.properties.category === "flooding") && !classifyRule(oldText)) {
      continue;
    }
    if (oldFeat.properties.location_name === "上水" && !oldText.replace(WATER_VALVE_STRIP_RX, "").includes("上水")) {
      oldFeat.geometry = null;
      oldFeat.properties.location_name = "";
      oldFeat.properties.has_location = false;
      oldFeat.properties.loc_precision = null;
    }
    if (!oldFeat.geometry) {
      const bestLoc = extractBestHKLocation(oldFeat.properties.title, oldFeat.properties.summary);
      if (bestLoc) {
        const g = await geocodeSmartHK(bestLoc, oldText);
        if (g) {
          oldFeat.geometry = { type: "Point", coordinates: [g.lon, g.lat] };
          oldFeat.properties.location_name = g.resolvedName;
          oldFeat.properties.has_location = true;
          oldFeat.properties.loc_precision = g.precision;
          oldFeat.properties.hk80_northing = g.hk80_northing;
          oldFeat.properties.hk80_easting = g.hk80_easting;
        }
      }
    }
    const tgt = existing.find((e) => shouldMergeEvents(e, oldFeat));
    if (tgt) mergeEvents(tgt, oldFeat);
    else existing.push(oldFeat);
  }

  const seenUrls = new Set();
  for (const ev of existing) {
    if (ev.properties?.url) seenUrls.add(canonicalUrl(ev.properties.url));
    for (const r of ev.properties?.reports || []) if (r.url) seenUrls.add(canonicalUrl(r.url));
  }

  const rawItems = await collectParallelFeeds();

  // Filter new relevant items (rejecting ads/foreign/drills) & prioritize urgent P1/P2 first
  const newMatched = [];
  for (const it of rawItems) {
    const cu = canonicalUrl(it.url);
    if (seenUrls.has(cu)) continue;
    if (isNoiseOrForeign(it.title, it.desc)) continue;
    const rule = classifyRule(`${it.title} ${it.desc}`);
    if (!rule) continue;
    seenUrls.add(cu);
    newMatched.push({ ...it, rule });
  }
  newMatched.sort((a, b) => {
    const pa = PRIO_RANK[a.rule.priority] || 3;
    const pb = PRIO_RANK[b.rule.priority] || 3;
    if (pa !== pb) return pa - pb;
    return new Date(b.published_at) - new Date(a.published_at);
  });

  const batch = newMatched.slice(0, 22);
  const aiMap = await extractWithGeminiFlash(batch, env?.GEMINI_API_KEY);

  let addedNew = 0;
  let mergedCount = 0;
  const newP1Alerts = [];

  for (const it of batch) {
    const ai = aiMap[it.id];
    const fullText = `${it.title} ${it.desc}`;
    let locName = "";
    let category = it.rule.category;
    let department = it.rule.department;
    let priority = it.rule.priority;
    let summary = sanitizeSummary(it.desc, it.title);

    if (ai) {
      locName = (ai.location_name || "").trim();
      category = ai.category || category;
      department = ai.department || department;
      priority = ai.priority || priority;
      summary = sanitizeSummary(ai.summary || summary, it.title);
    }
    if (!locName) {
      locName = extractBestHKLocation(it.title, it.desc);
    }

    const norm = normalizeEventProps({ title: it.title, summary, category, department, priority });
    category = norm.category;
    department = norm.department;
    priority = norm.priority;

    const geo = await geocodeSmartHK(locName, fullText);
    const repObj = { source: it.source, title: it.title, url: it.url, published_at: it.published_at, tier: it.tier };

    const feat = {
      type: "Feature",
      geometry: geo ? { type: "Point", coordinates: [geo.lon, geo.lat] } : null,
      properties: {
        id: it.id,
        title: it.title,
        summary,
        category,
        priority,
        department,
        location_name: geo ? geo.resolvedName : "",
        has_location: Boolean(geo),
        loc_precision: geo ? geo.precision : null,
        hk80_northing: geo ? geo.hk80_northing : null,
        hk80_easting: geo ? geo.hk80_easting : null,
        nearest_lamppost: "",
        source: it.source,
        source_tier: it.tier,
        has_social: it.tier === "social",
        url: it.url,
        published_at: it.published_at,
        report_count: 1,
        reports: [repObj]
      }
    };

    const target = existing.find((ex) => shouldMergeEvents(ex, feat));
    if (target) {
      mergeEvents(target, feat);
      mergedCount++;
    } else {
      existing.unshift(feat);
      addedNew++;
      if (priority === "P1" && it.tier === "media") {
        newP1Alerts.push(feat);
      }
    }
  }

  existing.sort((a, b) => new Date(b.properties.published_at || 0) - new Date(a.properties.published_at || 0));
  const finalFeatures = existing.slice(0, 400);

  const nowMs = Date.now();
  const payload = {
    type: "FeatureCollection",
    metadata: {
      generated_at: new Date(nowMs).toISOString(),
      last_run_ms: nowMs,
      scrape_duration_ms: nowMs - t0,
      total_records: finalFeatures.length,
      mapped_records: finalFeatures.filter((f) => f.geometry).length,
      new_added: addedNew,
      merged_reports: mergedCount,
      engine: "cloudflare-edge-3m",
      ai_enabled: Boolean(env?.GEMINI_API_KEY)
    },
    features: finalFeatures
  };

  if (hasKV) {
    await env.WISER_KV.put("wiser_news_geojson", JSON.stringify(payload));
  }

  for (const alertFeat of newP1Alerts.slice(0, 3)) {
    await sendTelegramP1Alert(env, alertFeat);
  }

  return payload;
}

export default {
  // Cron Trigger handler (every 3 minutes)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runRealtimeIngest(env, false));
  },

  // HTTP API handler
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    // 1. Instant Edge Read (<30ms)
    if (url.pathname === "/api/news") {
      if (env?.WISER_KV) {
        const cached = await env.WISER_KV.get("wiser_news_geojson");
        if (cached) {
          return new Response(cached, { headers: CORS_HEADERS });
        }
      }
      const fresh = await runRealtimeIngest(env, false);
      return new Response(JSON.stringify(fresh), { headers: CORS_HEADERS });
    }

    // 2. Instant On-Demand Parallel Scrape (~2-4s, NO GitHub redirect!)
    if (url.pathname === "/api/scrape-now" || url.pathname === "/live-news") {
      const fresh = await runRealtimeIngest(env, true);
      return new Response(JSON.stringify(fresh), { headers: CORS_HEADERS });
    }

    // Health check
    return new Response(
      JSON.stringify({
        status: "Wiser HK Bloomberg-Grade Real-Time Engine Online",
        endpoints: ["/api/news", "/api/scrape-now"],
        kv_bound: Boolean(env?.WISER_KV),
        ai_enabled: Boolean(env?.GEMINI_API_KEY),
        telegram_alerts: Boolean(env?.TELEGRAM_BOT_TOKEN && env?.TELEGRAM_CHAT_ID)
      }),
      { headers: CORS_HEADERS }
    );
  }
};
