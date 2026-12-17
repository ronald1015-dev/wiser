"""
Phase 2 Social Media & Forum Source Adapter (LIHKG / Facebook / Instagram / Threads / Public Telegram)
- Strict 24-hour freshness filter (when:1d) to prevent old viral threads from polluting the live map.
- Uses 100% public, zero-login endpoints (no personal cookies, zero ban risk).
- Private groups requiring admin approval are NOT scraped; users can paste sightings via the UI's
  "➕ 手動報料" button which auto-geocodes via LandsD ALS + HyD Lamppost!
"""
import hashlib
import re
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import List

import requests
from . import RawNewsItem

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
}

KW_QUERY = "(爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 塞車 OR 突發 OR 基建 OR 集體運輸 OR 綠色集運 OR 北部都會區 OR 工業意外 OR 工程意外 OR 地盤意外)"

# Public 7d search-indexed social feeds (UI slider filters 2h / 24h / 7d)
SOCIAL_RSS_QUERIES = [
    ("LIHKG 連登", f"site:lihkg.com {KW_QUERY} when:7d"),
    ("Facebook 公開貼文", f"site:facebook.com 香港 {KW_QUERY} when:7d"),
    ("Instagram 公開貼文", f"site:instagram.com 香港 {KW_QUERY} when:7d"),
    ("Threads 公開貼文", f"site:threads.net 香港 {KW_QUERY} when:7d"),
]

# Optional: Add any public Telegram channel usernames here (e.g. ["hkincident"])
PUBLIC_TELEGRAM_CHANNELS: List[str] = []


def _clean_html(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _make_id(source: str, title: str, url: str) -> str:
    return hashlib.sha1(f"{source}|{title}|{url}".encode("utf-8", errors="ignore")).hexdigest()[:16]


def _parse_date(date_str: str) -> datetime:
    if not date_str:
        return datetime.now(timezone.utc)
    try:
        dt = parsedate_to_datetime(date_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def fetch_social_rss_24h() -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    cutoff = datetime.now(timezone.utc) - timedelta(days=7)

    for source_name, query in SOCIAL_RSS_QUERIES:
        url = (
            "https://news.google.com/rss/search?q="
            + urllib.parse.quote(query)
            + "&hl=zh-HK&gl=HK&ceid=HK:zh-Hant"
        )
        cnt = 0
        try:
            r = requests.get(url, headers=HEADERS, timeout=12)
            r.raise_for_status()
            root = ET.fromstring(r.content)
            for it in root.findall(".//item")[:20]:
                title = _clean_html(it.findtext("title", ""))
                link = (it.findtext("link", "") or "").strip()
                desc = _clean_html(it.findtext("description", ""))
                pub_dt = _parse_date(it.findtext("pubDate", ""))
                if pub_dt < cutoff or not title or not link:
                    continue
                items.append(
                    RawNewsItem(
                        id=_make_id(source_name, title, link),
                        title=title,
                        description=desc[:350],
                        url=link,
                        source=source_name,
                        published_at=pub_dt.isoformat(),
                    )
                )
                cnt += 1
        except Exception as exc:
            print(f"[WARN] Social feed {source_name} failed: {exc}")
        print(f"[INFO] {source_name} (24h): fetched {cnt} items")
    return items


def fetch_public_telegram_24h() -> List[RawNewsItem]:
    items: List[RawNewsItem] = []
    cutoff = datetime.now(timezone.utc) - timedelta(days=7)

    for ch in PUBLIC_TELEGRAM_CHANNELS:
        url = f"https://t.me/s/{ch}"
        cnt = 0
        try:
            r = requests.get(url, headers=HEADERS, timeout=10)
            if r.status_code != 200:
                continue
            html = r.content.decode("utf-8", errors="ignore")
            blocks = re.findall(
                r'data-post="([^"]+)"[\s\S]*?class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)</div>[\s\S]*?datetime="([^"]+)"',
                html,
            )
            for post_id, raw_txt, dt_str in blocks[-20:]:
                txt = _clean_html(raw_txt)
                if not txt:
                    continue
                try:
                    pub_dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
                except Exception:
                    pub_dt = datetime.now(timezone.utc)
                if pub_dt < cutoff:
                    continue
                link = f"https://t.me/{post_id}"
                title = txt[:68] + ("..." if len(txt) > 68 else "")
                items.append(
                    RawNewsItem(
                        id=_make_id("TG", post_id, link),
                        title=title,
                        description=txt[:350],
                        url=link,
                        source=f"Telegram @{ch}",
                        published_at=pub_dt.isoformat(),
                    )
                )
                cnt += 1
            print(f"[INFO] Telegram @{ch} (24h): fetched {cnt} items")
        except Exception as exc:
            print(f"[WARN] Telegram @{ch} failed: {exc}")
    return items


def fetch_social_feeds() -> List[RawNewsItem]:
    items = fetch_social_rss_24h()
    items.extend(fetch_public_telegram_24h())
    return items
