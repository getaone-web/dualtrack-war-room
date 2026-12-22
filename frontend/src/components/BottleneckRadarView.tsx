import {
  ArrowsClockwise,
  Broadcast,
  Check,
  CloudArrowUp,
  Copy,
  Lightning,
  ShieldCheck,
  Sparkle,
  Timer,
  Warning,
} from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import {
  BOTTLENECK_WEEKLY_PROMPT,
  NON_AI_BENCHMARK_ETFS,
  calcRelativeStrengthVsBenchmark,
  enrichBottleneckItem,
  isPlaceholderSymbol,
} from '../engine/bottleneckEngine';
import { analyzeVcpBollingerFib } from '../engine/vcpTechnicalEngine';
import { fetchGasSnapshot, triggerBottleneckTechSync } from '../services/gasSyncService';
import { fetchHistoricalCandles } from '../services/quoteService';
import type {
  BottleneckEtfTag,
  BottleneckPoolRule,
  BottleneckPoolType,
  BottleneckTheme2027,
  BottleneckWatchItem,
  ColorConvention,
  IndustryEtfRadarItem,
  LiveQuote,
  VcpTechnicalAnalysis,
  WarRoomSnapshot,
} from '../types/warRoom';
import { formatPct, formatPrice, getDeltaColorClass } from '../utils/formatters';

interface BottleneckRadarViewProps {
  bottleneckItems: BottleneckWatchItem[];
  bottleneckThemes: BottleneckTheme2027[];
  bottleneckRules: BottleneckPoolRule[];
  industryRadar: IndustryEtfRadarItem[];
  isLoadingIndustryRadar: boolean;
  quotes: Record<string, LiveQuote>;
  colorConvention: ColorConvention;
  gasUrl: string;
  gasToken: string;
  workerUrl: string;
  onSelectSymbol: (symbol: string) => void;
  onRefreshIndustryRadar: () => void;
  onApplySnapshot: (s: WarRoomSnapshot) => void;
}

type SubView = 'pools' | 'themes' | 'prompt';

interface ScannedTechSummary {
  rsText: string;
  bbwPct: number | null;
  volRatio20: number | null;
  stateLabel: string;
  rr1618: number | null;
  analysis: VcpTechnicalAnalysis;
}

