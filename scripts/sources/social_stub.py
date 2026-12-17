"""
Phase 2 Social Media & Forum Source Adapter Scaffold (LIHKG / Facebook / Instagram)

How Phase 2 plugs in cleanly:
1. LIHKG: Query public thread search / hot topics (e.g., 時事台 / 突發關鍵字: 爆水管, 水浸, 塞車, 封路, 停電)
   via RSSHub self-hosted instance or public API proxy, returning RawNewsItem objects.
2. Facebook Public Pages / Groups (e.g., 香港突發事故報料區, 馬路的事討論區):
   Via Apify Facebook Scraper / RSSHub / Meta Graph API webhook -> normalized to RawNewsItem.
3. Instagram Public Hashtags / Location Tags:
   Via Apify / RSSHub -> normalized to RawNewsItem.

Enable in fetch_news.py by setting environment variable ENABLE_SOCIAL_SOURCES=1.
"""
from typing import List
from . import RawNewsItem


def fetch_social_feeds() -> List[RawNewsItem]:
    """
    Placeholder for Phase 2 social media & forum collectors.
    Returns a list of RawNewsItem objects that flow through the exact same
    Gemini AI location extraction + LandsD ALS geocoding + HyD Lamppost lookup pipeline.
    """
    items: List[RawNewsItem] = []
    # TODO (Phase 2): Implement fetch_lihkg_threads(), fetch_facebook_pages(), fetch_instagram_tags()
    return items
