/**
 * Wiser HK Configuration & Government Layer Registry
 * To add any new CSDI layer in the future, simply append an entry to GOV_LAYERS.
 */
window.WISER_CONFIG = {
  // Default Hong Kong view (Victoria Harbour / Central)
  defaultCenter: [114.1694, 22.3193],
  defaultZoom: 11.5,
  minZoom: 9.5,
  maxZoom: 20,

  // Optional: Paste your free Cloudflare Worker URL here to enable 5-min direct live RSS/TD fetch
  // Leave empty ("") to use GitHub Pages static news.geojson + live HKO weather directly
  workerProxyUrl: "",

  // Your GitHub repo ("username/wiser") for quick link to manual GitHub Actions trigger
  githubRepo: "ronald1015-dev/wiser",

  // Lands Department Official Basemaps (New domain: mapapi.hkmapservice.gov.hk)
  basemaps: {
    landsd_topo: {
      id: "landsd_topo",
      name: "地政地形圖",
      tiles: [
        "https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/{z}/{x}/{y}.png"
      ],
      labelTiles: [
        "https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/label/hk/tc/WGS84/{z}/{x}/{y}.png"
      ],
      attribution: "© 香港特別行政區政府地政總署 Map from Lands Department"
    },
    landsd_imagery: {
      id: "landsd_imagery",
      name: "地政航空相",
      tiles: [
        "https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/imagery/WGS84/{z}/{x}/{y}.png"
      ],
      labelTiles: [
        "https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/label/hk/tc/WGS84/{z}/{x}/{y}.png"
      ],
      showLandsdLabel: true,
      attribution: "© 香港特別行政區政府地政總署 Map from Lands Department"
    },
    google_maps: {
      id: "google_maps",
      name: "Google Maps",
      tiles: [
        "https://mt0.google.com/vt/lyrs=m&hl=zh-HK&x={x}&y={y}&z={z}",
        "https://mt1.google.com/vt/lyrs=m&hl=zh-HK&x={x}&y={y}&z={z}",
        "https://mt2.google.com/vt/lyrs=m&hl=zh-HK&x={x}&y={y}&z={z}"
      ],
      labelTiles: [],
      showLandsdLabel: false,
      attribution: "© Google Maps"
    }
  },

  // News incident categories (aligned with Q2 & Q9 engineering shortcuts)
  categories: {
    water: {
      label: "爆水管 / 供水",
      icon: "💧",
      color: "#0ea5e9",
      relatedLayers: ["wsd_pumping", "wsd_reservoirs", "dsd_stormwater_pipe", "hyd_lamppost"]
    },
    flooding: {
      label: "水浸 / 渠務",
      icon: "🌊",
      color: "#2563eb",
      relatedLayers: ["dsd_stormwater_pipe", "dsd_sewage_pipe", "dsd_channel", "hko_rainfall"]
    },
    slope: {
      label: "山泥傾瀉 / 斜坡",
      icon: "⛰️",
      color: "#d97706",
      relatedLayers: ["cedd_slopes", "cedd_landslides", "cedd_raingauge", "hko_rainfall"]
    },
    tree: {
      label: "塌樹 / 障礙物",
      icon: "🌳",
      color: "#16a34a",
      relatedLayers: ["hyd_lamppost", "cedd_slopes"]
    },
    traffic: {
      label: "封路 / 交通意外",
      icon: "🚧",
      color: "#ef4444",
      relatedLayers: ["hyd_lamppost"]
    },
    fire: {
      label: "火警 / 緊急救援",
      icon: "🔥",
      color: "#dc2626",
      relatedLayers: ["wsd_pumping", "hyd_lamppost"]
    },
    power: {
      label: "停電 / 電力設施",
      icon: "⚡",
      color: "#eab308",
      relatedLayers: ["hyd_lamppost"]
    },
    industrial: {
      label: "工程意外 / 工傷",
      icon: "🦺",
      color: "#f97316",
      relatedLayers: ["hyd_lamppost", "cedd_slopes"]
    },
    construction: {
      label: "大型基建 / 工程",
      icon: "🏗️",
      color: "#8b5cf6",
      relatedLayers: ["dsd_stormwater_pipe", "dsd_sewage_pipe", "cedd_slopes", "hyd_lamppost"]
    },
    other: {
      label: "其他突發",
      icon: "📌",
      color: "#64748b",
      relatedLayers: ["hyd_lamppost"]
    }
  },

  // Government CSDI & Live Open Data Layers
  // mode: "wfs_viewport" (live CSDI WFS when zoomed in) | "cached_or_wfs" (monthly snapshot fallback to WFS) | "live_hko"
  govLayers: [
    // --- DSD 渠務署 ---
    {
      id: "dsd_stormwater_pipe",
      dept: "DSD",
      deptName: "渠務署 (DSD)",
      name: "雨水渠管道 (Stormwater Pipes)",
      mode: "wfs_viewport",
      serviceId: "common/dsd_rcd_1629267205232_85526",
      typeName: "Pipe_Stormwater",
      geomType: "line",
      color: "#38bdf8",
      lineWidth: 2.5,
      minZoom: 15.5,
      maxFeatures: 400,
      defaultOn: false,
      description: "需放大至街道級別 (Z≥15.5) 自動載入"
    },
    {
      id: "dsd_sewage_pipe",
      dept: "DSD",
      deptName: "渠務署 (DSD)",
      name: "污水渠管道 (Sewage Pipes)",
      mode: "wfs_viewport",
      serviceId: "common/dsd_rcd_1629267205232_5680",
      typeName: "Pipe_Sewage",
      geomType: "line",
      color: "#a855f7",
      lineWidth: 2.5,
      minZoom: 15.5,
      maxFeatures: 400,
      defaultOn: false,
      description: "需放大至街道級別 (Z≥15.5) 自動載入"
    },
    {
      id: "dsd_rising_main",
      dept: "DSD",
      deptName: "渠務署 (DSD)",
      name: "污水泵喉 (Rising Mains)",
      mode: "wfs_viewport",
      serviceId: "common/dsd_rcd_1629267205232_81348",
      typeName: "Rising_Main_Sewage",
      geomType: "line",
      color: "#ec4899",
      lineWidth: 3,
      minZoom: 14,
      maxFeatures: 300,
      defaultOn: false,
      description: "需放大至分區級別 (Z≥14) 自動載入"
    },
    {
      id: "dsd_channel",
      dept: "DSD",
      deptName: "渠務署 (DSD)",
      name: "明渠與排水道 (Channels)",
      mode: "wfs_viewport",
      serviceId: "common/dsd_rcd_1629267205231_66675",
      typeName: "Channel",
      geomType: "line",
      color: "#0284c7",
      lineWidth: 3.5,
      minZoom: 13.5,
      maxFeatures: 300,
      defaultOn: false,
      description: "需放大至分區級別 (Z≥13.5) 自動載入"
    },
    {
      id: "dsd_stormwater_mh",
      dept: "DSD",
      deptName: "渠務署 (DSD)",
      name: "雨水沙井 (Stormwater Manholes)",
      mode: "wfs_viewport",
      serviceId: "common/dsd_rcd_1629267205232_64331",
      typeName: "Manhole_Stormwater",
      geomType: "point",
      color: "#0ea5e9",
      minZoom: 16.5,
      maxFeatures: 300,
      defaultOn: false,
      description: "需放大至近距離 (Z≥16.5) 自動載入"
    },

    // --- WSD 水務署 ---
    {
      id: "wsd_pumping",
      dept: "WSD",
      deptName: "水務署 (WSD)",
      name: "抽水站 (Pumping Stations)",
      mode: "cached_or_wfs",
      cacheFile: "data/layers/wsd_pumping.geojson",
      serviceId: "common/wsd_rcd_1629267205232_27314",
      typeName: "Pumping_Stations",
      geomType: "point",
      color: "#06b6d4",
      minZoom: 10,
      maxFeatures: 500,
      defaultOn: false,
      description: "每月同步快取（亦可實時查詢 CSDI）"
    },
    {
      id: "wsd_reservoirs",
      dept: "WSD",
      deptName: "水務署 (WSD)",
      name: "配水庫 (Service Reservoirs)",
      mode: "cached_or_wfs",
      cacheFile: "data/layers/wsd_reservoirs.geojson",
      serviceId: "common/wsd_rcd_1629267205232_86342",
      typeName: "Service_Reservoirs",
      geomType: "polygon",
      color: "#0284c7",
      minZoom: 10,
      maxFeatures: 500,
      defaultOn: false,
      description: "全港配水庫範圍（每月同步快取）"
    },
    {
      id: "wsd_treatment",
      dept: "WSD",
      deptName: "水務署 (WSD)",
      name: "濾水廠 (Water Treatment Works)",
      mode: "cached_or_wfs",
      cacheFile: "data/layers/wsd_treatment.geojson",
      serviceId: "common/wsd_rcd_1629267205232_68487",
      typeName: "Water_Treatment_Works",
      geomType: "point",
      color: "#0891b2",
      minZoom: 10,
      maxFeatures: 200,
      defaultOn: false,
      description: "全港濾水廠位置"
    },
    {
      id: "wsd_catchwater",
      dept: "WSD",
      deptName: "水務署 (WSD)",
      name: "引水道 (Catchwater Channels)",
      mode: "wfs_viewport",
      serviceId: "common/wsd_rcd_1629267205232_33206",
      typeName: "Catchwater_Channel",
      geomType: "line",
      color: "#22d3ee",
      lineWidth: 2.5,
      minZoom: 12.5,
      maxFeatures: 300,
      defaultOn: false,
      description: "水務署引水道網絡"
    },

    // --- CEDD 土木工程拓展署 ---
    {
      id: "cedd_slopes",
      dept: "CEDD",
      deptName: "土木工程拓展署 (CEDD)",
      name: "已登記斜坡 (Registered Slopes)",
      mode: "wfs_viewport",
      serviceId: "common/cedd_rcd_1636517655915_91216",
      typeName: "Slopes",
      geomType: "polygon",
      color: "#f59e0b",
      minZoom: 14.5,
      maxFeatures: 350,
      defaultOn: false,
      description: "需放大至 Z≥14.5 自動載入，點擊可查斜坡編號"
    },
    {
      id: "cedd_landslides",
      dept: "CEDD",
      deptName: "土木工程拓展署 (CEDD)",
      name: "歷史山泥傾瀉紀錄 (1994–2025)",
      mode: "wfs_viewport",
      serviceId: "common/cedd_rcd_1636518176374_67772",
      typeName: "data_1994_2025",
      geomType: "point",
      color: "#b45309",
      minZoom: 13.5,
      maxFeatures: 300,
      defaultOn: false,
      description: "土力工程處山泥傾瀉紀錄"
    },
    {
      id: "cedd_raingauge",
      dept: "CEDD",
      deptName: "土木工程拓展署 (CEDD)",
      name: "土力工程處雨量計 (GEO Raingauges)",
      mode: "cached_or_wfs",
      cacheFile: "data/layers/cedd_raingauge.geojson",
      serviceId: "common/cedd_rcd_1636517963140_47030",
      typeName: "raingauge",
      geomType: "point",
      color: "#fb923c",
      minZoom: 10,
      maxFeatures: 200,
      defaultOn: false,
      description: "全港土力工程處雨量站"
    },

    // --- HyD 路政署 ---
    {
      id: "hyd_lamppost",
      dept: "HyD",
      deptName: "路政署 (HyD)",
      name: "街燈 / 燈柱位置 (Lampposts)",
      mode: "wfs_viewport",
      serviceId: "common/hyd_rcd_1629267205229_84645",
      typeName: "Lamppost",
      geomType: "point",
      color: "#facc15",
      minZoom: 16,
      maxFeatures: 350,
      defaultOn: false,
      description: "需放大至街道級別 (Z≥16) 顯示燈柱編號"
    },

    // --- HKO 天文台 ---
    {
      id: "hko_rainfall",
      dept: "HKO",
      deptName: "天文台 (HKO)",
      name: "分區實時雨量 (Live District Rainfall)",
      mode: "live_hko",
      geomType: "point",
      color: "#3b82f6",
      minZoom: 9.5,
      defaultOn: true,
      description: "直連天文台 Open Data 實時更新"
    }
  ],

  // 18 HK District centroids for HKO rainfall overlay
  hkDistrictCoords: {
    "中西區": [114.1549, 22.2819],
    "灣仔": [114.1751, 22.2770],
    "東區": [114.2241, 22.2841],
    "南區": [114.1588, 22.2473],
    "油尖旺": [114.1722, 22.3117],
    "深水埗": [114.1622, 22.3307],
    "九龍城": [114.1916, 22.3282],
    "黃大仙": [114.1969, 22.3420],
    "觀塘": [114.2258, 22.3133],
    "葵青": [114.1297, 22.3549],
    "荃灣": [114.1178, 22.3707],
    "屯門": [113.9770, 22.3908],
    "元朗": [114.0222, 22.4445],
    "北區": [114.1381, 22.4947],
    "大埔": [114.1642, 22.4508],
    "沙田": [114.1877, 22.3871],
    "西貢": [114.2708, 22.3814],
    "離島區": [113.9461, 22.2614]
  }
};
