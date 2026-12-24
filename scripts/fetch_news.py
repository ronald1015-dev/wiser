"""
Wiser HK Daily News Pipeline (10 Direct HK Media + Stage-2 Body Intro + Cross-Media Event Merging)
1. Collects HK engineering/infrastructure/incident news from 10 direct HK sources
2. Stage-2: Fetches first ~450 chars of article body for relevant hits to extract exact street/estate
3. Uses Gemini AI (if GEMINI_API_KEY set) or smart HK regex fallback for location, category, summary
4. Geocodes via Hong Kong LandsD Official Address Lookup Service (ALS API) -> WGS84 + HK80
5. Queries Highways Dept CSDI WFS politely for Nearest Lamppost Number
6. Cross-Media Event Merging: Merges reports of the same incident (<=350m & <=8h, or high title similarity)
   into ONE event card with multi-media summary & clickable source links!
7. Outputs BOTH data/news.geojson AND data/news-data.js (for local file:// & GitHub Pages)
"""
import json
import math
import os
import re
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests
from sources import RawNewsItem, collect_all_sources
from sources.hk_media import fetch_article_intro

ROOT = Path(__file__).resolve().parent.parent
NEWS_GEOJSON_PATH = ROOT / "data" / "news.geojson"
NEWS_JS_PATH = ROOT / "data" / "news-data.js"
CORRECTIONS_PATH = ROOT / "data" / "location_corrections.json"

# Verified HK district centroids (70+ districts/sub-districts/new towns)
HK_DISTRICT_CENTROIDS = {
    "中西區": (22.2819, 114.1549), "中環": (22.2819, 114.1581), "金鐘": (22.2790, 114.1647), "上環": (22.2864, 114.1517),
    "西營盤": (22.2860, 114.1422), "堅尼地城": (22.2812, 114.1277), "半山": (22.2782, 114.1502), "山頂": (22.2711, 114.1490),
    "灣仔": (22.2770, 114.1751), "銅鑼灣": (22.2804, 114.1852), "跑馬地": (22.2697, 114.1855), "天后": (22.2827, 114.1917),
    "炮台山": (22.2877, 114.1939), "北角": (22.2910, 114.2008), "鰂魚涌": (22.2879, 114.2098), "太古": (22.2846, 114.2165),
    "西灣河": (22.2821, 114.2225), "筲箕灣": (22.2788, 114.2292), "杏花邨": (22.2768, 114.2398), "柴灣": (22.2643, 114.2367),
    "小西灣": (22.2625, 114.2496), "香港仔": (22.2481, 114.1553), "鴨脷洲": (22.2435, 114.1542), "黃竹坑": (22.2481, 114.1682),
    "薄扶林": (22.2654, 114.1329), "赤柱": (22.2186, 114.2119), "淺水灣": (22.2366, 114.1972),
    "尖沙咀": (22.2974, 114.1722), "西九龍": (22.3046, 114.1615), "佐敦": (22.3049, 114.1717), "油麻地": (22.3129, 114.1710),
    "旺角": (22.3193, 114.1694), "太子": (22.3245, 114.1683), "大角咀": (22.3214, 114.1618), "深水埗": (22.3307, 114.1622),
    "長沙灣": (22.3355, 114.1563), "荔枝角": (22.3372, 114.1483), "美孚": (22.3378, 114.1376), "石硤尾": (22.3320, 114.1684),
    "紅磡": (22.3046, 114.1869), "土瓜灣": (22.3175, 114.1886), "何文田": (22.3156, 114.1802), "九龍塘": (22.3369, 114.1761),
    "九龍城": (22.3282, 114.1916), "啟德": (22.3254, 114.1967), "黃大仙": (22.3420, 114.1937), "鑽石山": (22.3401, 114.2017),
    "慈雲山": (22.3489, 114.2008), "新蒲崗": (22.3357, 114.1973), "樂富": (22.3381, 114.1872), "彩虹": (22.3349, 114.2089),
    "九龍灣": (22.3232, 114.2142), "牛頭角": (22.3155, 114.2190), "觀塘": (22.3121, 114.2264), "秀茂坪": (22.3198, 114.2317),
    "藍田": (22.3068, 114.2333), "油塘": (22.2977, 114.2377), "將軍澳": (22.3075, 114.2598), "坑口": (22.3156, 114.2644),
    "寶琳": (22.3225, 114.2582), "調景嶺": (22.3046, 114.2525), "日出康城": (22.2957, 114.2707), "西貢": (22.3814, 114.2708),
    "清水灣": (22.3247, 114.2943), "荃灣": (22.3707, 114.1178), "深井": (22.3672, 114.0604), "葵涌": (22.3569, 114.1286),
    "葵芳": (22.3569, 114.1277), "青衣": (22.3583, 114.1066), "沙田": (22.3821, 114.1877), "大圍": (22.3729, 114.1786),
    "火炭": (22.3953, 114.1983), "石門": (22.3879, 114.2084), "馬鞍山": (22.4245, 114.2317), "科學園": (22.4260, 114.2116),
    "大埔": (22.4508, 114.1642), "粉嶺": (22.4922, 114.1387), "上水": (22.5011, 114.1277), "古洞": (22.5072, 114.1008),
    "新田": (22.5023, 114.0757), "落馬洲": (22.5150, 114.0715), "元朗": (22.4445, 114.0222), "天水圍": (22.4586, 114.0033),
    "洪水橋": (22.4337, 113.9949), "厦村": (22.4437, 113.9927), "屯門": (22.3908, 113.9770), "掃管笏": (22.3712, 113.9947),
    "東涌": (22.2891, 113.9410), "赤鱲角": (22.3080, 113.9185), "機場": (22.3080, 113.9185), "愉景灣": (22.2974, 114.0170),
    "大嶼山": (22.2614, 113.9461), "長洲": (22.2085, 114.0282), "南丫島": (22.2266, 114.1114),
}

