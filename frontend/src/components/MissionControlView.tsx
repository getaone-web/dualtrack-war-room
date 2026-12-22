import {
  ArrowRight,
  ArrowsClockwise,
  Broadcast,
  CheckCircle,
  Crosshair,
  Flame,
  Intersect,
  Prohibit,
  ShieldWarning,
  Timer,
  TrendUp,
  WarningCircle,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { NON_AI_BENCHMARK_ETFS, enrichBottleneckItem, isPlaceholderSymbol } from '../engine/bottleneckEngine';
import type {
  BottleneckWatchItem,
  ColorConvention,
  IndustryEtfRadarItem,
  LiveQuote,
  MarketRegime,
  PortfolioExposureSummary,
  UnifiedStockSignal,
} from '../types/warRoom';
import { formatPct, formatPrice, formatTwd, getDeltaColorClass } from '../utils/formatters';
import { PriceThermometer } from './PriceThermometer';

interface MissionControlViewProps {
  regimeHistory: MarketRegime[];
  signals: UnifiedStockSignal[];
  exposure: PortfolioExposureSummary;
  bottleneckItems: BottleneckWatchItem[];
  industryRadar: IndustryEtfRadarItem[];
  isLoadingIndustryRadar: boolean;
  quotes: Record<string, LiveQuote>;
  colorConvention: ColorConvention;
  onSelectSymbol: (symbol: string) => void;
  onGoToPortfolio: () => void;
  onGoToBottleneck: () => void;
  onRefreshIndustryRadar: () => void;
}

export function MissionControlView({
  regimeHistory,
  signals,
  exposure,
  bottleneckItems,
  industryRadar,
  isLoadingIndustryRadar,
  quotes,
  colorConvention,
  onSelectSymbol,
  onGoToPortfolio,
  onGoToBottleneck,
  onRefreshIndustryRadar,
}: MissionControlViewProps) {
  const [regimeIdx, setRegimeIdx] = useState(0);
  const regime = regimeHistory[regimeIdx] ?? regimeHistory[0];

  const p0 = signals.filter((s) => s.bucket === 'P0_URGENT');
  const p1 = signals.filter((s) => s.bucket === 'P1_LEFT_BUY');
  const p2 = signals.filter((s) => s.bucket === 'P2_RIGHT_BREAKOUT');
  const p4 = signals.filter((s) => s.bucket === 'P4_BLOCKED');
  const dualTrack = signals.filter((s) => s.isDualTrack);
  const enrichedBottleneck = bottleneckItems
    .filter((b) => !isPlaceholderSymbol(b.symbol))
    .map((b) => enrichBottleneckItem(b));
  const expiredSeedItems = enrichedBottleneck.filter((b) => b.isExpired90d);

  // Margin gauge position between 120% and 200%
  const marginPctPos = Math.max(
    4,
    Math.min(96, ((regime.twMarginRatioPct - 120) / (200 - 120)) * 100)
  );
  const margin140Pos = ((140 - 120) / (200 - 120)) * 100; // 25%
  const margin145Pos = ((145 - 120) / (200 - 120)) * 100; // 31.25%
  const margin165Pos = ((165 - 120) / (200 - 120)) * 100; // 56.25%

  const exposureBarPct = Math.min(100, exposure.totalExposurePct);
  const capMaxPos = Math.min(100, exposure.regimeCapMax);

  return (
    <div className="space-y-6">
      {/* Top Asymmetric Macro & Exposure Bento Row */}
      <section aria-label="大盤環境與控倉儀表" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left 7 cols: Macro Regime & Margin Gauge */}
        <div className="bento-card p-5 lg:col-span-7 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                    regime.light === 'RED'
                      ? 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)]'
                      : regime.light === 'YELLOW'
                      ? 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--warn-border)]'
                      : 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]'
                  }`}
                >
                  {regime.lightLabel}
                </span>
                <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                  週報基準：{regime.date}
                </span>
              </div>
              <h1 className="mt-2 text-xl font-bold tracking-tight text-[var(--ink-primary)]">
                台美股環境濾網與融資維持率
              </h1>
            </div>

            {regimeHistory.length > 1 && (
              <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-0.5 border border-[var(--border)]">
                {regimeHistory.map((item, idx) => (
                  <button
                    key={item.date}
                    type="button"
                    onClick={() => setRegimeIdx(idx)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                      idx === regimeIdx
                        ? 'bg-[var(--bg-card)] text-[var(--ink-primary)] shadow-2xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {item.date}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Margin Maintenance Gauge */}
          <div className="bento-subtle p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--ink-secondary)]">
                台股上市估算融資維持率（140% 斷頭｜145% 掃描｜165% 過熱）
              </span>
              <span className="font-bold text-sm text-[var(--ink-primary)] tabular-nums">
                {regime.twMarginRatioPct.toFixed(2)}%
              </span>
            </div>
            <div className="relative h-3 w-full rounded-full bg-[var(--bg-card)] border border-[var(--border)] overflow-hidden">
              <div
                className="absolute top-0 bottom-0 left-0 bg-[var(--danger)]/25"
                style={{ width: `${margin140Pos}%` }}
              />
              <div
                className="absolute top-0 bottom-0 bg-[var(--warn)]/20"
                style={{ left: `${margin140Pos}%`, width: `${margin145Pos - margin140Pos}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--danger)]"
                style={{ left: `${margin140Pos}%` }}
                title="140% 強制斷頭警戒線"
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--warn)]"
                style={{ left: `${margin145Pos}%` }}
                title="145% 左側超賣掃描啟動線"
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--accent)]/60"
                style={{ left: `${margin165Pos}%` }}
                title="165% 槓桿過熱警戒線"
              />
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-4 w-4 rounded-full border-2 border-white bg-[var(--accent)] shadow-sm"
                style={{ left: `${marginPctPos}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
              <span>{regime.twMarginRatioNote}</span>
              <span className="tabular-nums">
                融資餘額：{regime.twMarginBalanceBillion.toLocaleString()} 億（{regime.twMarginDeltaText}）
              </span>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
            {regime.weeklyStrategyNote}
          </p>
        </div>

        {/* Right 5 cols: Real-time Exposure Cap Card */}
        <div className="bento-card p-5 lg:col-span-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                實戰倉位控管儀表
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                建議水位上限：{regime.exposureCapMin}% – {regime.exposureCapMax}%
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToPortfolio}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <span>管理持倉</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-extrabold tracking-tight text-[var(--ink-primary)] tabular-nums">
                {exposure.totalExposurePct.toFixed(1)}%
              </span>
              <span
                className={`text-xs font-bold tabular-nums ${
                  exposure.isOverExposed ? 'text-[var(--danger)]' : 'text-[var(--success)]'
                }`}
              >
                {exposure.isOverExposed
                  ? `已超上限 ${Math.abs(exposure.remainingToCapPct).toFixed(1)}%`
                  : `尚餘可加倉空間 ${exposure.remainingToCapPct.toFixed(1)}%`}
              </span>
            </div>

            <div className="relative h-3.5 w-full rounded-full bg-[var(--bg-subtle)] border border-[var(--border)] overflow-hidden">
              <div
                className={`h-full transition-transform ${
                  exposure.isOverExposed ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'
                }`}
                style={{ width: `${exposureBarPct}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--warn)]"
                style={{ left: `${capMaxPos}%` }}
                title={`紅燈上限 ${regime.exposureCapMax}%`}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="bento-subtle p-2.5">
                <div className="text-[11px] text-[var(--ink-muted)]">總資金</div>
                <div className="mt-0.5 text-xs font-bold text-[var(--ink-primary)] tabular-nums">
                  {formatTwd(exposure.totalCapitalTwd)}
                </div>
              </div>
              <div className="bento-subtle p-2.5">
                <div className="text-[11px] text-[var(--ink-muted)]">右側動能</div>
                <div className="mt-0.5 text-xs font-bold text-[var(--breakout)] tabular-nums">
                  {exposure.rightExposurePct.toFixed(1)}%
                </div>
              </div>
              <div className="bento-subtle p-2.5">
                <div className="text-[11px] text-[var(--ink-muted)]">左側價值</div>
                <div className="mt-0.5 text-xs font-bold text-[var(--success)] tabular-nums">
                  {exposure.leftExposurePct.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>

          <div className="text-xs text-[var(--ink-muted)] border-t border-[var(--border)] pt-3">
            左側雷達：{regime.leftOversoldStatus}
          </div>
        </div>
      </section>

      {/* Non-AI Industry ETF Radar Strip */}
      <section aria-label="非老 AI 產業風向雷達" className="bento-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Broadcast size={19} className="text-[var(--accent)]" weight="bold" aria-hidden="true" />
            <h2 className="text-base font-bold text-[var(--ink-primary)]">
              非老 AI 產業風向雷達（GRID / ITA / PAVE vs SPY）
            </h2>
            {expiredSeedItems.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--danger)] tabular-nums">
                <Timer size={12} weight="bold" aria-hidden="true" />
                {expiredSeedItems.length} 檔 SEED 滿 90 天：{expiredSeedItems.map((x) => x.symbol).join(', ')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefreshIndustryRadar}
              disabled={isLoadingIndustryRadar}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] cursor-pointer disabled:opacity-60"
            >
              <ArrowsClockwise
                size={13}
                className={isLoadingIndustryRadar ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              <span>{isLoadingIndustryRadar ? '偵測中' : '更新風向'}</span>
            </button>
            <button
              type="button"
              onClick={onGoToBottleneck}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)] hover:border-[var(--border-strong)] cursor-pointer"
            >
              <span>進入新興瓶頸</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {NON_AI_BENCHMARK_ETFS.map((cfg) => {
            const live = industryRadar.find((r) => r.symbol === cfg.symbol);
            const q = quotes[cfg.symbol];
            const price = live?.price || q?.price || 0;
            const changePct = live?.changePct ?? q?.changePct;
            const activeTrackSymbols = enrichedBottleneck
              .filter((b) => b.pool === 'ACTIVE' && b.sourceEtf === cfg.symbol)
              .map((b) => b.symbol);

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
                        {live?.statusLabel ?? '待偵測'}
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

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>
                    20D RS:{' '}
                    <strong className="text-[var(--ink-primary)]">
                      {live?.rs20VsSpy != null
                        ? `${live.rs20VsSpy >= 0 ? '+' : ''}${live.rs20VsSpy.toFixed(1)}%`
                        : '—'}
                    </strong>
                    {' · '}BBW:{' '}
                    <strong className="text-[var(--ink-primary)]">
                      {live?.bbwPct != null ? `${live.bbwPct.toFixed(1)}%` : '—'}
                    </strong>
                  </span>
                  {activeTrackSymbols.length > 0 && (
                    <span className="font-semibold text-[var(--accent)]">
                      主池：{activeTrackSymbols.join(' · ')}
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-[var(--ink-secondary)] leading-snug">
                  {live?.actionHint ?? cfg.focusSummary}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Action Priority Bento Grid */}
      <section aria-label="今日行動分流清單" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* P0 Urgent */}
        <div className="bento-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldWarning size={20} className="text-[var(--danger)]" weight="bold" aria-hidden="true" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                P0 緊急防守與停損警戒
              </h2>
            </div>
            <span className="text-xs font-bold text-[var(--ink-muted)] tabular-nums">
              {p0.length} 檔
            </span>
          </div>

          {p0.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-sm text-[var(--success)]">
              <CheckCircle size={18} weight="bold" aria-hidden="true" />
              <span>目前無持有部位或合格標的跌破／瀕臨停損線，防守紀律良好。</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {p0.map((s) => (
                <SignalCardRow
                  key={s.symbol}
                  signal={s}
                  tone="danger"
                  colorConvention={colorConvention}
                  onSelect={() => onSelectSymbol(s.symbol)}
                />
              ))}
            </div>
          )}
        </div>

        {/* P1 Left Buy */}
        <div className="bento-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Crosshair size={20} className="text-[var(--success)]" weight="bold" aria-hidden="true" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                P1 左側 4M 甜蜜獵殺區（已過濾紅旗）
              </h2>
            </div>
            <span className="text-xs font-bold text-[var(--success)] tabular-nums">
              {p1.length} 檔達標
            </span>
          </div>

          {p1.length === 0 ? (
            <div className="bento-subtle px-4 py-3 text-sm text-[var(--ink-muted)]">
              目前無非紅旗標的落入 7 折／5 折買點，請參考「左側 4M 估值」追蹤貼近買點標的。
            </div>
          ) : (
            <div className="space-y-2.5">
              {p1.map((s) => (
                <SignalCardRow
                  key={s.symbol}
                  signal={s}
                  tone="success"
                  colorConvention={colorConvention}
                  onSelect={() => onSelectSymbol(s.symbol)}
                />
              ))}
            </div>
          )}
        </div>

        {/* P2 Right Breakout */}
        <div className="bento-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendUp size={20} className="text-[var(--breakout)]" weight="bold" aria-hidden="true" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                P2 右側動能蓄勢與突破
              </h2>
            </div>
            <span className="text-xs font-bold text-[var(--breakout)] tabular-nums">
              {p2.length} 檔進入射程
            </span>
          </div>

          {regime.light === 'RED' && (
            <div className="flex items-center gap-2 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-xs font-semibold text-[var(--warn)]">
              <WarningCircle size={16} weight="bold" aria-hidden="true" />
              <span>
                大盤紅燈防禦期：右側突破已降權排序，總倉位嚴控 {regime.exposureCapMin}%–{regime.exposureCapMax}%，嚴禁追高超過 Pivot +5%。
              </span>
            </div>
          )}

          {p2.length === 0 ? (
            <div className="bento-subtle px-4 py-3 text-sm text-[var(--ink-muted)]">
              目前合格 VCP 標的均尚在 Pivot 下方 2.5% 以上蓄勢整理，可至「右側 VCP」查看 10 檔完整距離。
            </div>
          ) : (
            <div className="space-y-2.5">
              {p2.map((s) => (
                <SignalCardRow
                  key={s.symbol}
                  signal={s}
                  tone="breakout"
                  colorConvention={colorConvention}
                  onSelect={() => onSelectSymbol(s.symbol)}
                />
              ))}
            </div>
          )}
        </div>

        {/* P4 Blocked Guardrail */}
        <div className="bento-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Prohibit size={20} className="text-[var(--warn)]" weight="bold" aria-hidden="true" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                P4 紀律攔截區（禁止買進／觀望）
              </h2>
            </div>
            <span className="text-xs font-bold text-[var(--warn)] tabular-nums">
              {p4.length} 檔攔截
            </span>
          </div>

          <div className="space-y-2.5">
            {p4.map((s) => (
              <SignalCardRow
                key={s.symbol}
                signal={s}
                tone="warn"
                colorConvention={colorConvention}
                onSelect={() => onSelectSymbol(s.symbol)}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Dual-Track Overlap Radar */}
      <section aria-label="雙軌交集雷達" className="bento-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Intersect size={20} className="text-[var(--accent)]" weight="bold" aria-hidden="true" />
            <h2 className="text-base font-bold text-[var(--ink-primary)]">
              雙軌交集雷達（同時涵蓋右側趨勢與左側 4M 估值）
            </h2>
          </div>
          <span className="text-xs text-[var(--ink-muted)]">
            共 {dualTrack.length} 檔交集標的
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                <th className="py-2 pr-3 font-semibold">標的</th>
                <th className="py-2 px-3 font-semibold text-right">現價</th>
                <th className="py-2 px-3 font-semibold">右側趨勢狀態</th>
                <th className="py-2 px-3 font-semibold">左側 4M 估值位階</th>
                <th className="py-2 pl-3 font-semibold">戰情室綜合判定</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {dualTrack.map((s) => (
                <tr
                  key={s.symbol}
                  onClick={() => onSelectSymbol(s.symbol)}
                  className="hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <td className="py-2.5 pr-3">
                    <div className="font-bold text-[var(--ink-primary)]">{s.symbol}</div>
                    <div className="text-xs text-[var(--ink-muted)]">{s.name}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">
                    <div className="font-bold text-[var(--ink-primary)]">
                      {formatPrice(s.livePrice, s.market)}
                    </div>
                    {s.changePct !== undefined && (
                      <div
                        className={`text-xs font-semibold ${getDeltaColorClass(
                          s.changePct,
                          s.market,
                          colorConvention
                        )}`}
                      >
                        {formatPct(s.changePct)}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-[var(--ink-secondary)]">
                    {s.rightAlert
                      ? `合格入選｜Pivot ${formatPrice(s.rightAlert.pivotPrice, s.market)}`
                      : s.rightPool?.statusLabel ?? '-'}
                  </td>
                  <td className="py-2.5 px-3 text-xs tabular-nums">
                    {s.valuation ? (
                      <span className="text-[var(--ink-secondary)]">
                        7折 {formatPrice(s.valuation.aiBuyPrice, s.market)}（
                        {formatPct(s.valuation.pctToAiBuy * 100)}）
                      </span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td className="py-2.5 pl-3 text-xs font-semibold text-[var(--accent)]">
                    {s.headlineAction}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function SignalCardRow({
  signal,
  tone,
  colorConvention,
  onSelect,
}: {
  signal: UnifiedStockSignal;
  tone: 'danger' | 'success' | 'breakout' | 'warn';
  colorConvention: ColorConvention;
  onSelect: () => void;
}) {
  const toneBorder =
    tone === 'danger'
      ? 'border-[var(--danger-border)] bg-[var(--danger-bg)]/45'
      : tone === 'success'
      ? 'border-[var(--success-border)] bg-[var(--success-bg)]/40'
      : tone === 'breakout'
      ? 'border-[var(--breakout-border)] bg-[var(--breakout-bg)]/40'
      : 'border-[var(--warn-border)] bg-[var(--warn-bg)]/40';

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left rounded-xl border p-3.5 transition-colors hover:border-[var(--border-strong)] cursor-pointer space-y-2 ${toneBorder}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm text-[var(--ink-primary)]">{signal.symbol}</span>
            <span className="text-xs text-[var(--ink-secondary)]">{signal.name}</span>
            {signal.isHeldAlert && (
              <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold bg-[var(--accent)] text-white">
                <Flame size={11} weight="fill" aria-hidden="true" />
                持倉中
              </span>
            )}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
            {signal.headlineAction}
          </div>
        </div>
        <div className="text-right tabular-nums shrink-0">
          <div className="text-sm font-bold text-[var(--ink-primary)]">
            {formatPrice(signal.livePrice, signal.market)}
          </div>
          {signal.changePct !== undefined && (
            <div
              className={`text-xs font-semibold ${getDeltaColorClass(
                signal.changePct,
                signal.market,
                colorConvention
              )}`}
            >
              {formatPct(signal.changePct)}
            </div>
          )}
        </div>
      </div>

      {signal.valuation && (tone === 'success' || tone === 'warn') && (
        <PriceThermometer
          mode="left"
          market={signal.market}
          livePrice={signal.livePrice}
          mosPrice={signal.valuation.mosPrice}
          aiBuyPrice={signal.valuation.aiBuyPrice}
          stickerPrice={signal.valuation.stickerPrice}
          isRedFlag={signal.leftRule1?.isRedFlag}
        />
      )}

      {signal.rightAlert && (tone === 'breakout' || tone === 'danger') && (
        <PriceThermometer
          mode="right"
          market={signal.market}
          livePrice={signal.livePrice}
          stopLoss={signal.rightAlert.stopLossPrice}
          ema20={signal.rightAlert.trailingEma20}
          pivot={signal.rightAlert.pivotPrice}
          maxChase={signal.rightAlert.maxChasePrice}
        />
      )}

      {(signal.reasons.length > 0 || signal.guardrails.length > 0) && (
        <div className="text-xs text-[var(--ink-secondary)] space-y-0.5">
          {signal.guardrails.map((g, i) => (
            <div key={i} className="font-semibold text-[var(--warn)]">
              • {g}
            </div>
          ))}
          {signal.reasons.slice(0, 2).map((r, i) => (
            <div key={i}>• {r}</div>
          ))}
        </div>
      )}
    </button>
  );
}
