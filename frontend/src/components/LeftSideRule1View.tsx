import { ArrowCounterClockwise, Prohibit, Sliders } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import type {
  ColorConvention,
  LeftSideRule1Item,
  Rule1GlobalParams,
  UnifiedStockSignal,
} from '../types/warRoom';
import { formatPct, formatPrice, getDeltaColorClass } from '../utils/formatters';
import { PriceThermometer } from './PriceThermometer';

interface LeftSideRule1ViewProps {
  signals: UnifiedStockSignal[];
  globals: Rule1GlobalParams;
  stockOverrides: Record<
    string,
    Partial<Pick<LeftSideRule1Item, 'normalizedEps' | 'cagr5Y' | 'fairPe'>>
  >;
  colorConvention: ColorConvention;
  onChangeGlobals: (patch: Partial<Rule1GlobalParams>) => void;
  onResetGlobals: () => void;
  onChangeStockOverride: (
    symbol: string,
    patch: Partial<Pick<LeftSideRule1Item, 'normalizedEps' | 'cagr5Y' | 'fairPe'>>
  ) => void;
  onSelectSymbol: (symbol: string) => void;
}

export function LeftSideRule1View({
  signals,
  globals,
  stockOverrides,
  colorConvention,
  onChangeGlobals,
  onResetGlobals,
  onChangeStockOverride,
  onSelectSymbol,
}: LeftSideRule1ViewProps) {
  const [tierFilter, setTierFilter] = useState<'ALL' | 'A' | 'B' | 'C'>('ALL');
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'US' | 'TW'>('ALL');
  const [editingSymbol, setEditingSymbol] = useState<string | null>(null);

  const leftSignals = useMemo(
    () =>
      signals.filter((s) => {
        if (!s.leftRule1 || !s.valuation) return false;
        if (tierFilter !== 'ALL' && s.leftRule1.tierCategory !== tierFilter) return false;
        if (marketFilter !== 'ALL' && s.market !== marketFilter) return false;
        return true;
      }),
    [signals, tierFilter, marketFilter]
  );

  const sweetCount = leftSignals.filter(
    (s) => s.valuation?.zone === 'AI_70' || s.valuation?.zone === 'MOS_50'
  ).length;

  return (
    <div className="space-y-5">
      {/* Global Rule #1 What-If Sandbox */}
      <section aria-label="Rule #1 動態參數沙盒" className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sliders size={20} className="text-[var(--accent)]" weight="bold" aria-hidden="true" />
            <div>
              <h1 className="text-lg font-bold text-[var(--ink-primary)]">
                左側 Rule #1 &amp; 4M 估值獵殺清單（即時動態沙盒）
              </h1>
              <p className="text-xs text-[var(--ink-muted)]">
                調整參數即時重算 21 檔合理價、5 折 MOS 與 7 折 AI 買點（目前 {sweetCount} 檔處於買點區）
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onResetGlobals}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            <ArrowCounterClockwise size={14} aria-hidden="true" />
            <span>還原試算表預設</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SliderControl
            label="預測年限"
            valueText={`${globals.years} 年`}
            min={3}
            max={10}
            step={1}
            value={globals.years}
            onChange={(v) => onChangeGlobals({ years: v })}
          />
          <SliderControl
            label="最低年化報酬 (MARR)"
            valueText={`${(globals.marr * 100).toFixed(0)}%`}
            min={10}
            max={25}
            step={1}
            value={Math.round(globals.marr * 100)}
            onChange={(v) => onChangeGlobals({ marr: v / 100 })}
          />
          <SliderControl
            label="安全邊際 (MOS 折數)"
            valueText={`${(globals.mosDiscount * 100).toFixed(0)}%`}
            min={40}
            max={65}
            step={5}
            value={Math.round(globals.mosDiscount * 100)}
            onChange={(v) => onChangeGlobals({ mosDiscount: v / 100 })}
          />
          <SliderControl
            label="AI 回調買點折數"
            valueText={`${(globals.aiDiscount * 100).toFixed(0)}%`}
            min={60}
            max={85}
            step={5}
            value={Math.round(globals.aiDiscount * 100)}
            onChange={(v) => onChangeGlobals({ aiDiscount: v / 100 })}
          />
        </div>
      </section>

      {/* Tier & Market Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap rounded-lg bg-[var(--bg-card)] p-1 border border-[var(--border)]">
          {(
            [
              ['ALL', '全部 21 檔'],
              ['A', 'A級 頂級護城河'],
              ['B', 'B級 AI基建軍火商'],
              ['C', 'C級 超級循環'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTierFilter(k)}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                tierFilter === k
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex rounded-lg bg-[var(--bg-card)] p-1 border border-[var(--border)]">
          {(['ALL', 'US', 'TW'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMarketFilter(m)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                marketFilter === m
                  ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              {m === 'ALL' ? '全部' : m === 'US' ? '美股' : '台股'}
            </button>
          ))}
        </div>
      </div>

      {/* Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {leftSignals.map((s) => {
          const item = s.leftRule1!;
          const val = s.valuation!;
          const isEditing = editingSymbol === s.symbol;
          const ov = stockOverrides[s.symbol] ?? {};

          return (
            <article
              key={s.symbol}
              className={`bento-card p-5 space-y-3.5 transition-colors ${
                item.isRedFlag ? 'border-[var(--danger-border)]' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSymbol(s.symbol)}
                  className="text-left cursor-pointer group"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-[var(--ink-primary)] group-hover:text-[var(--accent)]">
                      {s.symbol}
                    </span>
                    <span className="text-sm font-medium text-[var(--ink-secondary)]">
                      {s.name}
                    </span>
                    <span className="rounded bg-[var(--bg-subtle)] border border-[var(--border)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--ink-primary)]">
                      4M: {item.rating4M}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--ink-muted)]">{item.tierLabel}</div>
                </button>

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

              {item.isRedFlag && (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs font-semibold text-[var(--danger)]">
                  <Prohibit size={16} weight="bold" className="shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{item.redFlagReason}</span>
                </div>
              )}

              <PriceThermometer
                mode="left"
                market={s.market}
                livePrice={s.livePrice}
                mosPrice={val.mosPrice}
                aiBuyPrice={val.aiBuyPrice}
                stickerPrice={val.stickerPrice}
                isRedFlag={item.isRedFlag}
              />

              <div className="grid grid-cols-4 gap-2 bento-subtle p-2.5 text-center tabular-nums">
                <div>
                  <div className="text-[10px] text-[var(--ink-muted)]">合理價</div>
                  <div className="text-xs font-bold text-[var(--ink-primary)]">
                    {formatPrice(val.stickerPrice, s.market)}
                  </div>
                  <div className="text-[10px] text-[var(--ink-muted)]">
                    {formatPct(val.pctToSticker * 100)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--ink-muted)]">7折 AI</div>
                  <div className="text-xs font-bold text-[var(--success)]">
                    {formatPrice(val.aiBuyPrice, s.market)}
                  </div>
                  <div className="text-[10px] text-[var(--ink-muted)]">
                    {formatPct(val.pctToAiBuy * 100)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--ink-muted)]">5折 MOS</div>
                  <div className="text-xs font-bold text-[var(--accent)]">
                    {formatPrice(val.mosPrice, s.market)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--ink-muted)]">EPS / CAGR / PE</div>
                  <div className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                    {val.epsUsed} / {(val.cagrUsed * 100).toFixed(0)}% / {val.fairPeUsed}x
                  </div>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[var(--ink-secondary)] line-clamp-2">
                {item.diagnosisNote}
              </p>

              <div className="flex items-center justify-between pt-1 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setEditingSymbol(isEditing ? null : s.symbol)}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {isEditing ? '收合單股參數沙盒' : '調整單股 EPS / CAGR / PE'}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectSymbol(s.symbol)}
                  className="text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  開啟戰術抽屜 →
                </button>
              </div>

              {isEditing && (
                <div className="grid grid-cols-3 gap-2 bento-subtle p-3">
                  <label className="text-[11px] text-[var(--ink-muted)] space-y-1">
                    <span>基準 EPS</span>
                    <input
                      type="number"
                      step="0.1"
                      value={ov.normalizedEps ?? item.normalizedEps}
                      onChange={(e) =>
                        onChangeStockOverride(s.symbol, {
                          normalizedEps: Number(e.target.value) || item.normalizedEps,
                        })
                      }
                      className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 text-xs font-semibold text-[var(--ink-primary)] tabular-nums"
                    />
                  </label>
                  <label className="text-[11px] text-[var(--ink-muted)] space-y-1">
                    <span>CAGR (%)</span>
                    <input
                      type="number"
                      step="1"
                      value={Math.round((ov.cagr5Y ?? item.cagr5Y) * 100)}
                      onChange={(e) =>
                        onChangeStockOverride(s.symbol, {
                          cagr5Y: (Number(e.target.value) || 0) / 100,
                        })
                      }
                      className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 text-xs font-semibold text-[var(--ink-primary)] tabular-nums"
                    />
                  </label>
                  <label className="text-[11px] text-[var(--ink-muted)] space-y-1">
                    <span>合理 PE</span>
                    <input
                      type="number"
                      step="1"
                      value={ov.fairPe ?? item.fairPe}
                      onChange={(e) =>
                        onChangeStockOverride(s.symbol, {
                          fairPe: Number(e.target.value) || item.fairPe,
                        })
                      }
                      className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 text-xs font-semibold text-[var(--ink-primary)] tabular-nums"
                    />
                  </label>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function SliderControl({
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="bento-subtle p-3 space-y-2 block">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[var(--ink-secondary)]">{label}</span>
        <span className="font-bold text-[var(--accent)] tabular-nums">{valueText}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--accent)] cursor-pointer"
      />
    </label>
  );
}