HK_LANDMARKS = {
    "銅鑼灣百德新街": (22.28045, 114.18525, "銅鑼灣"),
    "百德新街": (22.28045, 114.18525, "銅鑼灣"),
    "尖沙咀站": (22.29742, 114.17220, "尖沙咀"),
    "大埔公路沙田嶺段": (22.35780, 114.16560, "沙田"),
    "啟德站": (22.33134, 114.19990, "啟德"),
    "啟德車站廣場": (22.33134, 114.19990, "啟德"),
    "啟德體育園": (22.32280, 114.19720, "啟德"),
    "愛蝶灣": (22.28238, 114.22856, "筲箕灣"),
    "筲箕灣愛賢街及愛禮街": (22.28238, 114.22856, "筲箕灣"),
    "赤柱廣場": (22.21860, 114.20930, "赤柱"),
    "沙田石門大涌橋路": (22.38790, 114.20840, "石門"),
    "大埔頌雅苑": (22.45960, 114.16690, "大埔"),
    "油塘油美苑": (22.29620, 114.23850, "油塘"),
    "葵涌美適工業大廈": (22.35680, 114.12920, "葵涌"),
    "中環站": (22.28193, 114.15813, "中環"),
    "金鐘站": (22.27898, 114.16469, "金鐘"),
    "旺角站": (22.31926, 114.16935, "旺角"),
    "旺角朗豪坊": (22.31823, 114.16866, "旺角"),
    "太子站": (22.32450, 114.16826, "太子"),
    "紅隧": (22.30140, 114.18120, "紅磡"),
    "海底隧道": (22.30140, 114.18120, "紅磡"),
    "西隧": (22.30460, 114.15710, "油麻地"),
    "東隧": (22.29950, 114.23040, "油塘"),
    "獅子山隧道": (22.35680, 114.17820, "沙田"),
    "大欖隧道": (22.41760, 114.06310, "元朗"),
    "吐露港公路": (22.42620, 114.20540, "大埔"),
    "屯門公路": (22.36520, 114.03720, "屯門"),
    "呈祥道": (22.34180, 114.14920, "深水埗"),
    "龍翔道": (22.34260, 114.19040, "黃大仙"),
    "觀塘繞道": (22.31250, 114.21950, "觀塘"),
    "東區走廊": (22.28780, 114.21360, "北角"),
    "港珠澳大橋": (22.31640, 113.95080, "機場"),
    "香港國際機場": (22.30800, 113.91850, "機場"),
    "香港科學園": (22.42600, 114.21160, "科學園"),
    "廣華醫院": (22.31490, 114.17220, "油麻地"),
    "瑪麗醫院": (22.27040, 114.13120, "薄扶林"),
    "威爾斯親王醫院": (22.37970, 114.20160, "沙田"),
    "伊利沙伯醫院": (22.30890, 114.17530, "油麻地"),
    "屯門醫院": (22.40740, 113.97620, "屯門"),
    "東區醫院": (22.26950, 114.23610, "柴灣"),
}


def load_corrections_dict() -> dict:
    if not CORRECTIONS_PATH.exists():
        return {"places": {}, "eventOverrides": {}, "hiddenIds": []}
    try:
        return json.loads(CORRECTIONS_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {"places": {}, "eventOverrides": {}, "hiddenIds": []}

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
}

