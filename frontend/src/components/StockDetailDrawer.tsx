import { ArrowSquareOut, Calculator, Check, Copy, Warning, X } from '@phosphor-icons/react';
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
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

  // Pine v6 chart overlay toggles
  const [showBb, setShowBb] = useState(true);
  const [showEma, setShowEma] = useState(true);
  const [showFib, setShowFib] = useState(true);
  const [showSqueezeBg, setShowSqueezeBg] = useState(true);
  const [useEma200, setUseEma200] = useState(true);
  const [rrTarget, setRrTarget] = useState<'1272' | '1618' | '2000'>('1618');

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
      useEma200,
    });
  }, [signal, candles, timeframe, useEma200]);

  // Render Lightweight Charts v5 with Pine v6 BB, EMA 20/50/200, Squeeze Bg, Markers & Locked Fib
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
      height: 320,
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

    // Squeeze background highlight (BBW new low bars)
    if (showSqueezeBg && tech && tech.squeezeTimes.length > 0) {
      const sqzSet = new Set(tech.squeezeTimes);
      const sqzBgSeries = chart.addSeries(HistogramSeries, {
        priceScaleId: 'squeeze_bg',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      sqzBgSeries.priceScale().applyOptions({
        scaleMargins: { top: 0, bottom: 0 },
      });
      sqzBgSeries.setData(
        candles.map((c) => ({
          time: c.time,
          value: sqzSet.has(c.time) ? 1 : 0,
          color: sqzSet.has(c.time)
            ? isDark
              ? 'rgba(0, 229, 255, 0.14)'
              : 'rgba(6, 182, 212, 0.14)'
            : 'transparent',
        }))
      );
    }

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

    if (tech && tech.breakoutMarkers.length > 0) {
      createSeriesMarkers(
        candleSeries,
        tech.breakoutMarkers.map((m) => ({
          time: m.time,
          position: 'belowBar' as const,
          color: '#00C853',
          shape: 'arrowUp' as const,
          text: 'VCP+',
        }))
      );
    }

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'vol',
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
        color: '#2962FF',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbUpper.setData(tech.bbSeries.map((b) => ({ time: b.time, value: b.upper })));

      const bbMid = chart.addSeries(LineSeries, {
        color: '#787B86',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbMid.setData(tech.bbSeries.map((b) => ({ time: b.time, value: b.mid })));

      const bbLower = chart.addSeries(LineSeries, {
        color: '#2962FF',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbLower.setData(tech.bbSeries.map((b) => ({ time: b.time, value: b.lower })));
    }

    // EMA 20 / 50 / 200
    if (showEma && tech) {
      if (tech.ema20Series.length > 0) {
        const ema20Line = chart.addSeries(LineSeries, {
          color: '#00C853',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        ema20Line.setData(tech.ema20Series);
      }
      if (tech.ema50Series.length > 0) {
        const ema50Line = chart.addSeries(LineSeries, {
          color: '#FF9100',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        ema50Line.setData(tech.ema50Series);
      }
      if (useEma200 && tech.ema200Series.length > 0) {
        const ema200Line = chart.addSeries(LineSeries, {
          color: '#E040FB',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        ema200Line.setData(tech.ema200Series);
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

    // Locked Fib segments from breakout bar to latest bar (or price lines if breakout is on final bar)
    if (showFib && tech?.lockedBreakout) {
      const lb = tech.lockedBreakout;
      const lastTime = candles[candles.length - 1].time;
      if (lb.time !== lastTime) {
        const drawLockedSeg = (val: number, color: string, style = LineStyle.Dashed) => {
          const seg = chart.addSeries(LineSeries, {
            color,
            lineWidth: 1,
            lineStyle: style,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          seg.setData([
            { time: lb.time, value: val },
            { time: lastTime, value: val },
          ]);
        };
        drawLockedSeg(lb.fib1272, '#00B8D9');
        drawLockedSeg(lb.fib1618, '#FFB300');
        drawLockedSeg(lb.fib2000, '#FF5252');
        drawLockedSeg(lb.stop, '#9E9E9E', LineStyle.Dotted);
      } else {
        addLevel(lb.fib1272, 'Fib 1.272', '#00B8D9');
        addLevel(lb.fib1618, 'Fib 1.618', '#FFB300');
        addLevel(lb.fib2000, 'Fib 2.000', '#FF5252');
        addLevel(lb.stop, '防守線', '#9E9E9E', LineStyle.Dotted);
      }
    } else if (showFib && tech) {
      addLevel(tech.fib1272, 'Fib 1.272', '#00B8D9', LineStyle.Dotted);
      addLevel(tech.fib1618, 'Fib 1.618', '#FFB300', LineStyle.Dotted);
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
  }, [
    signal,
    candles,
    timeframe,
    theme,
    colorConvention,
    showBb,
    showEma,
    showFib,
    showSqueezeBg,
    useEma200,
    tech,
  ]);

  if (!signal) return null;

  const defaultEntry =
    tech?.lockedBreakout?.entry ?? signal.rightAlert?.pivotPrice ?? signal.livePrice;
  const fallbackStop =
    tech?.lockedBreakout?.stop ??
    signal.rightAlert?.stopLossPrice ??
    (tech?.vcpLastLow10 && tech.vcpLastLow10 < defaultEntry
      ? Math.max(defaultEntry * 0.94, tech.vcpLastLow10)
      : defaultEntry * 0.94);

  const parsedEntry = Number(customEntry) > 0 ? Number(customEntry) : defaultEntry;
  const parsedStop = Number(customStop) > 0 ? Number(customStop) : fallbackStop;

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

  const activeRR =
    rrTarget === '1272'
      ? tech?.rr1272 ?? null
      : rrTarget === '2000'
      ? tech?.rr2000 ?? null
      : tech?.rr1618 ?? null;

  const stateBadge =
    tech?.vcpMonitorState === 'BREAKOUT'
      ? { label: '突破觸發', cls: 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]' }
      : tech?.vcpMonitorState === 'SQUEEZE_READY'
      ? { label: '擠壓待破', cls: 'bg-[var(--breakout-bg)] text-[var(--breakout)] border-[var(--breakout-border)]' }
      : tech?.vcpMonitorState === 'BULL_CONSOLIDATING'
      ? { label: '多頭整理', cls: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--border)]' }
      : { label: '趨勢未齊', cls: 'bg-[var(--bg-card)] text-[var(--ink-muted)] border-[var(--border)]' };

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

        {signal.bottleneck && (
          <section className="bento-subtle p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-[var(--ink-primary)]">
                  新興瓶頸純度 {signal.bottleneck.bottleneckScore} / 8 分
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    signal.bottleneck.pool === 'ACTIVE'
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--warn-bg)] text-[var(--warn)] border border-[var(--warn-border)]'
                  }`}
                >
                  {signal.bottleneck.pool} 池
                </span>
                {signal.bottleneck.sourceEtf !== 'OTHER' && (
                  <span className="rounded bg-[var(--bg-card)] border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-bold">
                    {signal.bottleneck.sourceEtf}
                  </span>
                )}
              </div>
              {signal.bottleneck.pool === 'SEED' && (
                <span
                  className={`font-bold tabular-nums ${
                    signal.bottleneck.isExpired90d ? 'text-[var(--danger)]' : 'text-[var(--warn)]'
                  }`}
                >
                  SEED {signal.bottleneck.daysInSeed} / 90 天（{signal.bottleneck.status90dLabel}）
                </span>
              )}
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)] tabular-nums">
              訂 {signal.bottleneck.scores.orderVisibility} · 價{' '}
              {signal.bottleneck.scores.pricingPower} · 替 {signal.bottleneck.scores.switchingCost} ·
              資 {signal.bottleneck.scores.capitalDiscipline} ｜ {signal.bottleneck.notes}
            </div>
          </section>
        )}

        {/* Mini Interactive Chart with Pine v6 Toggles */}
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              戰術參考 K 線（Pine v6 · BBW 擠壓 × 鎖定 Fib）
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
                EMA 20/50/200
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
                鎖定 Fib
              </button>
              <button
                type="button"
                onClick={() => setShowSqueezeBg((v) => !v)}
                className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                  showSqueezeBg
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] text-[var(--ink-muted)]'
                }`}
              >
                擠壓背景
              </button>
              <button
                type="button"
                onClick={() => setUseEma200((v) => !v)}
                className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                  useEma200
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] text-[var(--ink-muted)]'
                }`}
              >
                EMA200 濾網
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

          <div className="relative rounded-xl border border-[var(--border)] overflow-hidden bg-[var(--bg-card)] min-h-[320px]">
            <div ref={chartContainerRef} className="w-full h-[320px]" />
            {chartState.loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-card)]/80 text-xs font-semibold text-[var(--ink-muted)]">
                載入歷史 K 線與計算 BBW 擠壓中...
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

        {/* Pine v6 5-Row VCP 監控面板 + Squat/Fail3Day */}
        {tech && (
          <section className="bento-subtle p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  VCP 監控面板（Pine v6 · 日線）
                </h3>
                <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${stateBadge.cls}`}>
                  {stateBadge.label}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                {tech.squatSig && (
                  <span className="rounded bg-[var(--warn-bg)] border border-[var(--warn-border)] px-2 py-0.5 text-[var(--warn)]">
                    ⚠️ 爆量蹲下 (Squat)
                  </span>
                )}
                {tech.fail3Day && (
                  <span className="rounded bg-[var(--danger-bg)] border border-[var(--danger-border)] px-2 py-0.5 text-[var(--danger)]">
                    🔻 3 日跟進失敗
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center tabular-nums">
              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">BBW 百分位</div>
                <div
                  className={`text-xs font-bold ${
                    tech.bbwPct !== null && tech.bbwPct <= 10
                      ? 'text-[var(--breakout)]'
                      : tech.bbwPct !== null && tech.bbwPct <= 25
                      ? 'text-[var(--success)]'
                      : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {tech.bbwPct !== null ? `${tech.bbwPct.toFixed(1)}%` : '-'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">
                  {tech.bbwNewLow
                    ? '創 60D 新低擠壓'
                    : tech.squeezeActive
                    ? '10 根擠壓視窗內'
                    : '常態波動'}
                </div>
              </div>

              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">量比 (V/MA20)</div>
                <div
                  className={`text-xs font-bold ${
                    tech.volOk20 ? 'text-[var(--success)]' : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {tech.volRatio20 !== null ? `${tech.volRatio20.toFixed(2)}x` : '-'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">門檻 &gt; 1.5x</div>
              </div>

              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">盈虧比 (R:R)</div>
                <div
                  className={`text-xs font-bold ${
                    activeRR !== null && activeRR >= 2.0
                      ? 'text-[var(--success)]'
                      : activeRR !== null && activeRR >= 1.2
                      ? 'text-[var(--warn)]'
                      : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {activeRR !== null ? `1 : ${activeRR.toFixed(2)}` : '尚未突破'}
                </div>
                <div className="mt-0.5 flex justify-center gap-1">
                  {(['1272', '1618', '2000'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setRrTarget(t)}
                      className={`px-1 rounded text-[9px] font-bold cursor-pointer ${
                        rrTarget === t
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {t === '1272' ? '1.27' : t === '1618' ? '1.62' : '2.0'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">前次突破</div>
                <div className="text-xs font-bold text-[var(--ink-primary)]">
                  {tech.barsSinceLastBreakout !== null
                    ? `${tech.barsSinceLastBreakout} 根前`
                    : '尚無紀錄'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)] truncate">
                  {tech.lockedBreakout ? tech.lockedBreakout.time : '50D 區間待破'}
                </div>
              </div>

              <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border)] p-2">
                <div className="text-[10px] text-[var(--ink-muted)]">20D ADR%</div>
                <div className="text-xs font-bold text-[var(--ink-primary)]">
                  {tech.adrPct20 !== null ? `${tech.adrPct20.toFixed(2)}%` : '-'}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">
                  {tech.hasEnoughForEma200 ? 'EMA200 已載入' : 'K棒不足200根'}
                </div>
              </div>
            </div>

            {tech.lockedBreakout && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] px-3 py-2 text-xs tabular-nums">
                <div className="flex flex-wrap gap-3">
                  <span>
                    鎖定進場：<b>{formatPrice(tech.lockedBreakout.entry, signal.market)}</b>
                  </span>
                  <span>
                    防守線：<b className="text-[var(--danger)]">{formatPrice(tech.lockedBreakout.stop, signal.market)}</b>
                  </span>
                  <span>
                    1.618：<b className="text-[var(--success)]">{formatPrice(tech.lockedBreakout.fib1618, signal.market)}</b>
                  </span>
                  <span>
                    2.000：<b>{formatPrice(tech.lockedBreakout.fib2000, signal.market)}</b>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCustomEntry(tech.lockedBreakout!.entry.toFixed(2));
                    setCustomStop(tech.lockedBreakout!.stop.toFixed(2));
                  }}
                  className="text-[11px] font-bold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  帶入部位計算機 ↓
                </button>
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
                value={customStop || fallbackStop.toFixed(2)}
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
