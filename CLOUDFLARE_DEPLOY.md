# Wiser HK — Bloomberg 級 3 分鐘實時引擎部署指南（Cloudflare Workers + KV）

**永久 $0 免費（免信用卡，每日 100,000 次請求，香港邊緣機房 0ms 冷啟動）**：
- 每 **3 分鐘**自動並行掃描全港高速媒體（HK01 / Now / RTHK / 運輸署 / 政府公報 / 明報 / Yahoo / on.cc / TVB / 星島 / 社交報料）
- 網頁內撳 **`即刻打撈`** 直接喺 **~3 秒內** 即場重掃全港媒體更新地圖，**完全唔使跳去 GitHub**
- 網頁開著每 **30 秒**靜默同步，有 **`P1 緊急`** 突發即時彈出 Bloomberg 式 **Breaking 快訊橫幅**
- 選配免費 **Telegram Bot**，無開網頁電話都會喺 3 分鐘內收到 `P1` 警報

---

## 第 1 步：開免費 Cloudflare 帳號 & 建立 KV 資料庫（1 分鐘）
1. 到 [https://dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) 註冊免費帳號（免費版**唔需要填信用卡**）。
2. 登入後，左邊選單點擊 **Storage & Databases → Workers KV**。
3. 點擊 **Create a namespace** → Name 填 **`WISER_KV`** → 按 **Add**。

---

## 第 2 步：貼上實時引擎並部署（1 分鐘）
1. 左邊選單點擊 **Compute (Workers) → Workers & Pages** → 按 **Create** → 揀 **Create Worker**。
2. Name 填 **`wiser-realtime`** → 按 **Deploy**。
3. 部署完之後按右上角 **Edit code** → **全選刪除**入面原本嘅範例碼 → 完整貼上你電腦入面 [`worker/cloudflare-worker.js`](worker/cloudflare-worker.js) 嘅內容 → 按右上角 **Deploy**！
4. 複製畫面顯示嘅 Worker 網址（例如：`https://wiser-realtime.<你的子網域>.workers.dev`）。

---

## 第 3 步：綁定 KV 資料庫 ＋ 開啟「每 3 分鐘」自動打撈（1 分鐘）
1. 喺 `wiser-realtime` Worker 頁面按 **Settings**：
   - **Bindings → Add → KV namespace**：
     - Variable name：**`WISER_KV`**（必須完全一致大階）
     - KV namespace：揀第 1 步建立嘅 **`WISER_KV`** → **Save**。
   - **Triggers → Cron Triggers → Add Cron Trigger**：
     - 輸入：**`*/3 * * * *`**（即每 3 分鐘自動並行打撈一次）→ **Add Trigger**。
   - **（推薦，免費 AI 加持）Variables and Secrets → Add**：
     - Type 揀 **Secret**，Name 填 **`GEMINI_API_KEY`**，貼上你喺 [aistudio.google.com/apikey](https://aistudio.google.com/apikey) 申請嘅免費 Key → **Save**。
   - **（選配手機 P1 緊急警報）** 加多兩個 Secret：`TELEGRAM_BOT_TOKEN` 同 `TELEGRAM_CHAT_ID`。

---

## 第 4 步：接通你嘅 Wiser 網站（10 秒）
1. 打開 `C:\Users\User\Documents\wiser\js\config.js`，將第 13 行改做你嘅 Worker 網址：
   ```js
   workerProxyUrl: "https://wiser-realtime.<你的子網域>.workers.dev",
   ```
2. 喺 **GitHub Desktop** 按 **Commit to main → Push origin**。
3. 等 1 分鐘打開 **https://ronald1015-dev.github.io/wiser/**：
   - 右上角狀態會自動變做 **`EDGE 3M`**！
   - 撳 **`即刻打撈`** 就會**直接喺網頁內約 3 秒完成全港媒體重掃**，完全唔使再跳去 GitHub！