IS_NOISE_RX = re.compile(r"(?:現貨發售|合金車仔|玩具|模型|優惠碼|限時優惠|好人好事合集|懶人包|今日新聞\d+分鐘|(?:火警|消防|疏散|逃生|防火|防汛|救援|應急)[\u4e00-\u9fff]{0,6}演習|防災應急活動|應急教育日|防火應急|火警調查犬|火警偵測系統|專題講座|攤位遊戲|聖誕好去處|賞楓好去處|親子好去處|火災危險警告|十級火警|過熱火警風險|海關發禁售令|公開聆訊|帳目委員會|預言|靈媒|行貨\s*[•・,，]?\s*\d+\s*手|0首|先驗後買|高價收車|保證(?:車輛)?(?:冇|無|沒有)[\u4e00-\u9fff，,、\/]{0,10}水浸|(?:冇|無)撞過[，,\s]*(?:冇|無)水浸)")
FOREIGN_RX = re.compile(r"(?:秘魯|東京|日本|台灣|台北|高雄|韓國|首爾|泰國|曼谷|印尼|菲律賓|馬來西亞|新加坡|美國|英國|倫敦|紐約|加拿大|澳洲|俄羅斯|烏克蘭|以色列|四川|華盛頓|彰化|捷運|巡防艦|宜陽號|人民幣|以色利)")
SUICIDE_RX = re.compile(r"(?:珍惜生命|防止自殺|求助熱線|撒瑪利亞|生命熱線|輕生|尋短|自殺|燒炭|企圖自殺|企跳|危坐|墮樓)")
WORKER_CONTEXT_RX = re.compile(r"(?:地盤|工地|工人|男工|女工|工友|工業意外|工程意外|棚架|吊船|竹棚)")
FIRE_FP_STRIP_RX = re.compile(r"(?:爆炸頭|爆炸性|爆炸糖|火警逃生|火警演習|火警調查犬|火警偵測|火警風險|火災危險警告|十級火警)")
FLOOD_FP_STRIP_RX = re.compile(r"(?:(?:熱|溫|冷|冰|鹽|藥|無|冇|未|防)水浸|水浸(?:熱|軟|泡|車)|沒有[\u4e00-\u9fff，,、\/]{0,10}水浸)")
WATER_VALVE_STRIP_RX = re.compile(r"(?:關上水掣|上水掣|關上水喉)")

CATEGORY_RULES = [
    ("water", "水務署 (WSD)", ["爆水管", "爆喉", "食水管", "鹹水管", "水管爆裂", "暫停食水", "水務署", "爆鹹水", "爆食水"]),
    ("flooding", "渠務署 (DSD)", ["水浸", "嚴重水浸", "渠務署", "淤塞", "雨水渠", "排水渠", "明渠", "排洪", "水深"]),
    ("slope", "土木工程拓展署 (CEDD)", ["山泥傾瀉", "斜坡", "泥石", "塌山泥", "擋土牆", "土力工程處", "落石"]),
    ("tree", "康文署 / 路政署", ["塌樹", "大樹倒塌", "樹枝塌下", "塌棚"]),
    ("traffic", "運輸署 (TD)", ["封路", "交通意外", "全線封閉", "部份行車線封閉", "路陷", "地陷", "相撞", "翻側", "交通受阻", "直撼", "撞車"]),
    ("fire", "消防處 (FSD)", ["火警", "三級火", "二級火", "起火", "冒煙", "棚架起火", "棚網起火", "爆炸"]),
    ("power", "機電工程署 / 中電 / 港燈", ["停電", "電力故障", "電壓驟降", "電纜", "變電站"]),
    ("industrial", "勞工處 / 屋宇署 / 發展局", ["工業意外", "工程意外", "地盤意外", "奪命工傷", "致命工傷", "工傷", "墮棚", "塌棚", "工人墮", "工人被壓", "工人觸電", "吊臂", "吊運意外", "天秤倒塌", "密閉空間", "勞工處"]),
    ("construction", "發展局 / 路政署 / 運流局", ["地盤", "大型工程", "基建工程", "渠務工程", "水務工程", "道路工程", "隧道工程", "工程車", "天秤", "棚架", "基建", "挖掘", "集體運輸", "綠色集運", "綠色運輸", "智軌", "北環綫", "東九龍綫", "填海", "北部都會區", "幹線", "幹道", "新鐵路", "路政署"]),
]

HK_PLACE_REGEX = re.compile(
    r"((?:中西區|中環|金鐘|上環|西營盤|堅尼地城|半山|山頂|灣仔|銅鑼灣|跑馬地|天后|炮台山|北角|鰂魚涌|太古|西灣河|筲箕灣|杏花邨|柴灣|小西灣|香港仔|鴨脷洲|黃竹坑|薄扶林|赤柱|淺水灣|"
    r"尖沙咀|西九龍|佐敦|油麻地|旺角|太子|大角咀|深水埗|長沙灣|荔枝角|美孚|石硤尾|紅磡|土瓜灣|何文田|九龍塘|九龍城|啟德|黃大仙|鑽石山|慈雲山|新蒲崗|樂富|彩虹|"
    r"九龍灣|牛頭角|觀塘|秀茂坪|藍田|油塘|將軍澳|坑口|寶琳|調景嶺|日出康城|西貢|清水灣|"
    r"荃灣|深井|葵涌|青衣|葵芳|荔景|沙田|大圍|火炭|石門|馬鞍山|科學園|大埔|粉嶺|上水|古洞|新田|落馬洲|元朗|天水圍|洪水橋|厦村|屯門|掃管笏|東涌|大嶼山|赤鱲角|機場|愉景灣|長洲|南丫島|大欖隧道|獅子山隧道|紅隧|西隧|東隧|吐露港公路|屯門公路|呈祥道|龍翔道|觀塘繞道|東區走廊)"
    r"(?:[\u4e00-\u9fff0-9]{0,12}(?:道|街|路|邨|苑|廣場|中心|大廈|站|隧道|大橋|公路|交匯處|天橋|斜坡|公園|工業大廈|商場|海旁|碼頭|工業區|村))?)"
)

