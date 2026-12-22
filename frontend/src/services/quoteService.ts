import {
  NON_AI_BENCHMARK_ETFS,
  evaluateIndustryEtfRadar,
} from '../engine/bottleneckEngine';
import type { CandlePoint, IndustryEtfRadarItem, LiveQuote } from '../types/warRoom';

interface QuoteConfig {
  gasUrl?: string;
  gasToken?: string;
  workerUrl?: string;
}

const QUOTE_CACHE_KEY = 'dualtrack_quote_cache_v1';

interface CachedQuoteMap {
  cachedAt: number;
  quotes: Record<string, LiveQuote>;
}

function readCachedQuotes(maxAgeMs: number): Record<string, LiveQuote> | null {
  try {
    const raw = localStorage.getItem(QUOTE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedQuoteMap;
    if (Date.now() - parsed.cachedAt < maxAgeMs) {
      return parsed.quotes;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedQuotes(quotes: Record<string, LiveQuote>): void {
  try {
    localStorage.setItem(
      QUOTE_CACHE_KEY,
      JSON.stringify({ cachedAt: Date.now(), quotes } satisfies CachedQuoteMap)
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

async function fetchUsQuotesCnbc(usSymbols: string[]): Promise<Record<string, LiveQuote>> {
  const out: Record<string, LiveQuote> = {};
  if (usSymbols.length === 0) return out;

  // CNBC supports batching comma-separated symbols
  const chunkSize = 20;
  for (let i = 0; i < usSymbols.length; i += chunkSize) {
    const chunk = usSymbols.slice(i, i + chunkSize);
    const url = `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(
      chunk.join(',')
    )}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`;

    try {
      const resp = await fetchWithTimeout(url, 8000);
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        FormattedQuoteResult?: {
          FormattedQuote?: Array<{
            symbol?: string;
            last?: string;
            previous_day_closing?: string;
            change?: string;
            change_pct?: string;
            ExtendedMktQuote?: {
              last?: string;
              change_pct?: string;
            };
          }>;
        };
      };

      const rows = json.FormattedQuoteResult?.FormattedQuote ?? [];
      for (const r of rows) {
        const sym = r.symbol?.toUpperCase();
        const price = Number(String(r.last ?? '').replace(/,/g, ''));
        if (!sym || !Number.isFinite(price) || price <= 0) continue;

        const prevClose = Number(String(r.previous_day_closing ?? '').replace(/,/g, ''));
        const changePct = Number(String(r.change_pct ?? '').replace(/[%+,]/g, ''));
        const extPrice = r.ExtendedMktQuote?.last
          ? Number(String(r.ExtendedMktQuote.last).replace(/,/g, ''))
          : undefined;
        const extPct = r.ExtendedMktQuote?.change_pct
          ? Number(String(r.ExtendedMktQuote.change_pct).replace(/[%+,]/g, ''))
          : undefined;

        out[sym] = {
          symbol: sym,
          price,
          prevClose: Number.isFinite(prevClose) ? prevClose : undefined,
          changePct: Number.isFinite(changePct) ? changePct : undefined,
          extendedPrice: extPrice && Number.isFinite(extPrice) ? extPrice : undefined,
          extendedChangePct: extPct && Number.isFinite(extPct) ? extPct : undefined,
          updatedAt: new Date().toISOString(),
          source: 'cnbc',
        };
      }
    } catch {
      // Graceful fallback
    }
  }
  return out;
}

async function fetchTwQuotesFinMind(twSymbols: string[]): Promise<Record<string, LiveQuote>> {
  const out: Record<string, LiveQuote> = {};
  if (twSymbols.length === 0) return out;

  const startDate = new Date(Date.now() - 10 * 86400 * 1000).toISOString().slice(0, 10);

  await Promise.all(
    twSymbols.map(async (sym) => {
      const code = sym.replace(/\.TWO?$/i, '');
      const url = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=${encodeURIComponent(
        code
      )}&start_date=${startDate}`;
      try {
        const resp = await fetchWithTimeout(url, 7000);
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          data?: Array<{ date: string; close: number; spread?: number }>;
        };
        const rows = json.data ?? [];
        if (rows.length === 0) return;
        const latest = rows[rows.length - 1];
        const prev = rows.length >= 2 ? rows[rows.length - 2] : undefined;
        if (!Number.isFinite(latest.close) || latest.close <= 0) return;
        const changePct =
          prev && prev.close > 0 ? ((latest.close - prev.close) / prev.close) * 100 : undefined;
        out[sym] = {
          symbol: sym,
          price: latest.close,
          prevClose: prev?.close,
          changePct,
          updatedAt: new Date().toISOString(),
          source: 'finmind',
        };
      } catch {
        // Ignore per-symbol network failure
      }
    })
  );

  return out;
}

export async function fetchLiveQuotes(
  symbols: string[],
  config: QuoteConfig,
  forceRefresh = false
): Promise<Record<string, LiveQuote>> {
  if (!forceRefresh) {
    const cached = readCachedQuotes(3 * 60 * 1000);
    if (cached && Object.keys(cached).length > 0) {
      return cached;
    }
  }

  // Priority 1: User's private GAS proxy (zero CORS, Yahoo + TWSE MIS)
  if (config.gasUrl && config.gasToken) {
    try {
      const url = `${config.gasUrl}?action=quotes&symbols=${encodeURIComponent(
        symbols.join(',')
      )}&token=${encodeURIComponent(config.gasToken)}`;
      const resp = await fetchWithTimeout(url, 12000);
      if (resp.ok) {
        const json = (await resp.json()) as { ok?: boolean; quotes?: Record<string, LiveQuote> };
        if (json.ok && json.quotes && Object.keys(json.quotes).length > 0) {
          writeCachedQuotes(json.quotes);
          return json.quotes;
        }
      }
    } catch {
      // Fall through to zero-config endpoints
    }
  }

  // Priority 2: Zero-config CNBC (US) + FinMind (TW)
  const usSymbols = symbols.filter((s) => !s.endsWith('.TW') && !s.endsWith('.TWO'));
  const twSymbols = symbols.filter((s) => s.endsWith('.TW') || s.endsWith('.TWO'));

  const [usQuotes, twQuotes] = await Promise.all([
    fetchUsQuotesCnbc(usSymbols),
    fetchTwQuotesFinMind(twSymbols),
  ]);

  const merged = { ...usQuotes, ...twQuotes };
  if (Object.keys(merged).length > 0) {
    writeCachedQuotes(merged);
  }
  return merged;
}

function aggregateWeeklyCandles(daily: CandlePoint[]): CandlePoint[] {
  const buckets = new Map<string, CandlePoint>();
  for (const d of daily) {
    const dt = new Date(`${d.time}T00:00:00Z`);
    const day = dt.getUTCDay();
    const diffToMon = (day + 6) % 7;
    const monday = new Date(dt.getTime() - diffToMon * 86400 * 1000).toISOString().slice(0, 10);
    const prev = buckets.get(monday);
    if (!prev) {
      buckets.set(monday, { ...d, time: monday });
    } else {
      prev.high = Math.max(prev.high, d.high);
      prev.low = Math.min(prev.low, d.low);
      prev.close = d.close;
      prev.volume = (prev.volume ?? 0) + (d.volume ?? 0);
    }
  }
  return [...buckets.values()];
}

export async function fetchHistoricalCandles(
  symbol: string,
  timeframe: 'daily' | 'weekly',
  config: QuoteConfig
): Promise<{ candles: CandlePoint[]; source: string; error?: string }> {
  const isTw = symbol.endsWith('.TW') || symbol.endsWith('.TWO');
  const daysBack = timeframe === 'weekly' ? 900 : 450;
  const startDate = new Date(Date.now() - daysBack * 86400 * 1000).toISOString().slice(0, 10);

  // Try worker Yahoo Finance proxy first if user configured it
  if (config.workerUrl) {
    try {
      const cleanWorker = config.workerUrl.replace(/\/+$/, '');
      const range = timeframe === 'weekly' ? '3y' : '2y';
      const interval = timeframe === 'weekly' ? '1wk' : '1d';
      const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        symbol
      )}?range=${range}&interval=${interval}`;
      const resp = await fetchWithTimeout(
        `${cleanWorker}/?url=${encodeURIComponent(targetUrl)}`,
        8000
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          chart?: {
            result?: Array<{
              timestamp?: number[];
              indicators?: {
                quote?: Array<{
                  open?: Array<number | null>;
                  high?: Array<number | null>;
                  low?: Array<number | null>;
                  close?: Array<number | null>;
                  volume?: Array<number | null>;
                }>;
              };
            }>;
          };
        };
        const res = json.chart?.result?.[0];
        const ts = res?.timestamp ?? [];
        const q = res?.indicators?.quote?.[0];
        if (ts.length > 0 && q) {
          const candles: CandlePoint[] = [];
          for (let i = 0; i < ts.length; i++) {
            const o = q.open?.[i];
            const h = q.high?.[i];
            const l = q.low?.[i];
            const c = q.close?.[i];
            if (o != null && h != null && l != null && c != null) {
              candles.push({
                time: new Date(ts[i] * 1000).toISOString().slice(0, 10),
                open: o,
                high: h,
                low: l,
                close: c,
                volume: q.volume?.[i] ?? 0,
              });
            }
          }
          if (candles.length > 0) {
            return { candles, source: 'worker-yahoo' };
          }
        }
      }
    } catch {
      // Fallback to FinMind
    }
  }

  // Priority 1.5: Private GAS Proxy (Yahoo Finance v8 server-side, zero CORS)
  if (config.gasUrl && config.gasToken) {
    try {
      const range = timeframe === 'weekly' ? '3y' : '2y';
      const interval = timeframe === 'weekly' ? '1wk' : '1d';
      const url = `${config.gasUrl.trim()}?action=candles&symbol=${encodeURIComponent(
        symbol
      )}&range=${range}&interval=${interval}&token=${encodeURIComponent(config.gasToken.trim())}`;
      const resp = await fetchWithTimeout(url, 12000);
      if (resp.ok) {
        const json = (await resp.json()) as {
          ok?: boolean;
          candles?: CandlePoint[];
        };
        if (json.ok && Array.isArray(json.candles) && json.candles.length > 0) {
          return { candles: json.candles, source: 'gas-yahoo' };
        }
      }
    } catch {
      // Fallback to FinMind
    }
  }

  // Zero-config FinMind fallback
  try {
    const dataset = isTw ? 'TaiwanStockPrice' : 'USStockPrice';
    const dataId = isTw ? symbol.replace(/\.TWO?$/i, '') : symbol;
    const url = `https://api.finmindtrade.com/api/v4/data?dataset=${dataset}&data_id=${encodeURIComponent(
      dataId
    )}&start_date=${startDate}`;
    const resp = await fetchWithTimeout(url, 9000);
    if (!resp.ok) {
      return { candles: [], source: 'finmind', error: `HTTP ${resp.status}` };
    }
    const json = (await resp.json()) as {
      data?: Array<{
        date: string;
        open: number;
        max?: number;
        high?: number;
        min?: number;
        low?: number;
        close: number;
        Trading_Volume?: number;
        volume?: number;
      }>;
    };
    const daily: CandlePoint[] = (json.data ?? [])
      .filter((r) => r.open > 0 && r.close > 0)
      .map((r) => ({
        time: r.date,
        open: r.open,
        high: r.max ?? r.high ?? r.close,
        low: r.min ?? r.low ?? r.close,
        close: r.close,
        volume: r.Trading_Volume ?? r.volume ?? 0,
      }));

    if (daily.length === 0) {
      return { candles: [], source: 'finmind', error: '查無近期 K 線資料（可改由 my-stock-terminal 查看）' };
    }

    return {
      candles: timeframe === 'weekly' ? aggregateWeeklyCandles(daily) : daily,
      source: 'finmind',
    };
  } catch (err) {
    return {
      candles: [],
      source: 'finmind',
      error: err instanceof Error ? err.message : 'K 線載入失敗',
    };
  }
}

export async function fetchIndustryRadarClientSide(
  config: QuoteConfig,
  quotes: Record<string, LiveQuote>
): Promise<IndustryEtfRadarItem[]> {
  const spyRes = await fetchHistoricalCandles('SPY', 'daily', config);
  const spyCandles = spyRes.candles;

  const etfResults = await Promise.all(
    NON_AI_BENCHMARK_ETFS.map(async (cfg) => {
      const res = await fetchHistoricalCandles(cfg.symbol, 'daily', config);
      return evaluateIndustryEtfRadar(cfg, res.candles, spyCandles, quotes[cfg.symbol]);
    })
  );

  return etfResults;
}
