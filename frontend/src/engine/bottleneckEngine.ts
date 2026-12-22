import type {
  BottleneckEtfTag,
  BottleneckWatchItem,
  CandlePoint,
  IndustryEtfBenchmarkConfig,
  IndustryEtfRadarItem,
  IndustrySignalStatus,
  LiveQuote,
} from '../types/warRoom';
import { analyzeVcpBollingerFib } from './vcpTechnicalEngine';

export const NON_AI_BENCHMARK_ETFS: IndustryEtfBenchmarkConfig[] = [
  {
    symbol: 'GRID',
    name: 'First Trust NASDAQ Clean Edge Smart Grid',
    trackLabel: '電網配電與輸電瓶頸',
    focusSummary: '變壓器、配電開關設備、電網工程與電力控制硬體',
    coreHoldings: ['PWR', 'ETN', 'HUBB', 'JCI'],
    twMappingHint: '台股重電變壓器、配電盤、高壓線纜族群',
  },
  {
    symbol: 'ITA',
    name: 'iShares U.S. Aerospace & Defense',
    trackLabel: '國防航太與軍工安規',
    focusSummary: '發動機維修、航太高階鍛造件、國防防空系統',
    coreHoldings: ['GE', 'HWM', 'RTX', 'TDG'],
    twMappingHint: '台股航太精密鍛件、軍工無人機、低軌衛星地面終端',
  },
  {
    symbol: 'PAVE',
    name: 'Global X U.S. Infrastructure',
    trackLabel: '非老 AI 工業與能源基建',
    focusSummary: '工業流體控制、自動化機電、實體製造業回流基建',
    coreHoldings: ['PH', 'EMR', 'FAST', 'ROK'],
    twMappingHint: '台股工業自動化機電、特化耗材、先進封裝量測檢測',
  },
];

export function isPlaceholderSymbol(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (/範例|待填|\[|\]/.test(s)) return true;
  return false;
}

export function inferSourceEtf(catalystTag: string, notes = ''): BottleneckEtfTag {
  const tagUpper = String(catalystTag || '').toUpperCase();
  const combined = `${tagUpper} ${String(notes || '').toUpperCase()}`;
  if (/\(GRID\)|\bGRID\b/.test(combined)) return 'GRID';
  if (/\(ITA\)|\bITA\b/.test(combined)) return 'ITA';
  if (/\(PAVE\)|\bPAVE\b/.test(combined)) return 'PAVE';
  if (/電網|配電|輸電/.test(combined)) return 'GRID';
  if (/航太|國防|軍工|衛星/.test(combined)) return 'ITA';
  if (/工業|自動化|基建|流體/.test(combined)) return 'PAVE';
  return 'OTHER';
}