STANDALONE_PLACE_RX = re.compile(r"([\u4e00-\u9fff]{2,8}(?:道|街|路|邨|苑|廣場|中心|大廈|站|隧道|大橋|公路|交匯處|天橋|工業大廈))")
NON_PLACE_PREFIX_RX = re.compile(r"^(?:往|由|至|在|於|經|近|沿|向|指|疑|因|有)")


def has_hk_place_keyword(text: str) -> bool:
    if not text:
        return False
    return any(k in text for k in HK_LANDMARKS) or any(k in text for k in HK_DISTRICT_CENTROIDS)


def is_noise_or_foreign(title: str, summary: str = "") -> bool:
    t = f"{title or ''} {summary or ''}"
    if IS_NOISE_RX.search(t):
        return True
    if FOREIGN_RX.search(t) and not has_hk_place_keyword(t):
        return True
    return False


def _clean_place_candidate(raw: str) -> str:
    s = re.sub(NON_PLACE_PREFIX_RX, "", (raw or "").strip())
    s = re.sub(r"(?:對開|附近|一帶|交界)$", "", s)
    return s.strip()


def extract_best_hk_location(title: str, desc: str = "") -> str:
    """Two-pass extraction: prioritize title matches before falling back to article body intro."""
    for raw_seg in (title or "", desc or ""):
        seg = WATER_VALVE_STRIP_RX.sub("", raw_seg)
        if not seg:
            continue
        best_lm = ""
        for k in HK_LANDMARKS:
            if k in seg and len(k) > len(best_lm):
                best_lm = k
        if best_lm:
            return best_lm

        matches = [_clean_place_candidate(m) for m in HK_PLACE_REGEX.findall(seg)]
        matches = [m for m in matches if m]
        if matches:
            return max(matches, key=len)

        sa = [_clean_place_candidate(m) for m in STANDALONE_PLACE_RX.findall(seg)]
        sa = [m for m in sa if m and not re.search(r"^(?:今日|事件|情況|人員|新聞|市民|網上|消防|警察)", m)]
        if sa:
            return max(sa, key=len)
    return ""


def _default_priority(cat: str) -> str:
    if cat in {"water", "flooding", "slope", "industrial", "fire"}:
        return "P1"
    if cat in {"power", "tree", "traffic"}:
        return "P2"
    return "P3"


def classify_by_rules(text: str) -> Optional[Tuple[str, str]]:
    if SUICIDE_RX.search(text) and not WORKER_CONTEXT_RX.search(text):
        return "other", "警務處 / 救護"
    stripped = FLOOD_FP_STRIP_RX.sub("", FIRE_FP_STRIP_RX.sub("", text or ""))
    for cat, dept, keywords in CATEGORY_RULES:
        hay = stripped if cat in ("fire", "flooding") else text
        for kw in keywords:
            if kw in hay:
                return cat, dept
    return None


def extract_with_gemini(items: List[dict], api_key: str) -> Dict[str, dict]:
    if not items:
        return {}

    prompt = (
        "你是香港工程與基建空間情報分析員。請閱讀以下香港新聞（含標題與內文首段），篩選出與香港本地「爆水管、水浸、山泥傾瀉、塌樹、封路、交通意外、火警、停電、路陷、大型基建/工程」有關的事件。\n"
        "分類鐵律：\n"
        "1. 如屬玩具/模型/優惠廣告/新聞合集/消防演習，或非香港本地（如秘魯、日本、台灣等）災害，請設 \"relevant\": false。\n"
        "2. 如屬「珍惜生命 / 輕生 / 尋短 / 住處墮樓」且無地盤/工友/工人工程語境，category 必須填 \"other\"、department 填 \"警務處 / 救護\"，切勿分類為 \"industrial\"。\n"
        "請只回傳合法 JSON Array，每個元素格式：\n"
        '{"id":"...", "relevant":true, "location_name":"最精準嘅香港街道/屋邨/大廈/隧道名(如無明確地點留空字串)", '
        '"category":"water|flooding|slope|tree|traffic|fire|power|industrial|construction|other", '
        '"department":"相關政府部門", '
        '"summary":"繁體中文一句精簡摘要(28字內)"}\n\n'
        + json.dumps(items[:30], ensure_ascii=False)
    )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
    }
    try:
        resp = requests.post(url, json=body, timeout=35)
        resp.raise_for_status()
        text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        return {row["id"]: row for row in parsed if isinstance(row, dict) and row.get("relevant")}
    except Exception as exc:
        print(f"[WARN] Gemini extraction failed, falling back to rules: {exc}")
        return {}


