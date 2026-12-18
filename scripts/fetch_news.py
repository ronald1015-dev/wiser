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

# Verified HK district centroids for District Fence sanity check (prevents e.g. Causeway Bay -> Shatin!)
HK_DISTRICT_CENTROIDS = {
    "中西區": (22.2819, 114.1549), "中環": (22.2819, 114.1581), "金鐘": (22.2790, 114.1647), "上環": (22.2864, 114.1517),
    "灣仔": (22.2770, 114.1751), "銅鑼灣": (22.2804, 114.1852), "跑馬地": (22.2697, 114.1855), "天后": (22.2827, 114.1917),
    "北角": (22.2910, 114.2008), "鰂魚涌": (22.2879, 114.2098), "太古": (22.2846, 114.2165), "筲箕灣": (22.2788, 114.2292),
    "柴灣": (22.2643, 114.2367), "香港仔": (22.2481, 114.1553), "鴨脷洲": (22.2435, 114.1542), "黃竹坑": (22.2481, 114.1682),
    "尖沙咀": (22.2974, 114.1722), "佐敦": (22.3049, 114.1717), "油麻地": (22.3129, 114.1710), "旺角": (22.3193, 114.1694),
    "太子": (22.3245, 114.1683), "大角咀": (22.3214, 114.1618), "深水埗": (22.3307, 114.1622), "長沙灣": (22.3355, 114.1563),
    "荔枝角": (22.3372, 114.1483), "美孚": (22.3378, 114.1376), "紅磡": (22.3046, 114.1869), "土瓜灣": (22.3175, 114.1886),
    "何文田": (22.3156, 114.1802), "九龍塘": (22.3369, 114.1761), "九龍城": (22.3282, 114.1916), "啟德": (22.3313, 114.1999),
    "黃大仙": (22.3420, 114.1937), "鑽石山": (22.3401, 114.2017), "慈雲山": (22.3489, 114.2008), "新蒲崗": (22.3357, 114.1973),
    "九龍灣": (22.3232, 114.2142), "牛頭角": (22.3155, 114.2190), "觀塘": (22.3121, 114.2264), "藍田": (22.3068, 114.2333),
    "油塘": (22.2977, 114.2377), "將軍澳": (22.3075, 114.2598), "坑口": (22.3156, 114.2644), "寶琳": (22.3225, 114.2582),
    "西貢": (22.3814, 114.2708), "荃灣": (22.3707, 114.1178), "葵涌": (22.3569, 114.1286), "青衣": (22.3583, 114.1066),
    "沙田": (22.3821, 114.1877), "大圍": (22.3729, 114.1786), "火炭": (22.3953, 114.1983), "馬鞍山": (22.4245, 114.2317),
    "大埔": (22.4508, 114.1642), "粉嶺": (22.4922, 114.1387), "上水": (22.5011, 114.1277), "元朗": (22.4445, 114.0222),
    "天水圍": (22.4586, 114.0033), "屯門": (22.3908, 113.9770), "東涌": (22.2891, 113.9410), "大嶼山": (22.2614, 113.9461),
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

CATEGORY_RULES = [
    ("water", "水務署 (WSD)", ["爆水管", "爆喉", "食水管", "鹹水管", "水管爆裂", "暫停食水", "水務署", "爆鹹水", "爆食水"]),
    ("flooding", "渠務署 (DSD)", ["水浸", "嚴重水浸", "渠務署", "淤塞", "雨水渠", "排水渠", "明渠", "排洪", "水深"]),
    ("slope", "土木工程拓展署 (CEDD)", ["山泥傾瀉", "斜坡", "泥石", "塌山泥", "擋土牆", "土力工程處", "落石"]),
    ("tree", "康文署 / 路政署", ["塌樹", "大樹倒塌", "樹枝塌下", "塌棚"]),
    ("traffic", "運輸署 (TD)", ["封路", "交通意外", "全線封閉", "部份行車線封閉", "路陷", "地陷", "相撞", "翻側", "交通受阻", "直撼", "撞車"]),
    ("fire", "消防處 (FSD)", ["火警", "三級火", "二級火", "起火", "冒煙", "棚架起火", "棚網起火", "爆炸"]),
    ("power", "機電工程署 / 中電 / 港燈", ["停電", "電力故障", "電壓驟降", "電纜", "變電站"]),
    ("industrial", "勞工處 / 屋宇署 / 發展局", ["工業意外", "工程意外", "地盤意外", "奪命工傷", "致命工傷", "工傷", "高處墮下", "墮棚", "塌棚", "工人墮", "工人被壓", "工人觸電", "吊臂", "吊運意外", "天秤倒塌", "密閉空間", "勞工處"]),
    ("construction", "發展局 / 路政署 / 運流局", ["地盤", "大型工程", "基建工程", "渠務工程", "水務工程", "道路工程", "隧道工程", "工程車", "天秤", "棚架", "基建", "挖掘", "集體運輸", "綠色集運", "綠色運輸", "智軌", "北環綫", "東九龍綫", "填海", "北部都會區", "幹線", "幹道", "新鐵路", "路政署"]),
]

HK_PLACE_REGEX = re.compile(
    r"((?:中西區|中環|金鐘|上環|西營盤|堅尼地城|灣仔|銅鑼灣|跑馬地|天后|炮台山|北角|鰂魚涌|太古|西灣河|筲箕灣|柴灣|小西灣|香港仔|鴨脷洲|黃竹坑|薄扶林|赤柱|淺水灣|"
    r"尖沙咀|佐敦|油麻地|旺角|太子|大角咀|深水埗|長沙灣|荔枝角|美孚|石硤尾|紅磡|土瓜灣|何文田|九龍塘|九龍城|啟德|黃大仙|鑽石山|慈雲山|新蒲崗|樂富|"
    r"九龍灣|牛頭角|觀塘|藍田|油塘|秀茂坪|將軍澳|坑口|寶琳|調景嶺|康城|西貢|清水灣|"
    r"荃灣|葵涌|青衣|葵芳|荔景|沙田|大圍|火炭|馬鞍山|大埔|粉嶺|上水|元朗|天水圍|屯門|洪水橋|東涌|大嶼山|赤鱲角|機場|長洲|南丫島|大欖隧道|獅子山隧道|紅隧|西隧|東隧|吐露港公路|屯門公路|呈祥道|龍翔道|觀塘繞道|東區走廊)"
    r"(?:[\u4e00-\u9fff0-9]{0,12}(?:道|街|路|邨|苑|廣場|中心|大廈|站|隧道|大橋|公路|交匯處|天橋|斜坡|公園|工業大廈))?)"
)


def classify_by_rules(text: str) -> Optional[Tuple[str, str]]:
    for cat, dept, keywords in CATEGORY_RULES:
        for kw in keywords:
            if kw in text:
                return cat, dept
    return None


def extract_with_gemini(items: List[dict], api_key: str) -> Dict[str, dict]:
    if not items:
        return {}

    prompt = (
        "你是香港工程與基建空間情報分析員。請閱讀以下香港新聞（含標題與內文首段），篩選出與「爆水管、水浸、山泥傾瀉、塌樹、封路、交通意外、火警、停電、路陷、大型基建/工程」有關的事件。\n"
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
            }
            if expected_center:
                dist_m = haversine_m(lat, lon, expected_center[0], expected_center[1])
                if dist_m <= 4800:
                    return cand
            elif best_valid is None:
                best_valid = cand
        if best_valid:
            return best_valid
    except Exception:
        pass

    # Safe fallback to district centroid instead of flying to the wrong side of HK!
    if expected_center:
        return {"lat": expected_center[0], "lon": expected_center[1], "hk80_northing": None, "hk80_easting": None}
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


def _bigrams(text: str) -> set:
    clean = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", text or "")
    return {clean[i : i + 2] for i in range(max(0, len(clean) - 1))}


def _title_similarity(t1: str, t2: str) -> float:
    b1, b2 = _bigrams(t1), _bigrams(t2)
    if not b1 or not b2:
        return 0.0
    return len(b1 & b2) / max(1, len(b1 | b2))


def _hours_apart(iso1: str, iso2: str) -> float:
    try:
        d1 = datetime.fromisoformat(iso1.replace("Z", "+00:00"))
        d2 = datetime.fromisoformat(iso2.replace("Z", "+00:00"))
        return abs((d1 - d2).total_seconds()) / 3600.0
    except Exception:
        return 0.0


def find_merge_target(existing_list: List[dict], new_feat: dict) -> Optional[dict]:
    """Find an existing event to merge into (cross-media deduplication)."""
    np = new_feat["properties"]
    ng = new_feat.get("geometry")
    for ex in existing_list:
        ep = ex["properties"]
        if ep.get("category") != np.get("category"):
            continue
        if _hours_apart(ep.get("published_at", ""), np.get("published_at", "")) > 12:
            continue

        # Case 1: Both mapped and within 350 meters
        eg = ex.get("geometry")
        if eg and ng:
            d = haversine_m(eg["coordinates"][1], eg["coordinates"][0], ng["coordinates"][1], ng["coordinates"][0])
            if d <= 350:
                return ex

        # Case 2: High title similarity (catches same incident across outlets even with slightly different phrasing)
        if _title_similarity(ep.get("title", ""), np.get("title", "")) >= 0.34:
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

    # Upgrade geometry if incoming is mapped and target wasn't
    if not target.get("geometry") and incoming.get("geometry"):
        target["geometry"] = incoming["geometry"]
        tp["location_name"] = ip.get("location_name", "")
        tp["has_location"] = True
        tp["hk80_northing"] = ip.get("hk80_northing")
        tp["hk80_easting"] = ip.get("hk80_easting")
        tp["nearest_lamppost"] = ip.get("nearest_lamppost", "")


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

    events = load_existing_features()
    seen_urls = set()
    for ev in events:
        p = ev.get("properties") or {}
        if p.get("url"):
            seen_urls.add(p["url"])
        for rep in p.get("reports") or []:
            if rep.get("url"):
                seen_urls.add(rep["url"])

    raw_items = collect_all_sources(enable_social=enable_social)

    # Stage 1: Filter relevant engineering/incident items not yet processed
    URGENT_CATS = {"water", "flooding", "slope", "industrial", "fire", "power", "tree", "traffic"}
    matched_raw: List[Tuple[int, RawNewsItem]] = []
    for it in raw_items:
        if it.url in seen_urls:
            continue
        rule = classify_by_rules(f"{it.title} {it.description}")
        if rule is None:
            continue
        prio = 0 if rule[0] in URGENT_CATS else 1
        matched_raw.append((prio, it))
        seen_urls.add(it.url)

    # Sort: urgent incidents (burst pipe, flooding, landslide, accidents) FIRST, then newest first!
    matched_raw.sort(key=lambda pair: (pair[0], pair[1].published_at or ""), reverse=False)
    # Within same priority, put newest published_at first
    matched_raw.sort(key=lambda pair: (pair[0], -(datetime.fromisoformat(pair[1].published_at.replace("Z", "+00:00")).timestamp() if pair[1].published_at else 0)))

    # Stage 2: Fetch article intro for top 60 candidates (up to 120 total processed per run!)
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
        ai = ai_map.get(c["id"])
        full_text = f"{c['title']} {c['desc']}"
        if ai:
            loc_name = (ai.get("location_name") or "").strip()
            category = ai.get("category", "other")
            department = ai.get("department", "相關部門")
            summary = ai.get("summary") or c["title"]
        else:
            rule = classify_by_rules(full_text)
            if not rule:
                continue
            category, department = rule
            # Prefer longest/most specific HK place match from title + body intro
            matches = HK_PLACE_REGEX.findall(full_text)
            loc_name = max(matches, key=len) if matches else ""
            summary = (c["desc"][:100] if c["desc"] else c["title"])

        geo = geocode_hk_als(loc_name, full_text, corrections) if (loc_name or full_text) else None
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
                "department": department,
                "location_name": loc_name if geo else "",
                "has_location": bool(geo),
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
