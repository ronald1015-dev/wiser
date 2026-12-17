# Wiser HK 5 分鐘免費公開上線指南（GitHub Pages + GitHub Desktop）

永久 **$0 費用**、自動 HTTPS、每 2 小時自動抓香港 10 大媒體＋社交媒體新聞、每月自動同步 CSDI 政府圖層，一條公開 Link WhatsApp Share 俾任何人手機／電腦即開即睇！

---

## 第 1 步：準備免費 GitHub 帳號 & 安裝 GitHub Desktop（如已有可跳過）
1. 到 [https://github.com/signup](https://github.com/signup) 免費註冊帳號。
2. 到 [https://desktop.github.com](https://desktop.github.com) 下載並安裝 **GitHub Desktop**，開啟後登入你嘅 GitHub 帳號。

---

## 第 2 步：一鍵發佈 `wiser` 資料夾上 GitHub
1. 打開 **GitHub Desktop** → 左上角 **File** → **Add local repository...**
2. 揀選呢個資料夾：`C:\Users\User\Documents\wiser`
3. 如果彈出提示「This directory does not appear to be a Git repository」，點擊藍色字 **create a repository** → 名稱填 `wiser` → 按 **Create Repository**。
4. 按頂部藍色按鈕 **Publish repository**：
   - Name：`wiser`
   - **取消勾選** `Keep this code private`（免費 GitHub Pages 需要設為 Public）
   - 按 **Publish repository**！

---

## 第 3 步：開啟公開網址（GitHub Pages）
1. 用瀏覽器打開你剛剛發佈嘅 Repo（`https://github.com/<你的用戶名>/wiser`）。
2. 點擊上方 **Settings** → 左邊選單點擊 **Pages**。
3. 喺 **Build and deployment** 下：
   - **Source**：揀 `Deploy from a branch`
   - **Branch**：揀 `main`、資料夾揀 `/ (root)` → 按 **Save**。
4. 等約 **1 分鐘**重新整理頁面，頂部就會出現你嘅永久免費公開網址：
   > **`https://<你的用戶名>.github.io/wiser/`**

   （以後 WhatsApp 掟條 Link 出去，任何人手機或電腦有上網就即刻睇到！）

---

## 第 4 步：開啟每 2 小時自動抓新聞（Actions 權限 ＋ 選配免費 Gemini AI）
1. 喺 GitHub Repo 頁面點擊 **Settings** → **Actions** → **General**：
   - 拉到底部 **Workflow permissions** → 揀 **Read and write permissions** → 按 **Save**（俾自動機器人寫入更新好嘅 `news.geojson`）。
2. **（強烈推薦，免費提升 AI 抽地點同摘要準確度）**：
   - 去 [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) 免費按 **Create API key** 複製 Key。
   - 返去 GitHub Repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**：
     - Name：`GEMINI_API_KEY`
     - Secret：貼上你嘅 API Key → 按 **Add secret**。
3. **立即手動試跑一次**：
   - 點擊上方 **Actions** 分頁 → 左邊揀 **Update Wiser HK News (Every 2 Hours)** → 右邊按 **Run workflow** → 綠色 **Run workflow**。
   - 跑完變綠色勾號後，以後就會 **24/7 每 2 小時自動更新**！

---

## 日常維護（零難度）
- **教識系統新地點**：喺網頁撳 **`💾 學習字典`** 下載 `location_corrections.json`，覆蓋入 `C:\Users\User\Documents\wiser\data\location_corrections.json`，再打開 **GitHub Desktop** 撳 **Commit to main** → **Push origin**，1 分鐘後全網即時生效！
- **手機當 App 用**：喺 iPhone Safari 按「分享 → 加入主畫面」或 Android Chrome 按「安裝應用程式」，即變全螢幕 App。
