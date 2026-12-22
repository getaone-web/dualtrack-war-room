import { CheckCircle, Lightning, MagnifyingGlass, Warning } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { computeSectorConcentration } from '../engine/signalEngine';
import { analyzeVcpBollingerFib } from '../engine/vcpTechnicalEngine';
import { fetchHistoricalCandles } from '../services/quoteService';
import type {
  ColorConvention,
  MarketRegime,
  PoolStatusCategory,
  RightSidePoolItem,
  UnifiedStockSignal,
  VcpFourWeekEntry,
  VcpTechnicalAnalysis,
} from '../types/warRoom';
import { formatPct, formatPrice, getDeltaColorClass } from '../utils/formatters';
import { PriceThermometer } from './PriceThermometer';

interface RightSideVcpViewProps {
  signals: UnifiedStockSignal[];
  rightPool: RightSidePoolItem[];
  vcpFourWeek: VcpFourWeekEntry[];
  regime: MarketRegime;
  colorConvention: ColorConvention;
  gasUrl: string;
  gasToken: string;
  workerUrl: string;
  onSelectSymbol: (symbol: string) => void;
}

type SubView = 'alerts' | 'four_week' | 'pool';

export function RightSideVcpView({
  signals,
  rightPool,
  vcpFourWeek,
  regime,
  colorConvention,
  gasUrl,
  gasToken,
  workerUrl,
  onSelectSymbol,
}: RightSideVcpViewProps) {
  const [subView, setSubView] = useState<SubView>('alerts');
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'US' | 'TW'>('ALL');
  const [poolStatusFilter, setPoolStatusFilter] = useState<'ALL' | PoolStatusCategory>('ALL');
  const [query, setQuery] = useState('');
  const [scanMap, setScanMap] = useState<Record<string, VcpTechnicalAnalysis>>({});
  const [isScanning, setIsScanning] = useState(false);
  const [scanTimestamp, setScanTimestamp] = useState<string | null>(null);

  const qualifiedSignals = useMemo(
    () =>
      signals.filter((s) => {
        if (!s.rightAlert) return false;
        if (marketFilter !== 'ALL' && s.market !== marketFilter) return false;
        return true;
      }),
    [signals, marketFilter]
  );

  const sectorConcentration = useMemo(
    () => computeSectorConcentration(qualifiedSignals.map((s) => s.rightAlert!)),
    [qualifiedSignals]
  );
  const overConcentrated = sectorConcentration.filter((c) => c.exceedsCap);

  const handleBatchScan = async () => {
    if (isScanning || qualifiedSignals.length === 0) return;
    setIsScanning(true);
    try {
      const next: Record<string, VcpTechnicalAnalysis> = { ...scanMap };
      for (let i = 0; i < qualifiedSignals.length; i += 2) {
        const chunk = qualifiedSignals.slice(i, i + 2);
        await Promise.all(
          chunk.map(async (s) => {
            const res = await fetchHistoricalCandles(s.symbol, 'daily', {
              gasUrl,
              gasToken,
              workerUrl,
            });
            if (res.candles.length > 0) {
              const analyzed = analyzeVcpBollingerFib(res.candles, {
                sheetPivot: s.rightAlert?.pivotPrice,
                sheetStop: s.rightAlert?.stopLossPrice,
              });
              if (analyzed) next[s.symbol] = analyzed;
            }
          })
        );
        setScanMap({ ...next });
        if (i + 2 < qualifiedSignals.length) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      setScanTimestamp(
        new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })
      );
    } finally {
      setIsScanning(false);
    }
  };

  const filteredFourWeek = useMemo(
    () =>
      vcpFourWeek.filter((v) => {
        if (marketFilter !== 'ALL' && v.market !== marketFilter) return false;
        if (
          query &&
          !`${v.symbol} ${v.name} ${v.sector}`.toLowerCase().includes(query.toLowerCase())
        ) {
          return false;
        }
        return true;
      }),
    [vcpFourWeek, marketFilter, query]
  );

  const filteredPool = useMemo(
    () =>
      rightPool.filter((p) => {
        if (marketFilter !== 'ALL' && p.market !== marketFilter) return false;
        if (poolStatusFilter !== 'ALL' && p.statusCategory !== poolStatusFilter) return false;
        if (
          query &&
          !`${p.symbol} ${p.name} ${p.sector} ${p.statusNote}`
            .toLowerCase()
            .includes(query.toLowerCase())
        ) {
          return false;
        }
        return true;
      }),
    [rightPool, marketFilter, poolStatusFilter, query]
  );

  return (
    <div className="space-y-5">
      {/* Header & Filter Bar */}
      <div className="bento-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[var(--ink-primary)]">
            右側動能觀察與 VCP 突破追蹤
          </h1>
          <p className="text-xs text-[var(--ink-muted)]">
            本週合格 {qualifiedSignals.length} 檔 · 4週演進 {vcpFourWeek.length} 檔 · 總觀察池{' '}
            {rightPool.length} 檔（目前：{regime.lightLabel} 上限 {regime.exposureCapMin}%–
            {regime.exposureCapMax}%）
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-[var(--bg-subtle)] p-0.5 border border-[var(--border)]">
            {(
              [
                ['alerts', '本週精選 10 檔'],
                ['four_week', '近 4 週演進'],
                ['pool', '54 檔觀察池'],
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

          <div className="flex rounded-lg bg-[var(--bg-subtle)] p-0.5 border border-[var(--border)]">
            {(['ALL', 'US', 'TW'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarketFilter(m)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  marketFilter === m
                    ? 'bg-[var(--bg-card)] text-[var(--ink-primary)] shadow-2xs'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {m === 'ALL' ? '全部' : m === 'US' ? '美股' : '台股'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SubView 1: 10 Qualified VCP Breakout Alerts */}
      {subView === 'alerts' && (
        <div className="space-y-4">
          {/* Sub-sector concentration cap check (<= 2 per sector) + Pine v6 Batch Scan */}
          <div className="bento-subtle px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--ink-secondary)]">
                細分族群集中度（上限 2 檔）：
              </span>
              {overConcentrated.length > 0 ? (
                <span className="font-bold text-[var(--warn)]">
                  ⚠️ {overConcentrated.map((c) => `${c.sector} (${c.count}檔)`).join('、')} 超過上限
                </span>
              ) : (
                <span className="font-bold text-[var(--success)]">
                  ✅ 全部符合 ≤ 2 檔分散紀律
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {scanTimestamp && (
                <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                  已掃描 {scanTimestamp}
                </span>
              )}
              <button
                type="button"
                onClick={handleBatchScan}
                disabled={isScanning}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
              >
                <Lightning size={14} weight="fill" aria-hidden="true" />
                <span>{isScanning ? '掃描 K 線中...' : 'Pine v6 批次掃描 10 檔'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {qualifiedSignals.map((s) => {
            const alert = s.rightAlert!;
            return (
              <article
                key={s.symbol}
                onClick={() => onSelectSymbol(s.symbol)}
                className="bento-card p-5 space-y-3.5 hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-[var(--ink-primary)]">
                        {s.symbol}
                      </span>
                      <span className="text-sm font-medium text-[var(--ink-secondary)]">
                        {s.name}
                      </span>
                      {alert.weeksSelected && (
                        <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent)] tabular-nums">
                          連 {alert.weeksSelected} 週
                        </span>
                      )}
                      {s.trackType && (
                        <span className="rounded bg-[var(--bg-subtle)] border border-[var(--border)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                          Track {s.trackType}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--ink-muted)]">
                      {alert.sector ?? s.sector}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-base font-bold text-[var(--ink-primary)]">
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
                  </div>
                </div>

                <PriceThermometer
                  mode="right"
                  market={s.market}
                  livePrice={s.livePrice}
                  stopLoss={alert.stopLossPrice}
                  ema20={alert.trailingEma20}
                  pivot={alert.pivotPrice}
                  maxChase={alert.maxChasePrice}
                />

                <div className="grid grid-cols-4 gap-2 bento-subtle p-2.5 text-center tabular-nums">
                  <div>
                    <div className="text-[10px] text-[var(--ink-muted)]">Pivot 買點</div>
                    <div className="text-xs font-bold text-[var(--breakout)]">
                      {formatPrice(alert.pivotPrice, s.market)}
                    </div>
                    <div className="text-[10px] text-[var(--ink-muted)]">
                      {formatPct(s.distToPivotPct)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ink-muted)]">+5% 禁追</div>
                    <div className="text-xs font-bold text-[var(--ink-primary)]">
                      {formatPrice(alert.maxChasePrice, s.market)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ink-muted)]">20EMA 停利</div>
                    <div className="text-xs font-bold text-[var(--ink-primary)]">
                      {formatPrice(alert.trailingEma20, s.market)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ink-muted)]">防守停損</div>
                    <div className="text-xs font-bold text-[var(--danger)]">
                      {formatPrice(alert.stopLossPrice, s.market)}
                    </div>
                    <div className="text-[10px] text-[var(--ink-muted)]">
                      {formatPct(s.distToStopPct)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  {alert.hasWarning ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--warn)]">
                      <Warning size={14} weight="bold" aria-hidden="true" />
                      {alert.warningReason}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--success)]">
                      <CheckCircle size={14} weight="bold" aria-hidden="true" />
                      14 日財報已拆雷 · {s.headlineAction}
                    </span>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-[var(--ink-secondary)] line-clamp-2">
                  {alert.notes}
                </p>

                {scanMap[s.symbol] && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border)] px-2.5 py-1.5 text-[11px] tabular-nums">
                    <span className="font-bold text-[var(--accent)]">
                      {scanMap[s.symbol].vcpMonitorState === 'BREAKOUT'
                        ? '🚀 突破觸發'
                        : scanMap[s.symbol].vcpMonitorState === 'SQUEEZE_READY'
                        ? '💎 擠壓待破'
                        : scanMap[s.symbol].vcpMonitorState === 'BULL_CONSOLIDATING'
                        ? '🟢 多頭整理'
                        : '⚪ 趨勢未齊'}
                    </span>
                    <span>
                      BBW分位：{scanMap[s.symbol].bbwPct !== null ? `${scanMap[s.symbol].bbwPct!.toFixed(1)}%` : '-'}
                    </span>
                    <span>
                      量比：{scanMap[s.symbol].volRatio20 !== null ? `${scanMap[s.symbol].volRatio20!.toFixed(2)}x` : '-'}
                    </span>
                    <span>
                      R:R：{scanMap[s.symbol].rr1618 !== null ? `1:${scanMap[s.symbol].rr1618!.toFixed(2)}` : '-'}
                    </span>
                  </div>
                )}
              </article>
            );
          })}
          </div>
        </div>
      )}

      {/* SubView 2: 4-Week Evolution Matrix */}
      {subView === 'four_week' && (
        <div className="bento-card p-5 space-y-4">
          <div className="flex items-center gap-2 max-w-sm rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5">
            <MagnifyingGlass size={16} className="text-[var(--ink-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜尋代號、名稱或族群..."
              className="w-full bg-transparent text-sm text-[var(--ink-primary)] outline-none"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--ink-muted)]">
                  <th className="py-2 pr-3 font-semibold">標的 / 週數</th>
                  <th className="py-2 px-3 font-semibold">W-3 (11/21)</th>
                  <th className="py-2 px-3 font-semibold">W-2 (11/28)</th>
                  <th className="py-2 px-3 font-semibold">W-1 (12/05)</th>
                  <th className="py-2 px-3 font-semibold">本週 (12/12)</th>
                  <th className="py-2 pl-3 font-semibold">Pivot / 停損</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredFourWeek.map((v) => (
                  <tr
                    key={v.symbol}
                    onClick={() => onSelectSymbol(v.symbol)}
                    className="hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer align-top"
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <div className="font-bold text-sm text-[var(--ink-primary)]">{v.symbol}</div>
                      <div className="text-[var(--ink-secondary)]">{v.name}</div>
                      <div className="text-[11px] font-semibold text-[var(--accent)]">
                        {v.weeksLabel}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--ink-secondary)] min-w-[140px]">{v.w3}</td>
                    <td className="py-2.5 px-3 text-[var(--ink-secondary)] min-w-[140px]">{v.w2}</td>
                    <td className="py-2.5 px-3 text-[var(--ink-secondary)] min-w-[140px]">{v.w1}</td>
                    <td className="py-2.5 px-3 font-medium text-[var(--ink-primary)] min-w-[150px]">
                      {v.current}
                    </td>
                    <td className="py-2.5 pl-3 tabular-nums text-[var(--ink-secondary)] min-w-[140px]">
                      {v.pivotStopText}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SubView 3: 54-Stock Watchlist Pool */}
      {subView === 'pool' && (
        <div className="bento-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 w-full sm:w-72 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5">
              <MagnifyingGlass size={16} className="text-[var(--ink-muted)]" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜尋 54 檔觀察池..."
                className="w-full bg-transparent text-sm text-[var(--ink-primary)] outline-none"
              />
            </div>

            <select
              aria-label="篩選觀察池狀態"
              value={poolStatusFilter}
              onChange={(e) => setPoolStatusFilter(e.target.value as 'ALL' | PoolStatusCategory)}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-secondary)]"
            >
              <option value="ALL">全部狀態 ({rightPool.length})</option>
              <option value="qualified">合格入選</option>
              <option value="strong_candidate">強勢候補</option>
              <option value="watch_candidate">轉觀察候補</option>
              <option value="watching">觀察中</option>
              <option value="failed">未通過</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                  <th className="py-2 pr-3 font-semibold">市場 / 代碼</th>
                  <th className="py-2 px-3 font-semibold">名稱 / 產業</th>
                  <th className="py-2 px-3 font-semibold">篩選狀態</th>
                  <th className="py-2 pl-3 font-semibold">狀態備註</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredPool.map((p) => (
                  <tr
                    key={p.symbol}
                    onClick={() => onSelectSymbol(p.symbol)}
                    className="hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="text-[11px] font-semibold text-[var(--ink-muted)] mr-1.5">
                        {p.market}
                      </span>
                      <span className="font-bold text-[var(--ink-primary)]">{p.symbol}</span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[var(--ink-primary)]">{p.name}</div>
                      <div className="text-xs text-[var(--ink-muted)]">{p.sector}</div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${
                          p.statusCategory === 'qualified'
                            ? 'bg-[var(--success-bg)] text-[var(--success)]'
                            : p.statusCategory === 'strong_candidate'
                            ? 'bg-[var(--breakout-bg)] text-[var(--breakout)]'
                            : p.statusCategory === 'watch_candidate'
                            ? 'bg-[var(--warn-bg)] text-[var(--warn)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {p.statusLabel}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-xs text-[var(--ink-secondary)]">
                      {p.statusNote}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
