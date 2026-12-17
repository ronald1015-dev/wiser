"""
Pluggable News Source Registry for Wiser HK.
Phase 1: 10 Direct HK Media & Government Sources:
  - Government: info.gov.hk, RTHK, Transport Dept Special Traffic News
  - Direct HK Media: HK01, Now News, TVB News, on.cc 東網, Ming Pao, Yahoo HK, Sing Tao
Phase 2: Social media & forum adapters (LIHKG, Facebook, Instagram) via social_stub.py.
"""
from dataclasses import dataclass
from typing import List


@dataclass
class RawNewsItem:
    id: str
    title: str
    description: str
    url: str
    source: str
    published_at: str  # ISO 8601 string


def collect_all_sources(enable_social: bool = False) -> List[RawNewsItem]:
    from .gov_rss import fetch_gov_and_news_feeds
    from .hk_media import fetch_all_hk_media

    items = fetch_gov_and_news_feeds()
    items.extend(fetch_all_hk_media())

    if enable_social:
        from .social_media import fetch_social_feeds
        items.extend(fetch_social_feeds())

    return items
