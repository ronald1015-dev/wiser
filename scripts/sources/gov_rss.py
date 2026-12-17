"""
Phase 1 Stable Public Hong Kong News & Government Feeds:
1. HKSAR Government Press Releases (info.gov.hk RSS)
2. RTHK Local Express News RSS
3. Transport Department Special Traffic News (DATA.GOV.HK XML)
4. Google News HK RSS (Engineering / Infrastructure / Incident keywords)
"""
import hashlib
import re
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import List

import requests
from . import RawNewsItem

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; WiserHKBot/1.0; +https://github.com/wiser-hk)"
}

GOOGLE_NEWS_QUERY = "香港 (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 渠務 OR 水務署 OR 工業意外 OR 工程意外 OR 地盤意外 OR 墮棚)"
GOOGLE_INFRA_QUERY = "香港 (基建 OR 集體運輸 OR 綠色集運 OR 招標 OR 動工 OR 通車 OR 幹線 OR 填海 OR 鐵路工程 OR 北部都會區) when:2d"

RSS_FEEDS = [
    ("政府新聞公報", "https://www.info.gov.hk/gia/rss/general_zh.xml"),
    ("RTHK 本地新聞", "https://rthk.hk/rthk/news/rss/c_expressnews_clocal.xml"),
    (
        "Google News HK",
        "https://news.google.com/rss/search?q="
        + urllib.parse.quote(GOOGLE_NEWS_QUERY)
        + "&hl=zh-HK&gl=HK&ceid=HK:zh-Hant",
    ),
    (
        "香港基建工程新聞",
        "https://news.google.com/rss/search?q="
        + urllib.parse.quote(GOOGLE_INFRA_QUERY)
        + "&hl=zh-HK&gl=HK&ceid=HK:zh-Hant",
    ),
]

TD_TRAFFIC_URL = "https://resource.data.one.gov.hk/td/tc/specialtrafficnews.xml"


def _clean_html(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _parse_date(date_str: str) -> str:
    if not date_str:
        return datetime.now(timezone.utc).isoformat()
    try:
        dt = parsedate_to_datetime(date_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat()
    except Exception:
        return datetime.now(timezone.utc).isoformat()


def _make_id(source: str, title: str, url: str) -> str:
    raw = f"{source}|{title}|{url}".encode("utf-8", errors="ignore")
    return hashlib.sha1(raw).hexdigest()[:16]


def fetch_rss_feed(source_name: str, url: str, limit: int = 35) -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    try:
        resp = requests.get(url, headers=HEADERS, timeout=15)
        resp.raise_for_status()
        root = ET.fromstring(resp.content)
        for item in root.findall(".//item")[:limit]:
            title = _clean_html(item.findtext("title", ""))
            link = (item.findtext("link", "") or "").strip()
            desc = _clean_html(item.findtext("description", ""))
            pub = _parse_date(item.findtext("pubDate", ""))
            if not title:
                continue
            items.append(
                RawNewsItem(
                    id=_make_id(source_name, title, link),
                    title=title,
                    description=desc[:400],
                    url=link,
                    source=source_name,
                    published_at=pub,
                )
            )
    except Exception as exc:
        print(f"[WARN] Feed {source_name} failed: {exc}")
    return items


def fetch_td_traffic_news(limit: int = 25) -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    try:
        resp = requests.get(TD_TRAFFIC_URL, headers=HEADERS, timeout=15)
        resp.raise_for_status()
        root = ET.fromstring(resp.content)
        for msg in root.findall(".//message")[:limit]:
            text = _clean_html(msg.findtext("ChinText", "") or msg.findtext("EngText", ""))
            ref_date = msg.findtext("ReferenceDate", "")
            msg_id = msg.findtext("msgID", "") or _make_id("TD", text[:60], ref_date)
            if not text:
                continue
            title = text[:65] + ("..." if len(text) > 65 else "")
            items.append(
                RawNewsItem(
                    id=f"td_{msg_id}",
                    title=title,
                    description=text[:400],
                    url="https://www.td.gov.hk/tc/special_news/spnews.htm",
                    source="運輸署特別交通消息",
                    published_at=datetime.now(timezone.utc).isoformat(),
                )
            )
    except Exception as exc:
        print(f"[WARN] TD Special Traffic News failed: {exc}")
    return items


def fetch_gov_and_news_feeds() -> List[RawNewsItem]:
    all_items: List[RawNewsItem] = []
    for name, url in RSS_FEEDS:
        fetched = fetch_rss_feed(name, url)
        print(f"[INFO] {name}: fetched {len(fetched)} items")
        all_items.extend(fetched)

    td_items = fetch_td_traffic_news()
    print(f"[INFO] 運輸署特別交通消息: fetched {len(td_items)} items")
    all_items.extend(td_items)
    return all_items
