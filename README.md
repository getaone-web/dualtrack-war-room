# 雙軌投資戰情室 · DualTrack War Room

將「右側 VCP 動能突破」、「左側 Rule #1 & 4M 價值獵殺」與「大盤籌碼紅綠燈」整合為一套**明亮編輯風 Bento 決策戰情室 PWA**，並搭配個人 Google Apps Script 與 Telegram Bot 主動盯盤推播，與 [StockPulse TW·US (`my-stock-terminal`)](https://getaone-web.github.io/my-stock-terminal/) 無縫協作。

## 功能亮點

- **作戰總覽（Mission Control）**：大盤紅綠燈、台股融資維持率（含 140% 斷頭警戒線）、個人實戰倉位水位對照上限、P0–P4 五級行動分流與雙軌交集雷達。
- **紀律守門員（Guardrails）**：
  - 4M 管理層／內控紅旗（如 `NVDA` 10-Q 缺失）自動攔截進 P4，不誤推買進。
  - 大盤紅燈期間自動加註「🔴 紅燈限倉 10%～20%」防呆標記並降權。
  - 右側超過 `Pivot +5%` 自動禁追攔截，持倉跌破停損升格 P0 緊急提醒。
- **左側 4M 估值沙盒**：即時拖動年限、MARR%、MOS 折數、AI 買點折數，全表動態重算。
- **持倉與 3-3-4 分批控倉**：支援左側 30% / 30% / 40% 分批進度與加權均價、右側波段損益與停損追蹤（僅存於本地瀏覽器與私人 Apps Script）。
- **戰術詳情抽屜**：內嵌 TradingView Lightweight Charts v5 迷你 K 線，直接繪製 Pivot、+5%、停損、20EMA、合理價、7 折、5 折、成本均價水平線，一鍵跳轉 `my-stock-terminal`。
- **私人 Google Apps Script + Telegram Bot**：免費背景盯盤、盤中急件觸價去重推播、台股 14:00／美股 06:30 每日精簡戰報。

## 本機開發

```bash
cd frontend
npm install
npm run dev
```

## 測試與建置

```bash
cd frontend
npm run typecheck
npm run test -- --run
npm run build
```

## Google Apps Script 與 Telegram 設定

請參閱 [`gas/SETUP_GUIDE.md`](./gas/SETUP_GUIDE.md)。
