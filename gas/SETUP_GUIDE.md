# Google Apps Script 與 Telegram Bot 部署指南

完成以下一次性設定（約 5 分鐘），即可讓戰情室自動讀取您的三份私人 Google 試算表，並在手機／電腦關閉網頁時持續透過 Telegram Bot 收到盤中觸價急件與每日收盤戰報。

---

## 步驟一：建立 Telegram Bot 與取得 Chat ID

1. 在 Telegram 搜尋 **`@BotFather`**，發送 `/newbot`。
2. 依提示輸入機器人名稱（例如 `雙軌投資戰情室`）與結尾為 `bot` 的帳號名稱。
3. 複製 BotFather 回傳的 **HTTP API Token**（格式如 `123456789:ABCdef...`）。
4. **重要**：主動打開您剛建立的機器人聊天室並點選 **Start**（或隨意發送一句 `hi`）。
5. 用瀏覽器打開以下網址取得您的個人 `chat.id`（將 `<YOUR_BOT_TOKEN>` 換成您的 Token）：
   `https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates`
   在回傳的 JSON 中找到 `"chat":{"id": 123456789}` 這串數字，即為您的 `TG_CHAT_ID`。

---

## 步驟二：建立 Google Apps Script 專案

1. 使用擁有這三份試算表權限的 Google 帳號，前往 [script.google.com](https://script.google.com/)，點選 **新專案**。
2. 將左側預設的 `Code.gs` 內容全數清空，完整貼上本資料夾中的 [`Code.gs`](./Code.gs)。
3. 點選左側齒輪 **專案設定** → 捲動至最下方 **指令碼屬性** → 新增以下 4 個屬性：
   - `API_SECRET`：自訂一組高強度隨機密碼（例如 `dt-warroom-2026-xyz`），**只有知道此密碼的人才能讀取您的橋接 API**。
   - `TG_BOT_TOKEN`：步驟一取得的 Telegram Bot Token。
   - `TG_CHAT_ID`：步驟一取得的個人數字 Chat ID。
   - `WAR_ROOM_URL`：您部署戰情室網頁的網址（例如 `https://getaone-web.github.io/dualtrack-war-room/`）。

---

## 步驟三：部署為 Web App

1. 點選右上角 **部署** → **新增部署作業**。
2. 類型選擇 **網頁應用程式 (Web App)**：
   - **執行身分**：選擇 **我 (Me)**（確保以您的權限讀取三張私人試算表）。
   - **誰可以存取**：選擇 **任何人 (Anyone)**（前端純靜態網頁才可跨網域呼叫；實際存取均受 `API_SECRET` 保護）。
3. 完成授權後，複製產生的 **網頁應用程式 URL**（結尾為 `/exec`）。

---

## 步驟四：啟用背景盯盤排程

1. 回到 Apps Script 編輯器，在上方函式下拉選單選擇 **`setupTriggers`**，點選 **執行**。
2. 首次執行會彈出 Google 權限授權（允許讀取試算表、對外連線 Telegram / Yahoo 報價、建立時間觸發器），核准後即自動建立：
   - 每 15 分鐘盤中檢查 (`checkIntradayAlerts`)
   - 每日台北時間 14:00 台股收盤戰報 (`sendDailyBriefingTW`)
   - 每日台北時間 06:30 美股收盤戰報 (`sendDailyBriefingUS`)

---

## 步驟五：連結戰情室網頁

1. 打開 **雙軌投資戰情室** → 切換至 **「同步與協作」** 分頁。
2. 貼上 **GAS Web App URL** 與 **API Secret Token**。
3. 點選 **「立即同步三張試算表」** 與 **「發送 Telegram 測試推播」**，確認手機馬上收到測試卡片即大功告成！
