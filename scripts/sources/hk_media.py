"""
Direct Hong Kong Major Media Fetchers (Tier 1 & Tier 2):
- HK01 (Official JSON API: Local + Breaking)
- Now News (Official JSON API v2)
- TVB News (Official JSON API)
- on.cc 東網 (Direct UTF-8 HTML)
- Ming Pao 明報即時 (Official RSS)
- Yahoo HK News (Official RSS)
- Sing Tao 星島頭條 (HTML + site-scoped RSS fallback)
Plus Stage-2 article intro fetcher for precise street/estate location extraction.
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
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
}


def _clean_html(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"<script[\s\S]*?</script>", " ", text, flags=re.I)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _make_id(source: str, title: str, url: str) -> str:
    return hashlib.sha1(f"{source}|{title}|{url}".encode("utf-8", errors="ignore")).hexdigest()[:16]


def _parse_rss_date(s: str) -> str:
    if not s:
        return datetime.now(timezone.utc).isoformat()
    try:
        dt = parsedate_to_datetime(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat()
    except Exception:
        return datetime.now(timezone.utc).isoformat()


def fetch_hk01() -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    # category 2 = 港聞 (Local), category 6 = 突發 (Breaking)
    for cat_id in (2, 6):
        url = f"https://web-data.api.hk01.com/v2/feed/category/{cat_id}?offset=0&limit=25"
        try:
            r = requests.get(url, headers=HEADERS, timeout=12)
            r.raise_for_status()
            for entry in r.json().get("items") or []:
                d = entry.get("data") or {}
                title = (d.get("title") or "").strip()
                link = (d.get("canonicalUrl") or "").strip()
                desc = (d.get("description") or "").strip()
                ts = d.get("publishTime")
                pub = (
                    datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat()
                    if ts
                    else datetime.now(timezone.utc).isoformat()
                )
                if title and link:
                    items.append(RawNewsItem(_make_id("HK01", title, link), title, desc[:400], link, "HK01 香港01", pub))
        except Exception as exc:
            print(f"[WARN] HK01 cat={cat_id} failed: {exc}")
    print(f"[INFO] HK01 香港01: fetched {len(items)} items")
    return items


def fetch_now_news() -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    url = "https://newsapi1.now.com/pccw-news-api/api/getNewsListv2?category=119&pageNo=1&pageSize=30"
    try:
        r = requests.get(url, headers=HEADERS, timeout=12)
        r.raise_for_status()
        data = r.json()
        rows = data if isinstance(data, list) else data.get("data") or []
        for row in rows:
            title = (row.get("title") or "").strip()
            nid = row.get("newsId")
            if not title or not nid:
                continue
            link = f"https://news.now.com/home/local/player?newsId={nid}"
            desc = _clean_html(row.get("summary") or "")
            ts = row.get("publishDate")
            pub = (
                datetime.fromtimestamp(int(ts) / 1000.0, tz=timezone.utc).isoformat()
                if isinstance(ts, (int, float)) and ts > 1e11
                else datetime.now(timezone.utc).isoformat()
            )
            items.append(RawNewsItem(_make_id("Now", title, link), title, desc[:400], link, "Now 新聞", pub))
    except Exception as exc:
        print(f"[WARN] Now News failed: {exc}")
    print(f"[INFO] Now 新聞: fetched {len(items)} items")
    return items


def fetch_tvb_news() -> List[RawNewsItem]:
    q = urllib.parse.quote("site:news.tvb.com (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 工程 OR 渠務 OR 水務)")
    url = f"https://news.google.com/rss/search?q={q}&hl=zh-HK&gl=HK&ceid=HK:zh-Hant"
    return _fetch_xml_rss("TVB 無綫新聞", url, limit=25)


def fetch_oncc() -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    # Direct UTF-8 HTML headlines + site-scoped RSS for full breaking coverage
    url = "https://hk.on.cc/hk/news/index.html"
    try:
        r = requests.get(url, headers=HEADERS, timeout=12)
        r.raise_for_status()
        html = r.content.decode("utf-8", errors="ignore")
        seen = set()
        for m in re.finditer(r'href="(/hk/bkn/cnt/news/[^"]+\.html)"[\s\S]{0,420}?<span[^>]*>([^<]{5,90})</span>', html):
            path, title = m.group(1), _clean_html(m.group(2))
            if path in seen or not title:
                continue
            seen.add(path)
            full_url = f"https://hk.on.cc{path}"
            items.append(
                RawNewsItem(_make_id("oncc", title, full_url), title, "", full_url, "on.cc 東網", datetime.now(timezone.utc).isoformat())
            )
    except Exception as exc:
        print(f"[WARN] on.cc direct HTML failed: {exc}")

    q = urllib.parse.quote("site:hk.on.cc (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 工程)")
    items.extend(_fetch_xml_rss("on.cc 東網", f"https://news.google.com/rss/search?q={q}&hl=zh-HK&gl=HK&ceid=HK:zh-Hant", limit=25))
    return items


def _fetch_xml_rss(source_name: str, url: str, limit: int = 30) -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    try:
        r = requests.get(url, headers=HEADERS, timeout=12)
        r.raise_for_status()
        root = ET.fromstring(r.content)
        for it in root.findall(".//item")[:limit]:
            title = _clean_html(it.findtext("title", ""))
            link = (it.findtext("link", "") or "").strip()
            desc = _clean_html(it.findtext("description", ""))
            pub = _parse_rss_date(it.findtext("pubDate", ""))
            if title and link:
                items.append(RawNewsItem(_make_id(source_name, title, link), title, desc[:400], link, source_name, pub))
    except Exception as exc:
        print(f"[WARN] {source_name} RSS failed: {exc}")
    print(f"[INFO] {source_name}: fetched {len(items)} items")
    return items


def fetch_singtao() -> List[RawNewsItem]:
    q = urllib.parse.quote("site:stheadline.com (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 工程)")
    url = f"https://news.google.com/rss/search?q={q}&hl=zh-HK&gl=HK&ceid=HK:zh-Hant"
    return _fetch_xml_rss("星島頭條", url, limit=20)


def fetch_article_intro(url: str, max_chars: int = 450) -> str:
    """Stage-2: Fetch first ~450 chars of article paragraph text for precise HK street/estate extraction."""
    if not url or "news.google.com" in url:
        return ""
    try:
        r = requests.get(url, headers=HEADERS, timeout=8)
        if r.status_code != 200:
            return ""
        html = r.content.decode("utf-8", errors="ignore")
        paragraphs = re.findall(r"<p[^>]*>([\s\S]*?)</p>", html, flags=re.I)
        chunks = []
        for p in paragraphs:
            txt = _clean_html(p)
            if len(txt) >= 18 and not any(skip in txt for skip in ("版權所有", "下載App", "Cookie", "私隱政策")):
                chunks.append(txt)
                if sum(len(c) for c in chunks) >= max_chars:
                    break
        return " ".join(chunks)[:max_chars]
    except Exception:
        return ""


def fetch_all_hk_media() -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    items.extend(fetch_hk01())
    items.extend(fetch_now_news())
    items.extend(fetch_tvb_news())
    items.extend(fetch_oncc())
    items.extend(_fetch_xml_rss("明報即時新聞", "https://news.mingpao.com/rss/ins/s00001.xml", limit=35))
    items.extend(_fetch_xml_rss("Yahoo 香港新聞", "https://hk.news.yahoo.com/rss/hong-kong", limit=30))
    items.extend(fetch_singtao())
    return items