def geocode_hk_als(location_name: str, full_text: str = "", corrections: Optional[dict] = None) -> Optional[dict]:
    """
    3-Layer Smart Hong Kong Geocoder:
    1. Exact / substring match in self-learning data/location_corrections.json
    2. District Fence detection from location_name & full_text
    3. LandsD ALS Top-5 candidates scored against District Fence (rejects cross-district false positives)
    """
    places = (corrections or {}).get("places") or {}

    # Layer 1: Check learned corrections dictionary (longest matching key wins)
    if location_name in places:
        p = places[location_name]
        return {"lat": float(p["lat"]), "lon": float(p["lon"]), "hk80_northing": p.get("hk80_northing"), "hk80_easting": p.get("hk80_easting")}
    matched_keys = [k for k in places.keys() if k and (k in location_name or k in full_text)]
    if matched_keys:
        best_k = max(matched_keys, key=len)
        p = places[best_k]
        return {"lat": float(p["lat"]), "lon": float(p["lon"]), "hk80_northing": p.get("hk80_northing"), "hk80_easting": p.get("hk80_easting")}

    if not location_name:
        return None

    # Layer 2: Detect expected district centroid (check location_name FIRST, then full_text!)
    expected_center = None
    for dk, dcoord in HK_DISTRICT_CENTROIDS.items():
        if dk in location_name:
            expected_center = dcoord
            break
    if not expected_center:
        for dk, dcoord in HK_DISTRICT_CENTROIDS.items():
            if dk in full_text:
                expected_center = dcoord
                break

    # Layer 3: Query ALS Top-5 candidates & validate against District Fence (<= 4.8 km)
    url = f"https://www.als.gov.hk/lookup?q={urllib.parse.quote(location_name)}&n=5"
    try:
        resp = requests.get(url, headers={**HEADERS, "Accept": "application/json"}, timeout=8)
        resp.raise_for_status()
        suggs = resp.json().get("SuggestedAddress") or []
        best_valid = None
        for s in suggs:
            geo = s["Address"]["PremisesAddress"]["GeospatialInformation"]
            if isinstance(geo, list):
                geo = geo[0]
            lat, lon = float(geo["Latitude"]), float(geo["Longitude"])
            if not (22.12 <= lat <= 22.58 and 113.80 <= lon <= 114.45):
                continue
            cand = {
                "lat": lat,
                "lon": lon,
                "hk80_northing": int(round(float(geo.get("Northing", 0)))) or None,
                "hk80_easting": int(round(float(geo.get("Easting", 0)))) or None,
                "loc_precision": "district" if (location_name or "").strip() in HK_DISTRICT_CENTROIDS else "exact",
            }
            if expected_center:
                dist_m = haversine_m(lat, lon, expected_center[0], expected_center[1])
                if dist_m <= 4800:
                    return cand
            elif best_valid is None:
                best_valid = cand
        if best_valid:
            best_valid.setdefault("loc_precision", "district" if (location_name or "").strip() in HK_DISTRICT_CENTROIDS else "exact")
            return best_valid
    except Exception:
        pass

    # Landmark table fallback before district centroid
    for k, lm in sorted(HK_LANDMARKS.items(), key=lambda kv: -len(kv[0])):
        if k in f"{location_name or ''} {full_text or ''}":
            return {"lat": lm[0], "lon": lm[1], "hk80_northing": None, "hk80_easting": None, "loc_precision": "exact"}

    # Safe fallback to district centroid instead of flying to the wrong side of HK!
    if expected_center:
        return {"lat": expected_center[0], "lon": expected_center[1], "hk80_northing": None, "hk80_easting": None, "loc_precision": "district"}
    return None


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def lookup_nearest_lamppost(lat: float, lon: float) -> Optional[str]:
    bbox = f"{lat - 0.0020:.4f},{lon - 0.0022:.4f},{lat + 0.0020:.4f},{lon + 0.0022:.4f}"
    url = (
        "https://portal.csdi.gov.hk/server/services/common/hyd_rcd_1629267205229_84645/MapServer/WFSServer"
        f"?service=WFS&request=GetFeature&typenames=Lamppost&outputFormat=geojson&maxFeatures=30&bbox={bbox}"
    )
    try:
        time.sleep(0.75)
        resp = requests.get(url, headers=HEADERS, timeout=8)
        if resp.status_code != 200:
            return None
        best_no, best_d = None, 999999.0
        for f in resp.json().get("features") or []:
            coords = (f.get("geometry") or {}).get("coordinates") or []
            if len(coords) < 2:
                continue
            d = haversine_m(lat, lon, coords[1], coords[0])
            if d < best_d:
                best_d = d
                props = f.get("properties") or {}
                best_no = props.get("Lamp_Post_Number") or props.get("LAMP_NO") or props.get("Lamp_No")
        if best_no:
            return f"{best_no} ({int(round(best_d))}m)"
    except Exception:
        pass
    return None


STOP_BIGRAMS = {
    "香港", "新聞", "今日", "表示", "政府", "發生", "懷疑", "初步", "現場",
    "警方", "消防", "水務", "務署", "渠務", "路政", "處長", "當局", "市民",
    "附近", "對開", "一帶", "進行", "完成", "恢復", "影響", "消息", "報導",
    "報道", "事件", "情況", "目前", "人員", "工程",
}
GENERIC_TOPIC_TAGS = {"有片", "車cam直擊", "突發", "快訊", "珍惜生命", "今日新聞", "即時新聞"}
RELATED_CATS = {"water", "flooding", "traffic", "fire", "industrial"}
AREA_INFRA_CATS = {"water", "flooding", "slope", "power", "tree", "industrial", "construction"}
PRIO_RANK = {"P1": 1, "P2": 2, "P3": 3}


