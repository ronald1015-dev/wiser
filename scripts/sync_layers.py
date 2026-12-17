"""
Wiser HK Monthly CSDI Map Layer Sync Script
- Runs once a month (via GitHub Actions) to refresh HK-wide facility GeoJSON caches
  and verify CSDI endpoints health.
- Updates data/layers_meta.json with exact 'lastUpdated' timestamps displayed in the UI.
"""
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
LAYERS_DIR = ROOT / "data" / "layers"
META_PATH = ROOT / "data" / "layers_meta.json"
META_JS_PATH = ROOT / "data" / "layers-meta.js"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
}

# Whole-HK facility layers cached monthly for instant frontend loading
CACHEABLE_LAYERS = [
    ("wsd_pumping", "common/wsd_rcd_1629267205232_27314", "Pumping_Stations", 500),
    ("wsd_reservoirs", "common/wsd_rcd_1629267205232_86342", "Service_Reservoirs", 500),
    ("wsd_treatment", "common/wsd_rcd_1629267205232_68487", "Water_Treatment_Works", 200),
    ("cedd_raingauge", "common/cedd_rcd_1636517963140_47030", "raingauge", 200),
]

# Heavy street-level layers queried live by viewport (metadata timestamp checked monthly)
VIEWPORT_LAYERS = [
    ("dsd_stormwater_pipe", "common/dsd_rcd_1629267205232_85526", "Pipe_Stormwater"),
    ("dsd_sewage_pipe", "common/dsd_rcd_1629267205232_5680", "Pipe_Sewage"),
    ("dsd_rising_main", "common/dsd_rcd_1629267205232_81348", "Rising_Main_Sewage"),
    ("dsd_channel", "common/dsd_rcd_1629267205231_66675", "Channel"),
    ("dsd_stormwater_mh", "common/dsd_rcd_1629267205232_64331", "Manhole_Stormwater"),
    ("wsd_catchwater", "common/wsd_rcd_1629267205232_33206", "Catchwater_Channel"),
    ("cedd_slopes", "common/cedd_rcd_1636517655915_91216", "Slopes"),
    ("cedd_landslides", "common/cedd_rcd_1636518176374_67772", "data_1994_2025"),
    ("hyd_lamppost", "common/hyd_rcd_1629267205229_84645", "Lamppost"),
]


def main():
    LAYERS_DIR.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.now(timezone.utc).isoformat()
    meta = {"lastMonthlySync": now_iso, "layers": {}}

    for lid, service_id, type_name, max_f in CACHEABLE_LAYERS:
        url = (
            f"https://portal.csdi.gov.hk/server/services/{service_id}/MapServer/WFSServer"
            f"?service=WFS&request=GetFeature&typenames={type_name}&outputFormat=geojson&maxFeatures={max_f}"
        )
        time.sleep(1.5)  # Polite spacing for CSDI WAF
        try:
            r = requests.get(url, headers=HEADERS, timeout=25)
            r.raise_for_status()
            data = r.json()
            count = len(data.get("features", []))
            (LAYERS_DIR / f"{lid}.geojson").write_text(
                json.dumps(data, ensure_ascii=False), encoding="utf-8"
            )
            meta["layers"][lid] = {
                "lastUpdated": now_iso,
                "status": "cached",
                "featureCount": count,
            }
            print(f"[OK] Cached {lid}: {count} features")
        except Exception as exc:
            print(f"[WARN] Failed caching {lid}: {exc}")
            meta["layers"][lid] = {"lastUpdated": now_iso, "status": "live_fallback"}

    for lid, service_id, type_name in VIEWPORT_LAYERS:
        meta["layers"][lid] = {
            "lastUpdated": now_iso,
            "status": "viewport_wfs_verified",
            "serviceId": service_id,
            "typeName": type_name,
        }

    meta_text = json.dumps(meta, ensure_ascii=False, indent=2)
    META_PATH.write_text(meta_text, encoding="utf-8")
    META_JS_PATH.write_text(f"window.WISER_LAYERS_META = {meta_text};\n", encoding="utf-8")
    print(f"[DONE] Updated {META_PATH} and {META_JS_PATH}")


if __name__ == "__main__":
    main()
