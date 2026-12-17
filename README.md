# Wiser HK — 香港工程基建與突發新聞空間情報地圖

整合 **香港地政總署最新 Map API**、**CSDI 空間數據共享平台（渠務署 DSD / 水務署 WSD / 土木工程拓展署 CEDD / 路政署 HyD）**、**香港天文台實時雨量與警告**，以及 **自動化每日香港工程／突發新聞地圖定位管線**。

## 核心功能
- **地政總署官方底圖切換**：地形圖、航空相、深色工程底圖（`mapapi.hkmapservice.gov.hk`）。
- **部門圖層 On/Off 清單（附「上次更新」時間戳）**：
  - **DSD 渠務署**：雨水渠管道、污水渠管道、污水泵喉、明渠與排水道、雨水沙井。
  - **WSD 水務署**：抽水站（148）、配水庫（235）、濾水廠（18）、引水道。
  - **CEDD 土木工程拓展署**：已登記斜坡、歷史山泥傾瀉紀錄（1994–2025）、土力工程處雨量計。
  - **HyD 路政署**：全港街燈 / 燈柱位置。
  - **HKO 天文台**：18 區實時雨量圖層 ＋ 頂部實時天氣警告條。
- **工程聯動體驗**：
  - 撳任何新聞事件或地圖任何一點 → 即時顯示 **WGS84 ＋ HK80 網格坐標** ＋ **路政署最近燈柱編號及距離**。
  - 新聞卡片提供 **「⚡ 一鍵開相關部門圖層」**（例如爆水管自動開 WSD/DSD、山泥傾瀉自動開 CEDD 斜坡）。
  - 支援**本地匯入自訂 GeoJSON / KML**（不上傳伺服器，方便疊加內部 1:1000 水管圖或地盤界線）。
- **更新頻率與緊急模式**：
  - 平時 **GitHub Actions 每 2 小時**自動抓取新聞（`info.gov.hk`、運輸署特別交通消息、RTHK、Google News HK）→ **Gemini AI** 抽地點/分類/摘要 → **地政總署 ALS API** 定位 → **HyD WFS** 配對最近燈柱。
  - 頂部提供 **「🚨 5 分鐘快刷」** 開關掣，有需要時即時切入 5 分鐘刷新模式。
  - 政府地圖圖層由 **GitHub Actions 每月 1 號**自動同步快取並更新時間戳。

---

## 快速本地預覽（Windows）
因為瀏覽器安全限制（`fetch` 本地 JSON），請勿直接雙擊 `index.html`，用以下任一方法即可喺本地開嚟試：
1. **VS Code**：安裝 *Live Server* 擴充功能 → 右鍵 `index.html` → *Open with Live Server*。
2. **PowerShell（免裝任何軟件）**：直接用 GitHub Pages 部署最方便，或者裝 Python 後喺 `wiser` 資料夾執行：
   ```powershell
   python -m http.server 8080
   ```
   然後瀏覽器開 `http://localhost:8080`。

---

## 免費部署到 GitHub Pages（一條 Link 手機/電腦即睇）

1. 喺 [GitHub](https://github.com/new) 建立一個新公開 Repository（例如叫 `wiser`）。
2. 將成個 `wiser` 資料夾內所有檔案上傳（push）到該 Repo。
3. **開啟 GitHub Pages**：
   - 進入 Repo → **Settings** → **Pages**
   - Source 揀 **Deploy from a branch** → Branch 揀 `main` / `/ (root)` → **Save**。
   - 約 1 分鐘後會得到公開網址：`https://<你的用戶名>.github.io/wiser/`（WhatsApp Share 俾人手機/電腦即開即用，亦可以加到手機主畫面當 App 用）。
4. **設定 Gemini API Key（免費額度，提升新聞抽地點與摘要準確度）**：
   - 到 [Google AI Studio](https://aistudio.google.com/apikey) 免費建立 API Key。
   - 進入 GitHub Repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**
   - Name 填 `GEMINI_API_KEY`，Value 貼上你嘅 Key → **Add secret**。
5. **手動試跑一次排程**：
   - 進入 Repo → **Actions** → 揀 **Update Wiser HK News** → 撳 **Run workflow**，之後就會自動每 2 小時更新一次！

---

## 選配：開啟 5 分鐘緊急模式全實時新聞（免費 Cloudflare Worker）
1. 登入免費 [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create Worker**。
2. 貼上 [`worker/cloudflare-worker.js`](worker/cloudflare-worker.js) 嘅內容並點擊 **Deploy**。
3. 將產生嘅 Worker URL 貼入 [`js/config.js`](js/config.js) 入面嘅 `workerProxyUrl` 即可。

---

## 第二期擴展路線：Facebook / LIHKG / Instagram 社交媒體與討論區
系統已經喺 [`scripts/sources/social_stub.py`](scripts/sources/social_stub.py) 預留咗標準 `RawNewsItem` 插件介面：
- **LIHKG 連登**：可接駁公開熱門/時事台關鍵字搜尋（爆水管、水浸、封路、停電、塌樹），經 RSSHub 或 API 代理轉成 `RawNewsItem`。
- **Facebook 公開專頁 / 群組**（如香港突發事故報料區、馬路的事討論區）：可透過 Apify / RSSHub 定時抓取公開貼文。
- **Instagram 公開標籤 / 地點**：可透過 Apify / RSSHub 抓取突發事件標籤。
- 所有社交媒體來源都會自動經過同一條 **Gemini AI 過濾假消息＋抽地點 → ALS 官方定位 → 路政署燈柱配對** 管線，喺地圖上以專屬來源標示顯示。
