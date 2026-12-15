import { GoogleGenAI } from '@google/genai';
import type {
  MarketRegime,
  PortfolioExposureSummary,
  UnifiedStockSignal,
} from '../types/warRoom';

export function buildWeeklyGeminiPrompt(
  regime: MarketRegime,
  signals: UnifiedStockSignal[],
  exposure: PortfolioExposureSummary
): string {
  const today = new Date().toISOString().slice(0, 10);
  const p0 = signals.filter((s) => s.bucket === 'P0_URGENT');
  const p1 = signals.filter((s) => s.bucket === 'P1_LEFT_BUY');
  const p2 = signals.filter((s) => s.bucket === 'P2_RIGHT_BREAKOUT');
  const p4 = signals.filter((s) => s.bucket === 'P4_BLOCKED');

  const fmtList = (arr: UnifiedStockSignal[]) =>
    arr.length === 0
      ? '（無）'
      : arr
          .map(
            (s) =>
              `- ${s.symbol} (${s.name})：現價 ${s.livePrice.toFixed(2)}｜${s.headlineAction}`
          )
          .join('\n');

  return `請幫我更新本週（${today}）的「雙軌投資三份 Google 試算表」，並依照我現有的表格欄位格式輸出可貼上的更新內容與策略診斷：

【目前大盤環境】
- 市場燈號：${regime.lightLabel}（建議上限 ${regime.exposureCapMin}%-${regime.exposureCapMax}%）
- 上期台股融資維持率：${regime.twMarginRatioPct}%
- 目前實戰總曝險：${exposure.totalExposurePct.toFixed(1)}%

【戰情室即時分流摘要】
1. 🚨 P0 緊急防守／停損警戒：
${fmtList(p0)}

2. 🎯 P1 左側 4M 甜蜜買點（已過濾紅旗）：
${fmtList(p1)}

3. 🚀 P2 右側動能蓄勢／突破（含紅燈限倉註記）：
${fmtList(p2)}

4. 🛑 P4 紀律攔截區（紅旗 / 超漲 +5% / 警示）：
${fmtList(p4)}

請幫我：
1. 檢核本週台美股大盤是否仍在 50MA/200MA 下方，更新「市場燈號與融資維持率」。
2. 更新「右側 10 檔合格清單」與「近 4 週 VCP 演進」，若有未來 14 天財報或跌破停損者請剔除轉觀察。
3. 更新「左側 21 檔 Rule #1 & 4M 清單」現價，並特別檢查 NVDA 的 4M 管理層／10-Q 內控紅旗是否已解除。`;
}

export async function generateGeminiBriefing(
  apiKey: string,
  model: string,
  regime: MarketRegime,
  signals: UnifiedStockSignal[],
  exposure: PortfolioExposureSummary
): Promise<string> {
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  const prompt = `你是一位嚴格執行「右側 VCP 突破 + 左側 Rule #1 & 4M 價值投資」的機構級投資策略幕僚。請用繁體中文、精簡條列式（300 字內），根據以下即時戰情給出今日最重要的 3 個紀律行動建議（若 NVDA 仍在 P4 紅旗攔截區，請明確提醒不可因便宜而誤買）：

大盤：${regime.lightLabel}｜上限 ${regime.exposureCapMin}%-${regime.exposureCapMax}%｜目前總曝險 ${exposure.totalExposurePct.toFixed(1)}%
P0 緊急：${signals.filter((s) => s.bucket === 'P0_URGENT').map((s) => s.symbol).join(', ') || '無'}
P1 左側甜蜜：${signals.filter((s) => s.bucket === 'P1_LEFT_BUY').map((s) => `${s.symbol}(${s.livePrice})`).join(', ') || '無'}
P2 右側突破：${signals.filter((s) => s.bucket === 'P2_RIGHT_BREAKOUT').map((s) => `${s.symbol}(${s.livePrice})`).join(', ') || '無'}
P4 紀律攔截：${signals.filter((s) => s.bucket === 'P4_BLOCKED').map((s) => `${s.symbol}:${s.headlineAction}`).join('；') || '無'}`;

  const response = await ai.models.generateContent({
    model: model || 'gemini-2.5-flash',
    contents: prompt,
  });

  return response.text ?? '（無法取得 AI 回覆）';
}