def _canonical_url(u: str) -> str:
    if not u:
        return ""
    try:
        from urllib.parse import urlparse, parse_qs
        parsed = urlparse(u)
        qs = parse_qs(parsed.query)
        q = f"?newsId={qs['newsId'][0]}" if "newsId" in qs and qs["newsId"] else ""
        return f"{parsed.scheme}://{parsed.netloc}{parsed.path}{q}".rstrip("/")
    except Exception:
        return str(u).split("#")[0].rstrip("/")


def _core_title(t: str) -> str:
    s = (t or "").strip()
    s = re.sub(r"\s*[-｜|︱—]\s*(?:香港01|HK01|on\.cc東網|東網|TVB|無綫新聞|Now\s*新聞|明報|星島頭條|星島|香港電台\S*|RTHK|Yahoo\S*|東周刊|有線新聞|dotdotnews|metrohk\S*|www\.\S+).*$", "", s, flags=re.IGNORECASE)
    s = re.sub(r"^(?:有片|車cam直擊|突發|快訊|珍惜生命)\s*[｜|︱：:]\s*", "", s, flags=re.IGNORECASE)
    return s.strip()


def _topic_tag(t: str) -> str:
    m = re.match(r"^([\u4e00-\u9fffA-Za-z0-9]{4,12})\s*[｜︱]", (t or "").strip())
    if not m:
        return ""
    tag = m.group(1)
    if tag in GENERIC_TOPIC_TAGS or re.match(r"^今日新聞\d+分鐘", tag):
        return ""
    return tag


def _meaningful_bigrams(text: str) -> set:
    clean = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", _core_title(text))
    out = set()
    for i in range(max(0, len(clean) - 1)):
        bg = clean[i : i + 2]
        if bg not in STOP_BIGRAMS:
            out.add(bg)
    return out


def _overlap_coeff(b1: set, b2: set, exclude: Optional[set] = None) -> Tuple[float, int]:
    s1 = {x for x in b1 if not exclude or x not in exclude}
    s2 = {x for x in b2 if not exclude or x not in exclude}
    min_sz = min(len(s1), len(s2))
    if min_sz < 2:
        return 0.0, 0
    inter = len(s1 & s2)
    return inter / min_sz, inter


def _detect_sub_district(feat: dict) -> str:
    p = feat.get("properties", {})
    hay = f"{p.get('location_name', '')} {p.get('title', '')}"
    best = ""
    for k in HK_DISTRICT_CENTROIDS:
        if k in hay and len(k) > len(best):
            best = k
    if not best:
        for k, lm in sorted(HK_LANDMARKS.items(), key=lambda kv: -len(kv[0])):
            if k in hay:
                return lm[2]
    return best


def _hours_apart(iso1: str, iso2: str) -> float:
    try:
        d1 = datetime.fromisoformat(iso1.replace("Z", "+00:00"))
        d2 = datetime.fromisoformat(iso2.replace("Z", "+00:00"))
        return abs((d1 - d2).total_seconds()) / 3600.0
    except Exception:
        return 0.0


def find_merge_target(existing_list: List[dict], new_feat: dict) -> Optional[dict]:
    """Find an existing event to merge into (multi-signal cross-media consolidation)."""
    np = new_feat["properties"]
    ng = new_feat.get("geometry")
    ua, ca, ta = _canonical_url(np.get("url", "")), _core_title(np.get("title", "")), _topic_tag(np.get("title", ""))
    ba = _meaningful_bigrams(np.get("title", ""))
    da = _detect_sub_district(new_feat)

    for ex in existing_list:
        ep = ex["properties"]
        hrs = _hours_apart(ep.get("published_at", ""), np.get("published_at", ""))
        if hrs > 18:
            continue

        ub = _canonical_url(ep.get("url", ""))
        if ua and ub and ua == ub:
            return ex
        cb = _core_title(ep.get("title", ""))
        if ca and cb and ca == cb:
            return ex
        tb = _topic_tag(ep.get("title", ""))
        if ta and tb and ta == tb:
            return ex

        bb = _meaningful_bigrams(ep.get("title", ""))
        coeff, shared = _overlap_coeff(ba, bb)
        same_cat = ep.get("category") == np.get("category")

        if same_cat and shared >= 3 and coeff >= 0.36:
            return ex

        db = _detect_sub_district(ex)
        if same_cat and da and db and da == db:
            dist_bg = _meaningful_bigrams(da)
            coeff_nd, shared_nd = _overlap_coeff(ba, bb, dist_bg)
            if shared_nd >= 2 and coeff_nd >= 0.24:
                return ex

        if ep.get("category") in RELATED_CATS and np.get("category") in RELATED_CATS and shared >= 4 and coeff >= 0.48:
            return ex

        eg = ex.get("geometry")
        if same_cat and eg and ng and hrs <= 8:
            d = haversine_m(eg["coordinates"][1], eg["coordinates"][0], ng["coordinates"][1], ng["coordinates"][0])
            a_exact = np.get("loc_precision") != "district"
            b_exact = ep.get("loc_precision") != "district"
            if a_exact and b_exact and d <= 380:
                if np.get("category") in {"traffic", "other"} and coeff < 0.22:
                    continue
                return ex
            if a_exact != b_exact and da and db and da == db and d <= 1400 and np.get("category") in AREA_INFRA_CATS:
                return ex
    return None


