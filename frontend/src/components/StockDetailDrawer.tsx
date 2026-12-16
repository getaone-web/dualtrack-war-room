import { ArrowSquareOut, Calculator, Check, Copy, Warning, X } from '@phosphor-icons/react';
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
} from 'lightweight-charts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  analyzeVcpBollingerFib,
  calculatePositionSize,
} from '../engine/vcpTechnicalEngine';
import { fetchHistoricalCandles } from '../services/quoteService';
import type {
  CandlePoint,
  ColorConvention,
  PortfolioExposureSummary,
  ThemeMode,
  UnifiedStockSignal,
} from '../types/warRoom';
import {
  formatPct,
  formatPrice,
  formatTwd,
  getDeltaColorClass,
  getMyStockTerminalUrl,
} from '../utils/formatters';

interface StockDetailDrawerProps {
  signal: UnifiedStockSignal | null;
  exposure: PortfolioExposureSummary;
  theme: ThemeMode;
  colorConvention: ColorConvention;
  gasUrl: string;
  gasToken: string;
  workerUrl: string;
  onClose: () => void;
  onGoToPortfolio: () => void;
}

export function StockDetailDrawer({
  signal,
  exposure,
  theme,
  colorConvention,
  gasUrl,
  gasToken,
  workerUrl,
  onClose,
  onGoToPortfolio,
}: StockDetailDrawerProps) {
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [timeframe, setTimeframe] = useState<'daily' | 'weekly'>('daily');
  const [candles, setCandles] = useState<CandlePoint[]>([]);
  const [chartState, setChartState] = useState<{
    loading: boolean;
    error?: string;
    source?: string;
  }>({ loading: false });
  const [copied, setCopied] = useState(false);

  // Chart overlay toggles
  const [showBb, setShowBb] = useState(true);
  const [showEma, setShowEma] = useState(true);
  const [showFib, setShowFib] = useState(true);

  // Position sizing state
  const [riskPct, setRiskPct] = useState(1.0);
  const [customEntry, setCustomEntry] = useState<string>('');
  const [customStop, setCustomStop] = useState<string>('');

  // Reset custom inputs when switching symbol
  useEffect(() => {
    setCustomEntry('');
    setCustomStop('');
    setCandles([]);
  }, [signal?.symbol]);

  // Close on Escape
  useEffect(() => {
    if (!signal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [signal, onClose]);

  // Fetch candles when symbol or timeframe changes
  useEffect(() => {
    if (!signal) return;
    let cancelled = false;
    setChartState({ loading: true });

    fetchHistoricalCandles(signal.symbol, timeframe, {
      gasUrl,
      gasToken,
      workerUrl,
    }).then((res) => {
      if (cancelled) return;
      setCandles(res.candles);
      if (res.candles.length === 0) {
        setChartState({
          loading: false,
          error: res.error ?? '暫無 K 線資料',
          source: res.source,
        });
      } else {
        setChartState({ loading: false, source: res.source });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [signal?.symbol, timeframe, gasUrl, gasToken, workerUrl]);

  const tech = useMemo(() => {
    if (!signal || candles.length === 0 || timeframe !== 'daily') return null;
    return analyzeVcpBollingerFib(candles, {
      sheetPivot: signal.rightAlert?.pivotPrice,
      sheetStop: signal.rightAlert?.stopLossPrice,
    });
  }, [signal, candles, timeframe]);

  // Render Lightweight Charts v5 with Bollinger, EMA 10/20, and Fib levels
  useEffect(() => {
    if (!signal || !chartContainerRef.current || candles.length === 0) return;

    const container = chartContainerRef.current;
    const isDark = theme === 'dark';
    const redUp =
      colorConvention === 'tw'
        ? true
        : colorConvention === 'us'
        ? false
        : signal.market === 'TW';

    const upColor = redUp ? '#DC2626' : '#0F766E';
    const downColor = redUp ? '#0F766E' : '#DC2626';

    const chart = createChart(container, {
      width: container.clientWidth,
      height: 310,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#14171C' : '#FFFFFF' },
        textColor: isDark ? '#CBD5E1' : '#374151',
        fontFamily: "'Plus Jakarta Sans', 'Noto Sans TC', sans-serif",
      },
      grid: {
        vertLines: { color: isDark ? '#242B35' : '#F0EFE9' },
        horzLines: { color: isDark ? '#242B35' : '#F0EFE9' },
      },
      rightPriceScale: {
        borderColor: isDark ? '#303844' : '#E4E2DA',
      },
      timeScale: {
        borderColor: isDark ? '#303844' : '#E4E2DA',
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor,
      downColor,
      borderUpColor: upColor,
      borderDownColor: downColor,
      wickUpColor: upColor,
      wickDownColor: downColor,
    });

    candleSeries.setData(
      candles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.84, bottom: 0 },
    });
    volumeSeries.setData(
      candles.map((c) => ({
        time: c.time,
        value: c.volume ?? 0,
        color: c.close >= c.open ? `${upColor}44` : `${downColor}44`,
      }))
    );

    // Bollinger Bands (20, 2σ)
    if (showBb && tech && tech.bbSeries.length > 0) {
      const bbUpper = chart.addSeries(LineSeries, {
        color: '#6366F1',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbUpper.setData(tech.bbSeries.map((b) => ({ time: b.time, value: b.upper })));

      const bbMid = chart.addSeries(LineSeries, {
        color: '#94A3B8',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbMid.setData(tech.bbSeries.map((b) => ({ time: b.time, value: b.mid })));

      const bbLower = chart.addSeries(LineSeries, {
        color: '#6366F1',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbLower.setData(tech.bbSeries.map((b) => ({ time: b.time, value: b.lower })));
    }

    // EMA 10 & EMA 20
    if (showEma && tech) {
      if (tech.ema10Series.length > 0) {
        const ema10Line = chart.addSeries(LineSeries, {
          color: '#D97706',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        ema10Line.setData(tech.ema10Series);
      }
      if (tech.ema20Series.length > 0) {
        const ema20Line = chart.addSeries(LineSeries, {
          color: '#0284C7',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        ema20Line.setData(tech.ema20Series);
      }
    }

    const addLevel = (
      price: number | undefined | null,
      title: string,
      color: string,
      style = LineStyle.Dashed
    ) => {
      if (!price || !Number.isFinite(price)) return;
      candleSeries.createPriceLine({
        price,
        color,
        lineWidth: 1,
        lineStyle: style,
        axisLabelVisible: true,
        title,
      });
    };

    if (signal.rightAlert) {
      addLevel(signal.rightAlert.pivotPrice, 'Pivot', '#1D4ED8');
      addLevel(signal.rightAlert.maxChasePrice, '+5%禁追', '#B45309');
      addLevel(signal.rightAlert.stopLossPrice, '停損', '#C81E1E');
    }
    if (showFib && tech) {
      addLevel(tech.fib1272, 'Fib 1.272', '#0D9488', LineStyle.Dotted);
      addLevel(tech.fib1618, 'Fib 1.618', '#059669', LineStyle.Dotted);
      addLevel(tech.retrace382, '回測 0.382', '#64748B', LineStyle.Dotted);
    }
    if (signal.valuation) {
      addLevel(signal.valuation.stickerPrice, '合理價', '#64748B');
      addLevel(signal.valuation.aiBuyPrice, '7折AI', '#0F766E');
      addLevel(signal.valuation.mosPrice, '5折MOS', '#047857');
    }
    if (signal.holdingAvgCost) {
      addLevel(signal.holdingAvgCost, '我的均價', '#7C3AED');
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver((entries) => {
      if (entries.length === 0) return;
      chart.applyOptions({ width: entries[0].contentRect.width });
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [signal, candles, timeframe, theme, colorConvention, showBb, showEma, showFib, tech]);

  if (!signal) return null;

  const defaultEntry = signal.rightAlert?.pivotPrice ?? signal.livePrice;
  const defaultStop =
    signal.rightAlert?.stopLossPrice ??
    (tech?.vcpLastLow10 ? Math.max(defaultEntry * 0.94, tech.vcpLastLow10) : defaultEntry * 0.94);

  const parsedEntry = Number(customEntry) > 0 ? Number(customEntry) : defaultEntry;
  const parsedStop = Number(customStop) > 0 ? Number(customStop) : defaultStop;

  const posSize = calculatePositionSize({
    totalCapitalTwd: exposure.totalCapitalTwd,
    usdTwdRate: exposure.usdTwdRate,
    market: signal.market,
    riskPct,
    entryPrice: parsedEntry,
    stopPrice: parsedStop,
    currentExposurePct: exposure.totalExposurePct,
    regimeCapMax: exposure.regimeCapMax,
  });

  const handleOpenTerminal = async () => {
    try {
      await navigator.clipboard.writeText(signal.symbol);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
    window.open(getMyStockTerminalUrl(signal.symbol), '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${signal.symbol} 戰術詳情`}
      onClick={onClose}
    >
      <div
        className="relative h-full w-full max-w-2xl overflow-y-auto bg-[var(--bg-card)] border-l border-[var(--border)] p-5 sm:p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold text-[var(--ink-primary)]">{signal.symbol}</h2>
              <span className="text-base font-semibold text-[var(--ink-secondary)]">
                {signal.name}
              </span>
              {signal.isDualTrack && (
                <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-bold text-[var(--accent)]">
                  雙軌交集
                </span>
              )}
              {signal.trackType && (
                <span className="rounded bg-[var(--bg-subtle)] border border-[var(--border)] px-2 py-0.5 text-xs font-bold text-[var(--ink-primary)]">
                  Track {signal.trackType} ({signal.trackType === 'A' ? '20EMA' : '10EMA'})
                </span>
              )}
            </div>
            <div className="mt-1 text-xs text-[var(--ink-muted)]">{signal.sector}</div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right tabular-nums">
              <div className="text-xl font-bold text-[var(--ink-primary)]">
                {formatPrice(signal.livePrice, signal.market)}
              </div>
              {signal.changePct !== undefined && (
                <div
                  className={`text-xs font-bold ${getDeltaColorClass(
                    signal.changePct,
                    signal.market,
                    colorConvention
                  )}`}
                >
                  {formatPct(signal.changePct)}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="關閉戰術詳情"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <X size={18} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Action Banner & Terminal Jump */}
        <div className="flex flex-wrap items-center justify-between gap-3 bento-subtle p-3.5">
          <div>
            <div className="text-xs text-[var(--ink-muted)]">戰情室即時判定</div>
            <div className="text-sm font-bold text-[var(--ink-primary)]">
              {signal.headlineAction}
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenTerminal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-white hover:opacity-90 cursor-pointer"
          >
            {copied ? (
              <>
                <Check size={15} weight="bold" aria-hidden="true" />
                <span>已複製並開啟 my-stock-terminal</span>
              </>
            ) : (
              <>
                <Copy size={15} aria-hidden="true" />
                <span>複製代號並開啟 my-stock-terminal</span>
                <ArrowSquareOut size={14} aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        {/* Mini Interactive Chart with Bollinger, EMA, Fib Toggles */}
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              戰術參考 K 線（VCP × 布林帶 × Fib）
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowBb((v) => !v)}
                className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                  showBb
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] text-[var(--ink-muted)]'
                }`}
              >
                布林帶(20,2σ)
              </button>
              <button
                type="button"
                onClick={() => setShowEma((v) => !v)}
                className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                  showEma
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] text-[var(--ink-muted)]'
                }`}
              >
                EMA 10/20
              </button>
              <button
                type="button"
                onClick={() => setShowFib((v) => !v)}
                className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                  showFib
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] text-[var(--ink-muted)]'
                }`}
              >
                Fib 延伸線
              </button>

              <div className="flex rounded-lg bg-[var(--bg-subtle)] p-0.5 border border-[var(--border)]">
                {(['daily', 'weekly'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                      timeframe === tf
                        ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-2xs'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {tf === 'daily' ? '日線' : '週線'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="relative rounded-xl border border-[var(--border)] overflow-hidden bg-[var(--bg-card)] min-h-[310px]">
            <div ref={chartContainerRef} className="w-full h-[310px]" />
            {chartState.loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-card)]/80 text-xs font-semibold text-[var(--ink-muted)]">
                載入歷史 K 線與計算布林帶中...
              </div>
            )}
            {!chartState.loading && chartState.error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <span className="text-xs font-semibold text-[var(--ink-muted)]">
                  {chartState.error}
                </span>
                <button
                  type="button"
                  onClick={handleOpenTerminal}
                  className="text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  前往 my-stock-terminal 查看完整技術圖表 →
                </button>
              </div>
            )}
          </div>
        </section>

        {/* VCP × Bollinger Squeeze & 3 Pro Signals */}
        {tech && (
          <section className="bento-subtle p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                VCP 收斂 × 布林壓縮體檢（日線）
              </h3>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                {tech.breakoutSig && (
                  <span className="rounded bg-[var(--success-bg)] border border-[var(--success-border)] px-2 py-0.5 text-[var(--success)]">
                    🚀 VCP+布林點火突破
                  </span>
                )}
                {tech.squatSig && (
                  <span className="rounded bg-[var(--warn-bg)] border border-[var(--warn-border)] px-2 py-0.5 text-[var(--warn)]">
                    ⚠️ 爆量蹲下 (Squat) 警示
                  </span>
                )}
                {tech.fail3Day && (
                  <span className="rounded bg-[var(--danger-bg)] border border-[var(--danger-border)] px-2 py-0.5 text-[var(--danger)]">
                    🔻 突破後 3 日跟進失敗
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center tabular-nums">
              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">布林帶寬度</div>
                <div className="text-xs font-bold text-[var(--ink-primary)]">
                  {tech.bbWidthPct !== null ? `${tech.bbWidthPct.toFixed(1)}%` : '-'}
                </div>
                <div className="text-[10px] text-[var(--accent)]">
                  {tech.isSqueeze ? '60日極致壓縮' : tech.wasSqzWithin5 ? '5日內曾壓縮' : '常態波動'}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">上軌開口</div>
                <div className="text-xs font-bold text-[var(--ink-primary)]">
                  {tech.bbExpUp ? '已向上開口' : '未開口'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">C &gt; 上軌且上揚</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">量能倍數</div>
                <div className="text-xs font-bold text-[var(--ink-primary)]">
                  {tech.volRatio !== null ? `${tech.volRatio.toFixed(2)}x` : '-'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">vs 50D 均量</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">收盤位階</div>
                <div className="text-xs font-bold text-[var(--ink-primary)]">
                  {tech.closePos !== null ? `${Math.round(tech.closePos * 100)}%` : '-'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">門檻 ≥ 50%</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">20D ADR%</div>
                <div className="text-xs font-bold text-[var(--ink-primary)]">
                  {tech.adrPct20 !== null ? `${tech.adrPct20.toFixed(2)}%` : '-'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">日均震幅</div>
              </div>
            </div>

            {(tech.fib1272 || tech.fib1618) && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums pt-1 border-t border-[var(--border)]">
                <div>
                  <span className="text-[var(--ink-muted)]">Fib 1.272：</span>
                  <span className="font-bold">{formatPrice(tech.fib1272, signal.market)}</span>
                </div>
                <div>
                  <span className="text-[var(--ink-muted)]">Fib 1.618：</span>
                  <span className="font-bold text-[var(--success)]">
                    {formatPrice(tech.fib1618, signal.market)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--ink-muted)]">回測 0.382：</span>
                  <span className="font-bold">{formatPrice(tech.retrace382, signal.market)}</span>
                </div>
                <div>
                  <span className="text-[var(--ink-muted)]">失效 0.618：</span>
                  <span className="font-bold text-[var(--danger)]">
                    {formatPrice(tech.retrace618, signal.market)}
                  </span>
                </div>
              </div>
            )}

            {signal.trackType && (
              <div className="text-xs text-[var(--ink-secondary)]">
                <strong>移動停利策略（Track {signal.trackType}）：</strong>
                {signal.trackType === 'A'
                  ? '4M 護城河股 — 於 Fib 1.618 強勢減碼 1/3 鎖利，剩餘 2/3 抱緊 20 EMA。'
                  : '純右側動能股 — 於 Fib 1.272–1.618 強勢減碼 1/2，剩餘 1/2 嚴守 10 EMA。'}
              </div>
            )}
          </section>
        )}

        {/* Fixed-Risk Position Sizing Calculator */}
        <section className="bento-subtle p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Calculator size={16} className="text-[var(--accent)]" weight="bold" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                固定風險部位計算機（總資金 {formatTwd(exposure.totalCapitalTwd)}）
              </h3>
            </div>
            <div className="flex rounded-lg bg-[var(--bg-card)] p-0.5 border border-[var(--border)]">
              {[0.5, 0.75, 1.0].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRiskPct(r)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold cursor-pointer tabular-nums ${
                    riskPct === r
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  風險 {r}%
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">預計進場價</span>
              <input
                type="number"
                step="any"
                value={customEntry || defaultEntry.toFixed(2)}
                onChange={(e) => setCustomEntry(e.target.value)}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 font-bold text-[var(--ink-primary)]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">硬停損價</span>
              <input
                type="number"
                step="any"
                value={customStop || defaultStop.toFixed(2)}
                onChange={(e) => setCustomStop(e.target.value)}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 font-bold text-[var(--danger)]"
              />
            </label>
            <div className="rounded bg-[var(--bg-card)] border border-[var(--border)] p-2">
              <div className="text-[10px] text-[var(--ink-muted)]">建議買進數量</div>
              <div className="text-xs font-extrabold text-[var(--accent)]">
                {posSize.shares.toLocaleString()} 股
                {signal.market === 'TW' && posSize.lotsTw > 0 ? ` (${posSize.lotsTw} 張)` : ''}
              </div>
            </div>
            <div className="rounded bg-[var(--bg-card)] border border-[var(--border)] p-2">
              <div className="text-[10px] text-[var(--ink-muted)]">投入比重 / 預估總曝險</div>
              <div
                className={`text-xs font-extrabold ${
                  posSize.exceedsRegimeCap ? 'text-[var(--danger)]' : 'text-[var(--success)]'
                }`}
              >
                {posSize.positionWeightPct.toFixed(1)}% → {posSize.projectedTotalExposurePct.toFixed(1)}%
              </div>
            </div>
          </div>

          {posSize.exceedsRegimeCap && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--danger)]">
              <Warning size={14} weight="bold" aria-hidden="true" />
              <span>
                注意：依此單筆風險建倉後總曝險 ({posSize.projectedTotalExposurePct.toFixed(1)}%)
                將超過大盤上限 ({exposure.regimeCapMax}%)，紅燈期建議縮小風險至 0.5% 或減半買進。
              </span>
            </div>
          )}
        </section>

        {/* Left-Side Technical Oversold Radar */}
        {signal.leftRule1 && tech && (
          <section className="bento-subtle p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--success)]">
                左側超賣雷達技術檢核
              </h3>
              <span className="rounded px-2 py-0.5 text-[11px] font-bold bg-[var(--bg-card)] border border-[var(--border)]">
                {tech.leftRadarStage === 'TRANCHE_1_READY'
                  ? '第 1 批就緒（已站回短均）'
                  : tech.leftRadarStage === 'WATCHLIST_FALLING'
                  ? '觀察清單（下殺修正中，等待止穩）'
                  : '常態追蹤'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div>
                <span className="text-[var(--ink-muted)]">RSI(14)：</span>
                <span className="font-bold">
                  {tech.rsi14 !== null ? tech.rsi14.toFixed(1) : '-'}
                </span>
              </div>
              <div>
                <span className="text-[var(--ink-muted)]">距 50MA：</span>
                <span className="font-bold">
                  {tech.distToMa50Pct !== null ? formatPct(tech.distToMa50Pct) : '-'}
                </span>
              </div>
              <div>
                <span className="text-[var(--ink-muted)]">5/10 EMA：</span>
                <span className="font-bold">{tech.reclaimedShortEma ? '已站回' : '仍在下方'}</span>
              </div>
            </div>
          </section>
        )}

        {/* Dual-Track Details */}
        {signal.rightAlert && (
          <section className="bento-subtle p-4 space-y-2">
            <h3 className="text-sm font-bold text-[var(--breakout)]">右側 VCP 突破參數</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
              <div>
                <span className="text-[var(--ink-muted)]">Pivot：</span>
                <span className="font-bold">
                  {formatPrice(signal.rightAlert.pivotPrice, signal.market)}
                </span>
              </div>
              <div>
                <span className="text-[var(--ink-muted)]">+5%：</span>
                <span className="font-bold">
                  {formatPrice(signal.rightAlert.maxChasePrice, signal.market)}
                </span>
              </div>
              <div>
                <span className="text-[var(--ink-muted)]">停損：</span>
                <span className="font-bold text-[var(--danger)]">
                  {formatPrice(signal.rightAlert.stopLossPrice, signal.market)}
                </span>
              </div>
              <div>
                <span className="text-[var(--ink-muted)]">20EMA：</span>
                <span className="font-bold">
                  {formatPrice(signal.rightAlert.trailingEma20, signal.market)}
                </span>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
              {signal.rightAlert.notes}
            </p>
          </section>
        )}

        {signal.leftRule1 && signal.valuation && (
          <section className="bento-subtle p-4 space-y-2">
            <h3 className="text-sm font-bold text-[var(--success)]">
              左側 Rule #1 &amp; 4M 估值（評級 {signal.leftRule1.rating4M}）
            </h3>
            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div>
                <span className="text-[var(--ink-muted)]">合理價：</span>
                <span className="font-bold">
                  {formatPrice(signal.valuation.stickerPrice, signal.market)}
                </span>
              </div>
              <div>
                <span className="text-[var(--ink-muted)]">7折 AI：</span>
                <span className="font-bold text-[var(--success)]">
                  {formatPrice(signal.valuation.aiBuyPrice, signal.market)}
                </span>
              </div>
              <div>
                <span className="text-[var(--ink-muted)]">5折 MOS：</span>
                <span className="font-bold text-[var(--accent)]">
                  {formatPrice(signal.valuation.mosPrice, signal.market)}
                </span>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
              {signal.leftRule1.diagnosisNote}
            </p>
          </section>
        )}

        {signal.vcp4w && (
          <section className="bento-subtle p-4 space-y-2">
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              近 4 週演進軌跡（{signal.vcp4w.weeksLabel}）
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs text-[var(--ink-secondary)]">
              <div>W-3：{signal.vcp4w.w3}</div>
              <div>W-2：{signal.vcp4w.w2}</div>
              <div>W-1：{signal.vcp4w.w1}</div>
              <div className="font-semibold text-[var(--ink-primary)]">
                本週：{signal.vcp4w.current}
              </div>
            </div>
          </section>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={() => {
              onClose();
              onGoToPortfolio();
            }}
            className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
          >
            前往編輯此標的之 3-3-4 持倉紀錄 →
          </button>

          {signal.rightAlert?.googleFinanceUrl && (
            <a
              href={signal.rightAlert.googleFinanceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              <span>Google Finance</span>
              <ArrowSquareOut size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