export function computeDaysSinceDate(isoDate: string, todayIso?: string): number {
  const clean = String(isoDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 0;
  const start = new Date(`${clean}T00:00:00Z`).getTime();
  const refStr = todayIso ? todayIso.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const end = new Date(`${refStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.floor((end - start) / 86400000);
}

export function enrichBottleneckItem(
  item: BottleneckWatchItem,
  todayIso?: string
): BottleneckWatchItem {
  const daysInSeed = item.seedAddedDate
    ? computeDaysSinceDate(item.seedAddedDate, todayIso)
    : item.daysInSeed;
  const isExpired90d = item.pool === 'SEED' && daysInSeed >= 90;
  const isApproaching90d = item.pool === 'SEED' && daysInSeed >= 75 && daysInSeed < 90;
  const status90dLabel = isExpired90d
    ? '⚠️滿90天檢討淘汰'
    : item.pool === 'ACTIVE'
    ? '現役觀察中'
    : isApproaching90d
    ? `⏳ 剩 ${90 - daysInSeed} 天到期`
    : '正常追蹤';
  const isEventWhitelist =
    item.isEventWhitelist || /事件驅動白名單|Event-Only/i.test(item.notes);

  return {
    ...item,
    daysInSeed,
    isExpired90d,
    isApproaching90d,
    status90dLabel,
    isEventWhitelist,
  };
}

function calcTrailingReturnPct(sortedCandles: CandlePoint[], lookback: number): number | null {
  if (sortedCandles.length <= lookback) return null;
  const latest = sortedCandles[sortedCandles.length - 1]?.close;
  const base = sortedCandles[sortedCandles.length - 1 - lookback]?.close;
  if (!latest || !base || base <= 0) return null;
  return ((latest - base) / base) * 100;
}

export function calcRelativeStrengthVsBenchmark(
  stockCandles: CandlePoint[],
  benchCandles: CandlePoint[]
): {
  ret20Pct: number | null;
  ret60Pct: number | null;
  rs20DiffPct: number | null;
  rs60DiffPct: number | null;
  formattedRs: string;
} {
  const sSorted = [...stockCandles].sort((a, b) => a.time.localeCompare(b.time));
  const bSorted = [...benchCandles].sort((a, b) => a.time.localeCompare(b.time));

  const ret20Pct = calcTrailingReturnPct(sSorted, 20);
  const ret60Pct = calcTrailingReturnPct(sSorted, 60);
  const bench20Pct = calcTrailingReturnPct(bSorted, 20);
  const bench60Pct = calcTrailingReturnPct(bSorted, 60);

  const rs20DiffPct =
    ret20Pct !== null && bench20Pct !== null ? ret20Pct - bench20Pct : null;
  const rs60DiffPct =
    ret60Pct !== null && bench60Pct !== null ? ret60Pct - bench60Pct : null;

  const fmt = (v: number | null) =>
    v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;

  const formattedRs =
    rs20DiffPct === null && rs60DiffPct === null
      ? '—'
      : `20D ${fmt(rs20DiffPct)} / 60D ${fmt(rs60DiffPct)}`;

  return {
    ret20Pct,
    ret60Pct,
    rs20DiffPct,
    rs60DiffPct,
    formattedRs,
  };
}

export function evaluateIndustryEtfRadar(
  config: IndustryEtfBenchmarkConfig,
  etfCandles: CandlePoint[],
  spyCandles: CandlePoint[],
  liveQuote?: LiveQuote
): IndustryEtfRadarItem {
  const sorted = [...etfCandles].sort((a, b) => a.time.localeCompare(b.time));
  const tech = analyzeVcpBollingerFib(sorted);
  const rs = calcRelativeStrengthVsBenchmark(sorted, spyCandles);

  const latestClose = sorted.length > 0 ? sorted[sorted.length - 1].close : 0;
  const prevClose = sorted.length > 1 ? sorted[sorted.length - 2].close : latestClose;
  const price = liveQuote?.price && liveQuote.price > 0 ? liveQuote.price : latestClose;
  const changePct =
    liveQuote?.changePct !== undefined
      ? liveQuote.changePct
      : prevClose > 0 && latestClose > 0
      ? ((latestClose - prevClose) / prevClose) * 100
      : undefined;

  const emaTrendOk = tech?.emaTrendOk ?? false;
  const aboveEma50 = Boolean(tech?.ema50 !== null && tech && tech.latestClose > tech.ema50);
  const bbwPct = tech?.bbwPct ?? null;
  const squeezeActive = tech?.squeezeActive ?? false;
  const volRatio20 = tech?.volRatio20 ?? null;
  const pineBreakoutCond = tech?.pineBreakoutCond ?? false;
  const vcpMonitorState = tech?.vcpMonitorState ?? 'TREND_NOT_READY';

  let status: IndustrySignalStatus = 'WEAK';
  let statusLabel = '⚪ 動能偏弱';
  let actionHint = '跌破 50EMA 或落後大盤，暫不主動加碼此賽道';

  if (
    pineBreakoutCond ||
    (emaTrendOk &&
      ((rs.rs20DiffPct !== null && rs.rs20DiffPct > 0) ||
        (rs.rs60DiffPct !== null && rs.rs60DiffPct > 0)))
  ) {
    status = 'LEADING';
    statusLabel = pineBreakoutCond ? '🟢 突破領漲' : '🟢 強勢領漲';
    actionHint = pineBreakoutCond
      ? 'ETF 觸發 BBW 放量突破，優先檢視現役主池與台股對應供應鏈'
      : '多頭排列且跑贏 SPY，資金正流入此非老 AI 賽道';
  } else if ((emaTrendOk || aboveEma50) && (squeezeActive || (bbwPct !== null && bbwPct <= 20))) {
    status = 'SQUEEZE';
    statusLabel = '🔵 擠壓蓄勢';
    actionHint = '波動率壓縮待變盤，留意中段班權重上調與成分股突破';
  } else if (aboveEma50) {
    status = 'NEUTRAL';
    statusLabel = '🟡 區間整理';
    actionHint = '守穩 50EMA 之上整理，維持追蹤現役主池個股結構';
  }

  return {
    symbol: config.symbol,
    name: config.name,
    trackLabel: config.trackLabel,
    price,
    changePct,
    ret20Pct: rs.ret20Pct,
    ret60Pct: rs.ret60Pct,
    rs20VsSpy: rs.rs20DiffPct,
    rs60VsSpy: rs.rs60DiffPct,
    emaTrendOk,
    aboveEma50,
    bbwPct,
    squeezeActive,
    volRatio20,
    pineBreakoutCond,
    vcpMonitorState,
    status,
    statusLabel,
    actionHint,
    twMappingHint: config.twMappingHint,
    coreHoldings: config.coreHoldings,
    updatedAt: new Date().toISOString(),
  };
}

export const BOTTLENECK_WEEKLY_PROMPT = `你是一位兼具產業瓶頸研究與右側動能交易紀律的分析師。請針對【輸入市場：台股 / 美股】執行「非老 AI 新興瓶頸產業」每週掃描（追蹤底稿 ETF：GRID 電網配電 / ITA 國防航太 / PAVE 工業基建）。

【步驟 1：反故事防火牆（強制排除）】
凡符合以下任一條件者，不得進入主池（Active Pool），僅可標記為「Seed / 排除」並簡述原因：
1. 近兩季營收無實質放量（YoY < 20%），主要依賴送樣、MOU、遠期量產敘事（如早期 QS / SLDP 模式）。
2. 缺乏明確未來 2～4 季出貨／擴產時程，或仍持續依賴股權稀釋募資補現金流。
3. 僅屬新聞熱門概念，找不到「交期拉長、CapEx 上修、Backlog 創高、認證／安規門檻」之任一硬約束。

【步驟 2：8 分制瓶頸純度評分卡（每項 0～2 分，≥ 6 分才准進 Active Pool）】
- 營收／訂單能見度：0=靠 MOU/無穩定營收；1=單季跳升待驗證；2=Backlog 跨年、YoY 加速
- 定價權：0=價格戰/代工弱；1=局部調價；2=交期拉長帶動全面漲價
- 替代難度：0=轉換成本低；1=認證長但已有二供；2=認證＋安規＋產能雙門檻
- 資本消耗節奏：0=持續稀釋募資；1=營運現金流收斂；2=自給自足或擴產即轉營收

【步驟 3：輸出格式（對齊《【新興瓶頸產業雷達】雙池追蹤清單》）】
1. 三大基準 ETF（GRID / ITA / PAVE）第 11～30 名權重連續攀升且營收 YoY 加速之候選股。
2. 標的評分表：代號｜名稱｜市場｜瓶頸標籤｜池別(ACTIVE/SEED/WATCH)｜營收YoY(%)｜4項得分與總分｜台股供應鏈對照。
3. 本週淘汰清單：SEED 池滿 90 天仍未放量且 RS 落後大盤之標的。`;