SOCIAL_SOURCE_KEYWORDS = ("LIHKG", "Facebook", "Instagram", "Threads", "Telegram")


def detect_source_tier(source_name: str) -> str:
    return "social" if any(k in (source_name or "") for k in SOCIAL_SOURCE_KEYWORDS) else "media"


def merge_into_event(target: dict, incoming: dict):
    tp = target["properties"]
    ip = incoming["properties"]

    reports = tp.get("reports") or [
        {"source": tp.get("source", "新聞"), "title": tp.get("title", ""), "url": tp.get("url", ""), "published_at": tp.get("published_at", ""), "tier": tp.get("source_tier", "media")}
    ]
    existing_urls = {r.get("url") for r in reports}
    existing_sources = {r.get("source") for r in reports}

    if ip.get("url") not in existing_urls and ip.get("source") not in existing_sources:
        reports.append(
            {
                "source": ip.get("source", "新聞"),
                "title": ip.get("title", ""),
                "url": ip.get("url", ""),
                "published_at": ip.get("published_at", ""),
                "tier": ip.get("source_tier", "media"),
            }
        )
    tp["reports"] = reports
    tp["report_count"] = len(reports)
    tp["sources_list"] = [r["source"] for r in reports]
    # Auto-upgrade tier to 'media' if ANY mainstream/official outlet corroborates a social report!
    if any(r.get("tier") == "media" for r in reports):
        tp["source_tier"] = "media"
    tp["has_social"] = any(r.get("tier") == "social" for r in reports)

    # Precision-aware geometry & location winner
    t_exact = tp.get("loc_precision") != "district"
    i_exact = ip.get("loc_precision") != "district"
    better_geom = (
        (not target.get("geometry") and incoming.get("geometry"))
        or (incoming.get("geometry") and not t_exact and i_exact)
        or (incoming.get("geometry") and t_exact == i_exact and len(ip.get("location_name", "")) > len(tp.get("location_name", "")))
    )
    if better_geom:
        target["geometry"] = incoming["geometry"]
        tp["location_name"] = ip.get("location_name", "") or tp.get("location_name", "")
        tp["has_location"] = True
        tp["loc_precision"] = ip.get("loc_precision", "exact")
        if ip.get("hk80_northing"):
            tp["hk80_northing"] = ip.get("hk80_northing")
        if ip.get("hk80_easting"):
            tp["hk80_easting"] = ip.get("hk80_easting")
        if ip.get("nearest_lamppost") and not tp.get("nearest_lamppost"):
            tp["nearest_lamppost"] = ip.get("nearest_lamppost", "")

    if tp.get("category") != "other" and ip.get("category") != "other":
        if PRIO_RANK.get(ip.get("priority", "P3"), 3) < PRIO_RANK.get(tp.get("priority", "P3"), 3):
            tp["priority"] = ip.get("priority", "P3")

    if (ip.get("published_at") or "") > (tp.get("published_at") or ""):
        tp["published_at"] = ip.get("published_at")


def load_existing_features() -> List[dict]:
    if not NEWS_GEOJSON_PATH.exists():
        return []
    try:
        return json.loads(NEWS_GEOJSON_PATH.read_text(encoding="utf-8")).get("features", [])
    except Exception:
        return []


