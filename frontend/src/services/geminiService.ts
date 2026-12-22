import { GoogleGenAI } from '@google/genai';
import type {
  BottleneckWatchItem,
  IndustryEtfRadarItem,
  MarketRegime,
  PortfolioExposureSummary,
  UnifiedStockSignal,
} from '../types/warRoom';

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const GEMINI_MODEL_OPTIONS: Array<{
  id: string;
  label: string;
  description: string;
}> = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium（最新推薦）',
    description: 'Google 2026 年 12 月最新高效能主力模型，支援 1M 上下文與更低輸出消耗',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen（穩定平衡）',
    description: '兼顧速度與推論品質；若遇限流或 404 自動備援切換 Flash-Lite',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite（極速高免費額度）',
    description: '最高免費額度與超低延遲，適合日常快速戰報摘要',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon（深度策略推論）',
    description: '高階綜合推論，適合複雜雙軌衝突與 4M 護城河拆解',
  },
];

export function normalizeGeminiModel(model?: string): string {
  const m = (model ?? '').trim();
  if (!m || m === 'gemini-2.5-flash' || m === 'models/gemini-2.5-flash') {
    return DEFAULT_GEMINI_MODEL;
  }
  return m.replace(/^models\//, '');
}

export async function fetchAvailableGeminiModels(
  apiKey: string
): Promise<Array<{ id: string; displayName: string }>> {
  const key = apiKey.trim();
  if (!key) throw new Error('請先輸入 Gemini API Key');

  const collected = new Map<string, { id: string; displayName: string }>();
  let pageToken = '';

  for (let page = 0; page < 10; page++) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=200${tokenParam}&key=${encodeURIComponent(
      key
    )}`;
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`無法取得模型列表 (HTTP ${resp.status})`);
    }
    const json = (await resp.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
      }>;
      nextPageToken?: string;
    };

    for (const m of json.models ?? []) {
      if (!m.name) continue;
      if (!(m.supportedGenerationMethods ?? []).includes('generateContent')) continue;
      const id = m.name.replace(/^models\//, '');
      const text = `${id} ${m.displayName ?? ''}`;
      if (!/gemini|helium|neon|hydrogen|carbon|gemma/i.test(text)) continue;
      if (/embedding|imagen|veo|aqa/i.test(id)) continue;
      if (!collected.has(id)) {
        collected.set(id, {
          id,
          displayName: m.displayName || id,
        });
      }
    }

    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }

  return [...collected.values()].sort((a, b) => {
    const aHe = a.id.includes('helium') ? 1 : 0;
    const bHe = b.id.includes('helium') ? 1 : 0;
    if (aHe !== bHe) return bHe - aHe;
    return b.id.localeCompare(a.id);
  });
}

export function buildWeeklyGeminiPrompt(
  regime: MarketRegime,
  signals: UnifiedStockSignal[],
  exposure: PortfolioExposureSummary,
  bottleneckItems: BottleneckWatchItem[] = [],
  industryRadar: IndustryEtfRadarItem[] = []
): string {
  const today = new Date().toISOString().slice(0, 10);
  const p0 = signals.filter((s) => s.bucket === 'P0_URGENT');
  const p1 = signals.filter((s) => s.bucket === 'P1_LEFT_BUY');
  const p2 = signals.filter((s) => s.bucket === 'P2_RIGHT_BREAKOUT');
  const p4 = signals.filter((s) => s.bucket === 'P4_BLOCKED');
  const activeBn = bottleneckItems.filter((b) => b.pool === 'ACTIVE');
  const expiredSeed = bottleneckItems.filter((b) => b.pool === 'SEED' && b.daysInSeed >= 90);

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

請幫我依照 weekly-vcp-margin-tracker 與 vcp_bb_fib_pro 規範：
1. 檢核台美股大盤是否在 50MA/200MA 之上、融資維持率是否觸及 145%/140% 或 165%，並**在「每週籌碼與市場燈號」最下方新增（Append）本週一列**。
2. 更新「右側 10 檔精選（5 美 + 5 台，解除 AI 限制但單一細分族群上限 2 檔）」與「近 4 週 VCP 演進」：檢查 60–120 日布林帶壓縮 (Squeeze)、上軌開口與 ≥1.5x 量能、Fib 1.618 目標、Track A（20EMA）/ Track B（10EMA）分類、未來 14 日法說／財報／營收避雷，破停損者標記「🔴 觸及停損退回觀察」移出。
3. 更新「左側 21 檔 Rule #1 & 4M 清單」現價，檢核 Daily RSI(14) ≤ 30 與 5/10 EMA 止穩訊號，並特別確認 NVDA 的 4M 管理層／10-Q 內控紅旗是否解除。
4. 同步檢核第 4 張試算表「【新興瓶頸產業雷達】雙池追蹤清單」（目前 Active ${activeBn.length} 檔、滿 90 天待檢討 ${expiredSeed.length} 檔：${expiredSeed.map((x) => x.symbol).join(', ') || '無'}；三大 ETF 風向：${industryRadar.map((e) => `${e.symbol}:${e.statusLabel}`).join(' / ') || '請依 GRID / ITA / PAVE 檢核'}），淘汰滿 90 天仍未放量之 SEED 標的。`;
}

export async function generateGeminiBriefing(
  apiKey: string,
  model: string,
  regime: MarketRegime,
  signals: UnifiedStockSignal[],
  exposure: PortfolioExposureSummary,
  bottleneckItems: BottleneckWatchItem[] = [],
  industryRadar: IndustryEtfRadarItem[] = []
): Promise<{ text: string; usedModel: string; fellBack: boolean }> {
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  const expiredSeed = bottleneckItems.filter((b) => b.pool === 'SEED' && b.daysInSeed >= 90);
  const prompt = `你是一位嚴格執行「右側 VCP 突破 + 左側 Rule #1 & 4M 價值投資 + 非老 AI 新興瓶頸雷達」的機構級投資策略幕僚。請用繁體中文、精簡條列式（320 字內），根據以下即時戰情給出今日最重要的 3 個紀律行動建議（若 NVDA 仍在 P4 紅旗攔截區，請明確提醒不可因便宜而誤買；若有 SEED 滿 90 天或三大產業 ETF 轉強請一併點出）：

大盤：${regime.lightLabel}｜上限 ${regime.exposureCapMin}%-${regime.exposureCapMax}%｜目前總曝險 ${exposure.totalExposurePct.toFixed(1)}%
P0 緊急：${signals.filter((s) => s.bucket === 'P0_URGENT').map((s) => s.symbol).join(', ') || '無'}
P1 左側甜蜜：${signals.filter((s) => s.bucket === 'P1_LEFT_BUY').map((s) => `${s.symbol}(${s.livePrice})`).join(', ') || '無'}
P2 右側突破：${signals.filter((s) => s.bucket === 'P2_RIGHT_BREAKOUT').map((s) => `${s.symbol}(${s.livePrice})`).join(', ') || '無'}
P4 紀律攔截：${signals.filter((s) => s.bucket === 'P4_BLOCKED').map((s) => `${s.symbol}:${s.headlineAction}`).join('；') || '無'}
非老AI產業風向：${industryRadar.map((e) => `${e.symbol}(${e.statusLabel})`).join('｜') || '待掃描'}
瓶頸 SEED 滿90天淘汰提醒：${expiredSeed.map((s) => `${s.symbol}(${s.daysInSeed}天)`).join(', ') || '無'}`;

  const primaryModel = normalizeGeminiModel(model);

  try {
    const response = await ai.models.generateContent({
      model: primaryModel,
      contents: prompt,
    });
    return {
      text: response.text ?? '（無法取得 AI 回覆）',
      usedModel: primaryModel,
      fellBack: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const shouldFallback =
      primaryModel !== FALLBACK_GEMINI_MODEL &&
      /(429|404|NOT_FOUND|RESOURCE_EXHAUSTED|no longer available|quota)/i.test(msg);

    if (!shouldFallback) {
      throw err;
    }

    const fallbackResp = await ai.models.generateContent({
      model: FALLBACK_GEMINI_MODEL,
      contents: prompt,
    });
    return {
      text: fallbackResp.text ?? '（無法取得 AI 回覆）',
      usedModel: FALLBACK_GEMINI_MODEL,
      fellBack: true,
    };
  }
}