export function BottleneckRadarView({
  bottleneckItems,
  bottleneckThemes,
  bottleneckRules,
  industryRadar,
  isLoadingIndustryRadar,
  quotes,
  colorConvention,
  gasUrl,
  gasToken,
  workerUrl,
  onSelectSymbol,
  onRefreshIndustryRadar,
  onApplySnapshot,
}: BottleneckRadarViewProps) {
  const [subView, setSubView] = useState<SubView>('pools');
  const [poolFilter, setPoolFilter] = useState<'ALL' | BottleneckPoolType>('ALL');
  const [etfFilter, setEtfFilter] = useState<'ALL' | BottleneckEtfTag>('ALL');
  const [scanMap, setScanMap] = useState<Record<string, ScannedTechSummary>>({});
  const [isScanning, setIsScanning] = useState(false);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const items = useMemo(
    () =>
      bottleneckItems
        .filter((item) => !isPlaceholderSymbol(item.symbol))
        .map((item) => enrichBottleneckItem(item)),
    [bottleneckItems]
  );

  const activeCount = items.filter((i) => i.pool === 'ACTIVE').length;
  const seedCount = items.filter((i) => i.pool === 'SEED').length;
  const watchCount = items.filter((i) => i.pool === 'WATCH').length;
  const expired90dItems = items.filter((i) => i.isExpired90d);

  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        if (poolFilter !== 'ALL' && item.pool !== poolFilter) return false;
        if (etfFilter !== 'ALL' && item.sourceEtf !== etfFilter) return false;
        return true;
      }),
    [items, poolFilter, etfFilter]
  );

  const handleBatchScan = async () => {
    if (isScanning || items.length === 0) return;
    setIsScanning(true);
    setStatusMsg('正在抓取 SPY 基準與瓶頸標的 K 線，計算 RS 與 Pine v6 指標...');
    try {
      const cfg = { gasUrl, gasToken, workerUrl };
      const spyRes = await fetchHistoricalCandles('SPY', 'daily', cfg);
      const hasTw = items.some((i) => i.market === 'TW');
      const twBenchRes = hasTw
        ? await fetchHistoricalCandles('0050.TW', 'daily', cfg)
        : { candles: [] };

      const next: Record<string, ScannedTechSummary> = { ...scanMap };
      for (let i = 0; i < items.length; i += 2) {
        const chunk = items.slice(i, i + 2);
        await Promise.all(
          chunk.map(async (item) => {
            const res = await fetchHistoricalCandles(item.symbol, 'daily', cfg);
            if (res.candles.length === 0) return;
            const analysis = analyzeVcpBollingerFib(res.candles);
            if (!analysis) return;
            const bench =
              item.market === 'TW' && twBenchRes.candles.length > 0
                ? twBenchRes.candles
                : spyRes.candles;
            const rs = calcRelativeStrengthVsBenchmark(res.candles, bench);
            const stateLabel =
              analysis.vcpMonitorState === 'BREAKOUT'
                ? '突破觸發'
                : analysis.vcpMonitorState === 'SQUEEZE_READY'
                ? '擠壓待破'
                : analysis.vcpMonitorState === 'BULL_CONSOLIDATING'
                ? '多頭整理'
                : '趨勢未齊';
            next[item.symbol] = {
              rsText: rs.formattedRs,
              bbwPct: analysis.bbwPct,
              volRatio20: analysis.volRatio20,
              stateLabel,
              rr1618: analysis.rr1618,
              analysis,
            };
          })
        );
        setScanMap({ ...next });
      }
      setStatusMsg(`已完成 ${Object.keys(next).length} 檔瓶頸標的 Pine v6 與 RS 掃描。`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '批次掃描失敗');
    } finally {
      setIsScanning(false);
    }
  };

  const handleWriteBackSheet = async () => {
    if (!gasUrl || !gasToken) {
      setStatusMsg('請先至「同步與協作」設定 GAS Web App URL 與 Secret Token。');
      return;
    }
    try {
      setIsSyncingSheet(true);
      setStatusMsg('正在透過 Apps Script 計算並回填第 4 張試算表 P～T 欄...');
      const res = await triggerBottleneckTechSync(gasUrl, gasToken);
      const updatedSnap = await fetchGasSnapshot(gasUrl, gasToken);
      onApplySnapshot(updatedSnap);
      setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '回填試算表失敗');
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(BOTTLENECK_WEEKLY_PROMPT);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <section className="bento-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Broadcast size={20} className="text-[var(--accent)]" weight="bold" aria-hidden="true" />
            <h1 className="text-lg font-bold text-[var(--ink-primary)]">
              非老 AI 新興瓶頸產業雷達
            </h1>
            {expired90dItems.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--danger)] tabular-nums">
                <Timer size={13} weight="bold" aria-hidden="true" />
                {expired90dItems.length} 檔滿 90 天待檢討（{expired90dItems.map((x) => x.symbol).join(', ')}）
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--ink-muted)] tabular-nums">
            ACTIVE 現役主池 {activeCount} 檔 · SEED 種子池 {seedCount} 檔 · WATCH {watchCount} 檔 ·
            反故事防火牆 + 8 分制瓶頸純度 + 90 天時間停損
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-[var(--bg-subtle)] p-0.5 border border-[var(--border)]">
            {(
              [
                ['pools', '雙池追蹤清單'],
                ['themes', '2027 瓶頸與規則'],
                ['prompt', '每週篩選 Prompt'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubView(key)}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  subView === key
                    ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-2xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleBatchScan}
            disabled={isScanning}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
          >
            <Lightning size={14} weight="bold" aria-hidden="true" />
            <span>{isScanning ? '掃描中...' : '批次掃描 Pine v6 + RS'}</span>
          </button>

          <button
            type="button"
            onClick={handleWriteBackSheet}
            disabled={isSyncingSheet}
            title="由 Google Apps Script 自動回填第 4 張試算表 P～T 技術欄"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-bold text-[var(--ink-primary)] hover:border-[var(--border-strong)] cursor-pointer disabled:opacity-60"
          >
            <CloudArrowUp size={14} weight="bold" aria-hidden="true" />
            <span>{isSyncingSheet ? '回填中...' : '回填試算表 P–T 欄'}</span>
          </button>
        </div>
      </section>

      {statusMsg && (
        <div className="bento-card border-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-[var(--accent)]">
          {statusMsg}
        </div>
      )}

      {subView === 'pools' && (
        <div className="space-y-5">
          {/* 3 Benchmark ETF Radar Banner */}
          <section aria-label="三大非老 AI 產業 ETF 基準雷達" className="bento-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--ink-primary)]">
                  三大非老 AI 產業 ETF 風向雷達（相對於 SPY 大盤）
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  每週六 09:00 鎖定 GRID / ITA / PAVE 第 11～30 名權重攀升標的，並可回頭交叉印證台股供應鏈
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshIndustryRadar}
                disabled={isLoadingIndustryRadar}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] cursor-pointer disabled:opacity-60"
              >
                <ArrowsClockwise
                  size={14}
                  className={isLoadingIndustryRadar ? 'animate-spin' : ''}
                  aria-hidden="true"
                />
                <span>{isLoadingIndustryRadar ? '更新中...' : '更新 ETF 風向'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {NON_AI_BENCHMARK_ETFS.map((cfg) => {
                const live = industryRadar.find((r) => r.symbol === cfg.symbol);
                const q = quotes[cfg.symbol];
                const price = live?.price || q?.price || 0;
                const changePct = live?.changePct ?? q?.changePct;

                return (
                  <button
                    key={cfg.symbol}
                    type="button"
                    onClick={() => onSelectSymbol(cfg.symbol)}
                    className="bento-subtle p-3.5 text-left hover:border-[var(--border-strong)] transition-colors cursor-pointer space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-[var(--ink-primary)]">
                            {cfg.symbol}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold border ${
                              live?.status === 'LEADING'
                                ? 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]'
                                : live?.status === 'SQUEEZE'
                                ? 'bg-[var(--breakout-bg)] text-[var(--breakout)] border-[var(--breakout-border)]'
                                : live?.status === 'NEUTRAL'
                                ? 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--warn-border)]'
                                : 'bg-[var(--bg-card)] text-[var(--ink-muted)] border-[var(--border)]'
                            }`}
                          >
                            {live?.statusLabel ?? '載入中'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                          {cfg.trackLabel}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-sm font-bold text-[var(--ink-primary)]">
                          {price > 0 ? formatPrice(price, 'US') : '—'}
                        </div>
                        {changePct !== undefined && (
                          <div
                            className={`text-xs font-semibold ${getDeltaColorClass(
                              changePct,
                              'US',
                              colorConvention
                            )}`}
                          >
                            {formatPct(changePct)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[11px] tabular-nums">
                      <div className="rounded bg-[var(--bg-card)] px-2 py-1 border border-[var(--border)]">
                        <div className="text-[var(--ink-muted)]">20D RS</div>
                        <div className="font-bold text-[var(--ink-primary)]">
                          {live?.rs20VsSpy != null
                            ? `${live.rs20VsSpy >= 0 ? '+' : ''}${live.rs20VsSpy.toFixed(1)}%`
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded bg-[var(--bg-card)] px-2 py-1 border border-[var(--border)]">
                        <div className="text-[var(--ink-muted)]">60D RS</div>
                        <div className="font-bold text-[var(--ink-primary)]">
                          {live?.rs60VsSpy != null
                            ? `${live.rs60VsSpy >= 0 ? '+' : ''}${live.rs60VsSpy.toFixed(1)}%`
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded bg-[var(--bg-card)] px-2 py-1 border border-[var(--border)]">
                        <div className="text-[var(--ink-muted)]">BBW 百分位</div>
                        <div className="font-bold text-[var(--ink-primary)]">
                          {live?.bbwPct != null ? `${live.bbwPct.toFixed(1)}%` : '—'}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-[var(--ink-muted)] leading-snug">
                      台股對照：{cfg.twMappingHint}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Pool & ETF Filters + Discipline Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg bg-[var(--bg-card)] p-0.5 border border-[var(--border)]">
                {(
                  [
                    ['ALL', `全部 (${items.length})`],
                    ['ACTIVE', `ACTIVE 現役 (${activeCount})`],
                    ['SEED', `SEED 種子 (${seedCount})`],
                    ['WATCH', `WATCH (${watchCount})`],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPoolFilter(k)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                      poolFilter === k
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex rounded-lg bg-[var(--bg-card)] p-0.5 border border-[var(--border)]">
                {(['ALL', 'GRID', 'ITA', 'PAVE', 'OTHER'] as const).map((etf) => (
                  <button
                    key={etf}
                    type="button"
                    onClick={() => setEtfFilter(etf)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                      etfFilter === etf
                        ? 'bg-[var(--bg-subtle)] text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {etf === 'ALL' ? '全賽道' : etf === 'OTHER' ? '事件/其他' : etf}
                  </button>
                ))}
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
              <ShieldCheck size={15} className="text-[var(--success)]" aria-hidden="true" />
              <span>Gmail 急件僅監控 ACTIVE 池（≥6 分）；SEED 池靜默追蹤並於滿 90 天提醒淘汰</span>
            </div>
          </div>

          {/* 2-Column Bottleneck Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredItems.map((item) => {
              const q = quotes[item.symbol];
              const scanned = scanMap[item.symbol];
              const rsText = scanned?.rsText ?? item.sheetRsText ?? '待掃描';
              const bbwVal = scanned?.bbwPct ?? null;
              const bbwDisplay =
                bbwVal !== null ? `${bbwVal.toFixed(1)}%` : item.sheetBbwPctText || '—';
              const volDisplay =
                scanned?.volRatio20 != null
                  ? `${scanned.volRatio20.toFixed(2)}x`
                  : item.sheetVolRatioText || '—';
              const stateDisplay = scanned?.stateLabel ?? item.sheetTechState ?? '待掃描';
              const rrDisplay =
                scanned?.rr1618 != null
                  ? `1 : ${scanned.rr1618.toFixed(2)}`
                  : item.sheetRrText || '—';

              const seedProgressPct = Math.min(100, (item.daysInSeed / 90) * 100);

              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(item.symbol)}
                  className={`bento-card p-4 text-left hover:border-[var(--border-strong)] transition-colors cursor-pointer space-y-3 ${
                    item.isExpired90d ? 'border-[var(--danger-border)]' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-[var(--ink-primary)]">
                          {item.symbol}
                        </span>
                        <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                          {item.name}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            item.pool === 'ACTIVE'
                              ? 'bg-[var(--accent)] text-white'
                              : item.pool === 'SEED'
                              ? 'bg-[var(--warn-bg)] text-[var(--warn)] border border-[var(--warn-border)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)] border border-[var(--border)]'
                          }`}
                        >
                          {item.pool}
                        </span>
                        {item.sourceEtf !== 'OTHER' && (
                          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border border-[var(--border)]">
                            {item.sourceEtf}
                          </span>
                        )}
                        {item.isEventWhitelist && (
                          <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[var(--warn-bg)] text-[var(--warn)]">
                            事件驅動白名單
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-[var(--ink-muted)]">{item.catalystTag}</div>
                    </div>

                    <div className="text-right tabular-nums shrink-0">
                      <div className="text-sm font-bold text-[var(--ink-primary)]">
                        {q?.price ? formatPrice(q.price, item.market) : '—'}
                      </div>
                      {q?.changePct !== undefined && (
                        <div
                          className={`text-xs font-semibold ${getDeltaColorClass(
                            q.changePct,
                            item.market,
                            colorConvention
                          )}`}
                        >
                          {formatPct(q.changePct)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 8-Point Bottleneck Purity Scorecard */}
                  <div className="bento-subtle px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[var(--ink-primary)]">
                        瓶頸純度 {item.bottleneckScore} / 8 分
                      </span>
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        訂 {item.scores.orderVisibility} · 價 {item.scores.pricingPower} · 替{' '}
                        {item.scores.switchingCost} · 資 {item.scores.capitalDiscipline}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      營收 YoY：{item.revenueYoYText || '—'}
                    </span>
                  </div>

                  {/* Technical Badges */}
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5 text-[11px] tabular-nums">
                    <div className="rounded bg-[var(--bg-subtle)] px-2 py-1 border border-[var(--border)]">
                      <div className="text-[var(--ink-muted)]">RS vs 大盤</div>
                      <div className="font-bold text-[var(--ink-primary)] truncate" title={rsText}>
                        {rsText}
                      </div>
                    </div>
                    <div className="rounded bg-[var(--bg-subtle)] px-2 py-1 border border-[var(--border)]">
                      <div className="text-[var(--ink-muted)]">BBW 百分位</div>
                      <div
                        className={`font-bold ${
                          bbwVal !== null && bbwVal <= 10
                            ? 'text-[var(--breakout)]'
                            : bbwVal !== null && bbwVal <= 25
                            ? 'text-[var(--success)]'
                            : 'text-[var(--ink-primary)]'
                        }`}
                      >
                        {bbwDisplay}
                      </div>
                    </div>
                    <div className="rounded bg-[var(--bg-subtle)] px-2 py-1 border border-[var(--border)]">
                      <div className="text-[var(--ink-muted)]">量比</div>
                      <div className="font-bold text-[var(--ink-primary)]">{volDisplay}</div>
                    </div>
                    <div className="rounded bg-[var(--bg-subtle)] px-2 py-1 border border-[var(--border)]">
                      <div className="text-[var(--ink-muted)]">技術狀態</div>
                      <div className="font-bold text-[var(--ink-primary)]">{stateDisplay}</div>
                    </div>
                    <div className="rounded bg-[var(--bg-subtle)] px-2 py-1 border border-[var(--border)]">
                      <div className="text-[var(--ink-muted)]">Fib 1.618 R:R</div>
                      <div className="font-bold text-[var(--ink-primary)]">{rrDisplay}</div>
                    </div>
                  </div>

                  {/* 90-Day Time Stop Bar for SEED */}
                  {item.pool === 'SEED' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className="text-[var(--ink-muted)]">
                          SEED 追蹤起算：{item.seedAddedDate}（已追蹤 {item.daysInSeed} / 90 天）
                        </span>
                        <span
                          className={`font-bold ${
                            item.isExpired90d
                              ? 'text-[var(--danger)]'
                              : item.isApproaching90d
                              ? 'text-[var(--warn)]'
                              : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          {item.status90dLabel}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden border border-[var(--border)]">
                        <div
                          className={`h-full ${
                            item.isExpired90d
                              ? 'bg-[var(--danger)]'
                              : item.isApproaching90d
                              ? 'bg-[var(--warn)]'
                              : 'bg-[var(--accent)]'
                          }`}
                          style={{ width: `${seedProgressPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="text-xs text-[var(--ink-secondary)] leading-relaxed border-t border-[var(--border)] pt-2">
                    {item.notes}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {subView === 'themes' && (
        <div className="space-y-5">
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {bottleneckThemes.map((t) => (
              <div key={t.id} className="bento-card p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent)]">
                    賽道 #{t.id} · {t.catalystTag}
                  </span>
                  {t.relatedEtf && (
                    <span className="text-xs font-bold text-[var(--ink-muted)]">
                      基準 ETF：{t.relatedEtf}
                    </span>
                  )}
                </div>
                <h2 className="text-base font-bold text-[var(--ink-primary)]">{t.name}</h2>
                <div className="text-xs text-[var(--ink-secondary)] space-y-1">
                  <div>
                    <span className="font-semibold text-[var(--ink-primary)]">硬約束瓶頸點：</span>
                    {t.bottleneckNodes}
                  </div>
                  <div>
                    <span className="font-semibold text-[var(--ink-primary)]">關鍵觀察指標：</span>
                    {t.keyIndicators}
                  </div>
                  <div>
                    <span className="font-semibold text-[var(--accent)]">台股供應鏈對照：</span>
                    {t.twSupplyChainHint}
                  </div>
                </div>
              </div>
            ))}
          </section>

          <section className="bento-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Warning size={18} className="text-[var(--warn)]" weight="bold" aria-hidden="true" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                雙池資金配置與停損紀律規則
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--ink-muted)]">
                    <th className="py-2 pr-3 font-semibold">池別 / 緩衝</th>
                    <th className="py-2 px-3 font-semibold">定位與門檻</th>
                    <th className="py-2 px-3 font-semibold">單一上限</th>
                    <th className="py-2 px-3 font-semibold">整體配比</th>
                    <th className="py-2 px-3 font-semibold">進場與加減碼</th>
                    <th className="py-2 pl-3 font-semibold">停損 / 淘汰紀律</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {bottleneckRules.map((r) => (
                    <tr key={r.poolName}>
                      <td className="py-2.5 pr-3 font-bold text-[var(--ink-primary)] whitespace-nowrap">
                        {r.poolName}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--ink-secondary)]">{r.criteria}</td>
                      <td className="py-2.5 px-3 font-semibold tabular-nums whitespace-nowrap">
                        {r.singleStockCap}
                      </td>
                      <td className="py-2.5 px-3 font-semibold tabular-nums whitespace-nowrap">
                        {r.totalAllocation}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--ink-secondary)]">{r.entryRule}</td>
                      <td className="py-2.5 pl-3 text-[var(--ink-secondary)]">
                        {r.stopAndExitRule}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subView === 'prompt' && (
        <section className="bento-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkle size={18} className="text-[var(--accent)]" weight="bold" aria-hidden="true" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                每週新興瓶頸產業偵測 Prompt（對齊 8 分制與週六排程）
              </h2>
            </div>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              {copiedPrompt ? (
                <>
                  <Check size={14} weight="bold" aria-hidden="true" />
                  <span>已複製 Prompt</span>
                </>
              ) : (
                <>
                  <Copy size={14} aria-hidden="true" />
                  <span>一鍵複製 Prompt</span>
                </>
              )}
            </button>
          </div>

          <textarea
            readOnly
            rows={14}
            value={BOTTLENECK_WEEKLY_PROMPT}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3 text-xs leading-relaxed text-[var(--ink-secondary)] font-mono"
          />
        </section>
      )}
    </div>
  );
}