def main():
    enable_social = os.getenv("ENABLE_SOCIAL_SOURCES", "1") == "1"
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    corrections = load_corrections_dict()

    raw_events = load_existing_features()
    events: List[dict] = []
    seen_urls = set()
    for ev in raw_events:
        p = ev.get("properties") or {}
        if p.get("url"):
            seen_urls.add(p["url"])
            seen_urls.add(_canonical_url(p["url"]))
        for rep in p.get("reports") or []:
            if rep.get("url"):
                seen_urls.add(rep["url"])
                seen_urls.add(_canonical_url(rep["url"]))
        if is_noise_or_foreign(p.get("title", ""), p.get("summary", "")):
            continue
        full_ev_text = f"{p.get('title', '')} {p.get('summary', '')}"
        if SUICIDE_RX.search(full_ev_text) and not WORKER_CONTEXT_RX.search(full_ev_text):
            p["category"] = "other"
            p["department"] = "警務處 / 救護"
            p["priority"] = "P3"
        elif not p.get("priority"):
            p["priority"] = _default_priority(p.get("category", "other"))
        if ev.get("geometry") and not p.get("loc_precision"):
            p["loc_precision"] = "district" if (p.get("location_name") or "").strip() in HK_DISTRICT_CENTROIDS else "exact"
        target = find_merge_target(events, ev)
        if target:
            merge_into_event(target, ev)
        else:
            events.append(ev)

    raw_items = collect_all_sources(enable_social=enable_social)

    # Stage 1: Filter relevant engineering/incident items not yet processed
    URGENT_CATS = {"water", "flooding", "slope", "industrial", "fire", "power", "tree", "traffic"}
    matched_raw: List[Tuple[int, RawNewsItem]] = []
    for it in raw_items:
        if it.url in seen_urls or _canonical_url(it.url) in seen_urls:
            continue
        if is_noise_or_foreign(it.title, it.description):
            continue
        rule = classify_by_rules(f"{it.title} {it.description}")
        if rule is None:
            continue
        prio = 0 if rule[0] in URGENT_CATS else 1
        matched_raw.append((prio, it))
        seen_urls.add(it.url)
        seen_urls.add(_canonical_url(it.url))

    # Sort: urgent incidents (burst pipe, flooding, landslide, accidents) FIRST, then newest first!
    matched_raw.sort(key=lambda pair: (pair[0], pair[1].published_at or ""), reverse=False)
    # Within same priority, put newest published_at first
    matched_raw.sort(key=lambda pair: (pair[0], -(datetime.fromisoformat(pair[1].published_at.replace("Z", "+00:00")).timestamp() if pair[1].published_at else 0)))

    # Stage 2: Fetch article intro for top 50 candidates (up to 120 total processed per run!)
    candidates: List[dict] = []
    for idx, (_, it) in enumerate(matched_raw[:120]):
        body_intro = fetch_article_intro(it.url) if idx < 50 else ""
        candidates.append(
            {
                "id": it.id,
                "title": it.title,
                "desc": (f"{it.description} {body_intro}").strip()[:450],
                "url": it.url,
                "source": it.source,
                "published_at": it.published_at,
            }
        )

    print(f"[INFO] Relevant new articles (priority-sorted): {len(candidates)}")
    ai_map = extract_with_gemini(candidates[:40], gemini_key) if gemini_key else {}

    added_new, merged_count = 0, 0
    for c in candidates:
        if is_noise_or_foreign(c["title"], c["desc"]):
            continue
        ai = ai_map.get(c["id"])
        full_text = f"{c['title']} {c['desc']}"
        if ai:
            if ai.get("relevant") is False:
                continue
            loc_name = _clean_place_candidate(ai.get("location_name") or "") or extract_best_hk_location(c["title"], c["desc"])
            category = ai.get("category", "other")
            department = ai.get("department", "相關部門")
            summary = ai.get("summary") or c["title"]
        else:
            rule = classify_by_rules(full_text)
            if not rule:
                continue
            category, department = rule
            loc_name = extract_best_hk_location(c["title"], c["desc"])
            summary = (c["desc"][:100] if c["desc"] else c["title"])

        # Post-AI suicide safeguard: enforce other / P3 unless worker/site context
        if SUICIDE_RX.search(full_text) and not WORKER_CONTEXT_RX.search(full_text):
            category = "other"
            department = "警務處 / 救護"

        geo = None
        if loc_name in HK_LANDMARKS:
            lm = HK_LANDMARKS[loc_name]
            geo = {"lat": lm[0], "lon": lm[1], "hk80_northing": None, "hk80_easting": None, "loc_precision": "exact"}
        if not geo and (loc_name or full_text):
            geo = geocode_hk_als(loc_name, full_text, corrections)
        lamppost = lookup_nearest_lamppost(geo["lat"], geo["lon"]) if (geo and added_new < 20) else None

        tier = detect_source_tier(c["source"])
        feat = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [geo["lon"], geo["lat"]]} if geo else None,
            "properties": {
                "id": c["id"],
                "title": c["title"],
                "summary": summary,
                "category": category,
                "priority": _default_priority(category),
                "department": department,
                "location_name": loc_name if geo else "",
                "has_location": bool(geo),
                "loc_precision": geo.get("loc_precision", "exact") if geo else "district",
                "hk80_northing": geo["hk80_northing"] if geo else None,
                "hk80_easting": geo["hk80_easting"] if geo else None,
                "nearest_lamppost": lamppost or "",
                "source": c["source"],
                "source_tier": tier,
                "has_social": tier == "social",
                "url": c["url"],
                "published_at": c["published_at"],
                "report_count": 1,
                "reports": [{"source": c["source"], "title": c["title"], "url": c["url"], "published_at": c["published_at"], "tier": tier}],
            },
        }

        target = find_merge_target(events, feat)
        if target:
            merge_into_event(target, feat)
            merged_count += 1
        else:
            events.append(feat)
            added_new += 1

    events.sort(key=lambda f: (f.get("properties") or {}).get("published_at", ""), reverse=True)
    events = events[:1000]

    mapped_n = sum(1 for e in events if e.get("geometry"))
    output = {
        "type": "FeatureCollection",
        "metadata": {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "total_records": len(events),
            "mapped_records": mapped_n,
            "unmapped_records": len(events) - mapped_n,
            "new_events": added_new,
            "merged_reports": merged_count,
            "ai_enabled": bool(gemini_key),
        },
        "features": events,
    }

    json_text = json.dumps(output, ensure_ascii=False, indent=2)
    NEWS_GEOJSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    NEWS_GEOJSON_PATH.write_text(json_text, encoding="utf-8")
    NEWS_JS_PATH.write_text(f"window.WISER_NEWS_DATA = {json_text};\n", encoding="utf-8")
    print(f"[DONE] Total={len(events)} (Mapped={mapped_n}, Unmapped={len(events)-mapped_n}) | +{added_new} new, {merged_count} merged")


if __name__ == "__main__":
    main()
