import { CloudArrowUp, Plus, Trash, UploadSimple, Warning } from '@phosphor-icons/react';
import { useState } from 'react';
import { getHoldingStats } from '../engine/signalEngine';
import { syncHoldingsToGas } from '../services/gasSyncService';
import type {
  ColorConvention,
  HoldingRecord,
  MarketType,
  PortfolioExposureSummary,
  TrancheEntry,
  UnifiedStockSignal,
} from '../types/warRoom';
import { formatPct, formatPrice, formatTwd, getDeltaColorClass } from '../utils/formatters';

interface PortfolioTrancheViewProps {
  holdings: HoldingRecord[];
  signals: UnifiedStockSignal[];
  exposure: PortfolioExposureSummary;
  totalCapitalTwd: number;
  usdTwdRate: number;
  colorConvention: ColorConvention;
  gasUrl: string;
  gasToken: string;
  onChangeCapital: (capital: number, rate: number) => void;
  onUpsertHolding: (h: HoldingRecord) => void;
  onRemoveHolding: (symbol: string) => void;
  onSelectSymbol: (symbol: string) => void;
}

export function PortfolioTrancheView({
  holdings,
  signals,
  exposure,
  totalCapitalTwd,
  usdTwdRate,
  colorConvention,
  gasUrl,
  gasToken,
  onChangeCapital,
  onUpsertHolding,
  onRemoveHolding,
  onSelectSymbol,
}: PortfolioTrancheViewProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [symbolInput, setSymbolInput] = useState('SNDK');
  const [trackInput, setTrackInput] = useState<'left_334' | 'right_swing'>('left_334');
  const [budgetInput, setBudgetInput] = useState('10000');
  const [batchInput, setBatchInput] = useState<1 | 2 | 3>(1);
  const [sharesInput, setSharesInput] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const signalMap = new Map(signals.map((s) => [s.symbol, s]));

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = symbolInput.trim().toUpperCase();
    const shares = Number(sharesInput);
    const price = Number(priceInput);
    if (!sym || !Number.isFinite(shares) || shares <= 0 || !Number.isFinite(price) || price <= 0) {
      return;
    }

    const matched = signalMap.get(sym);
    const market: MarketType =
      matched?.market ?? (sym.endsWith('.TW') || sym.endsWith('.TWO') ? 'TW' : 'US');
    const name = matched?.name ?? sym;
    const existing = holdings.find((h) => h.symbol === sym);

    if (trackInput === 'right_swing') {
      onUpsertHolding({
        symbol: sym,
        market,
        name,
        track: 'right_swing',
        targetBudgetCurrency: market === 'TW' ? 'TWD' : 'USD',
        targetBudgetAmount: Number(budgetInput) || shares * price,
        tranches: [],
        rightShares: shares,
        rightAvgCost: price,
        updatedAt: new Date().toISOString(),
      });
    } else {
      const weight: 30 | 30 | 40 = batchInput === 3 ? 40 : 30;
      const newTranche: TrancheEntry = {
        id: `${sym}-b${batchInput}-${Date.now()}`,
        batch: batchInput,
        targetWeightPct: weight,
        shares,
        price,
        date: new Date().toISOString().slice(0, 10),
      };
      const prevTranches = existing?.track === 'left_334' ? existing.tranches : [];
      onUpsertHolding({
        symbol: sym,
        market,
        name,
        track: 'left_334',
        targetBudgetCurrency: market === 'TW' ? 'TWD' : 'USD',
        targetBudgetAmount: Number(budgetInput) || 10000,
        tranches: [...prevTranches, newTranche],
        updatedAt: new Date().toISOString(),
      });
    }

    setSharesInput('');
    setPriceInput('');
    setShowAddForm(false);
  };

  const handleCloudSync = async () => {
    if (!gasUrl || !gasToken) {
      setSyncMessage('請先至「同步與協作」設定 Google Apps Script URL 與 Token。');
      return;
    }
    try {
      setSyncMessage('同步持倉至私人 Apps Script 中...');
      const res = await syncHoldingsToGas(gasUrl, gasToken, {
        totalCapitalTwd,
        usdTwdRate,
        holdings,
      });
      setSyncMessage(`已安全備份至私人雲端 (${new Date(res.savedAt).toLocaleTimeString('zh-TW')})`);
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : '同步失敗');
    }
  };

  return (
    <div className="space-y-5">
      {/* Capital & Exposure Header */}
      <section className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-[var(--ink-primary)]">
              個人持倉與 3-3-4 分批控倉儀表板
            </h1>
            <p className="text-xs text-[var(--ink-muted)]">
              所有真實股數與金額僅存於您的瀏覽器本機（及個人私人 Apps Script），絕不公開於網站原始碼。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCloudSync}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] cursor-pointer"
            >
              <CloudArrowUp size={15} aria-hidden="true" />
              <span>備份至私人 GAS</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
            >
              <Plus size={15} weight="bold" aria-hidden="true" />
              <span>新增 / 紀錄分批</span>
            </button>
          </div>
        </div>

        {syncMessage && (
          <div className="bento-subtle px-3 py-2 text-xs text-[var(--accent)] font-semibold">
            {syncMessage}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="bento-subtle p-3 space-y-1 block">
            <span className="text-[11px] text-[var(--ink-muted)]">總投資資金 (TWD)</span>
            <input
              type="number"
              step="50000"
              value={totalCapitalTwd}
              onChange={(e) => onChangeCapital(Number(e.target.value) || 0, usdTwdRate)}
              className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1 text-sm font-bold text-[var(--ink-primary)] tabular-nums"
            />
          </label>
          <label className="bento-subtle p-3 space-y-1 block">
            <span className="text-[11px] text-[var(--ink-muted)]">USD / TWD 匯率</span>
            <input
              type="number"
              step="0.1"
              value={usdTwdRate}
              onChange={(e) => onChangeCapital(totalCapitalTwd, Number(e.target.value) || 32.5)}
              className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1 text-sm font-bold text-[var(--ink-primary)] tabular-nums"
            />
          </label>
          <div className="bento-subtle p-3">
            <div className="text-[11px] text-[var(--ink-muted)]">目前總持倉市值</div>
            <div className="mt-1 text-sm font-bold text-[var(--ink-primary)] tabular-nums">
              {formatTwd(exposure.totalMarketValueTwd)}
            </div>
          </div>
          <div className="bento-subtle p-3">
            <div className="text-[11px] text-[var(--ink-muted)]">總曝險 vs 大盤上限</div>
            <div
              className={`mt-1 text-sm font-bold tabular-nums ${
                exposure.isOverExposed ? 'text-[var(--danger)]' : 'text-[var(--success)]'
              }`}
            >
              {exposure.totalExposurePct.toFixed(1)}% / {exposure.regimeCapMax}%
            </div>
          </div>
        </div>

        {exposure.isOverExposed && (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs font-semibold text-[var(--danger)]">
            <Warning size={16} weight="bold" aria-hidden="true" />
            <span>
              總持倉曝險已超過目前市場燈號建議上限（{exposure.regimeCapMax}%），請暫緩新開右側倉位並檢查停損紀律。
            </span>
          </div>
        )}
      </section>

      {/* Add / Update Holding Form */}
      {showAddForm && (
        <form onSubmit={handleAddSubmit} className="bento-card p-5 space-y-4">
          <h2 className="text-base font-bold text-[var(--ink-primary)]">
            新增部位或紀錄 3-3-4 成交批次
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="space-y-1 text-xs">
              <span className="text-[var(--ink-muted)]">股票代號（如 SNDK / 2330.TW）</span>
              <input
                list="warroom-symbols"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value)}
                required
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)]"
              />
              <datalist id="warroom-symbols">
                {signals.map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.name}
                  </option>
                ))}
              </datalist>
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-[var(--ink-muted)]">策略軌道</span>
              <select
                value={trackInput}
                onChange={(e) => setTrackInput(e.target.value as 'left_334' | 'right_swing')}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)]"
              >
                <option value="left_334">左側 3-3-4 分批建倉</option>
                <option value="right_swing">右側 VCP 波段</option>
              </select>
            </label>

            {trackInput === 'left_334' ? (
              <label className="space-y-1 text-xs">
                <span className="text-[var(--ink-muted)]">成交批次</span>
                <select
                  value={batchInput}
                  onChange={(e) => setBatchInput(Number(e.target.value) as 1 | 2 | 3)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)]"
                >
                  <option value={1}>第 1 批試倉 (30%)</option>
                  <option value={2}>第 2 批恐慌加碼 (30%)</option>
                  <option value={3}>第 3 批站穩確認 (40%)</option>
                </select>
              </label>
            ) : (
              <label className="space-y-1 text-xs">
                <span className="text-[var(--ink-muted)]">目標預算（選填）</span>
                <input
                  type="number"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)] tabular-nums"
                />
              </label>
            )}

            <label className="space-y-1 text-xs">
              <span className="text-[var(--ink-muted)]">成交股數</span>
              <input
                type="number"
                step="any"
                required
                placeholder="例如 80 或 1000"
                value={sharesInput}
                onChange={(e) => setSharesInput(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)] tabular-nums"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-[var(--ink-muted)]">成交均價</span>
              <input
                type="number"
                step="any"
                required
                placeholder="例如 110.75"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)] tabular-nums"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              儲存紀錄
            </button>
          </div>
        </form>
      )}

      {/* Holdings List */}
      {holdings.length === 0 ? (
        <div className="bento-card p-8 text-center space-y-2">
          <UploadSimple size={28} className="mx-auto text-[var(--ink-muted)]" aria-hidden="true" />
          <div className="text-sm font-bold text-[var(--ink-primary)]">尚未登錄任何個人持倉</div>
          <p className="text-xs text-[var(--ink-muted)] max-w-md mx-auto">
            點擊右上角「新增 / 紀錄分批」登錄左側 3-3-4 試倉或右側波段部位，系統將自動升級您的停損警戒與加碼通知。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {holdings.map((h) => {
            const sig = signalMap.get(h.symbol);
            const stats = getHoldingStats(h);
            const livePrice = sig?.livePrice ?? stats.avgCost ?? 0;
            const pnlPct =
              stats.avgCost && stats.avgCost > 0
                ? ((livePrice - stats.avgCost) / stats.avgCost) * 100
                : null;

            return (
              <article key={h.symbol} className="bento-card p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectSymbol(h.symbol)}
                    className="text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-[var(--ink-primary)]">
                        {h.symbol}
                      </span>
                      <span className="text-sm text-[var(--ink-secondary)]">{h.name}</span>
                      <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                        {h.track === 'left_334' ? '左側 3-3-4' : '右側波段'}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveHolding(h.symbol)}
                    aria-label={`刪除 ${h.symbol} 持倉`}
                    className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash size={16} aria-hidden="true" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 bento-subtle p-3 text-center tabular-nums">
                  <div>
                    <div className="text-[11px] text-[var(--ink-muted)]">總股數 / 均價</div>
                    <div className="text-xs font-bold text-[var(--ink-primary)]">
                      {stats.shares.toLocaleString()} @ {formatPrice(stats.avgCost, h.market)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--ink-muted)]">現價</div>
                    <div className="text-xs font-bold text-[var(--ink-primary)]">
                      {formatPrice(livePrice, h.market)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--ink-muted)]">未實現損益</div>
                    <div
                      className={`text-xs font-bold ${getDeltaColorClass(
                        pnlPct,
                        h.market,
                        colorConvention
                      )}`}
                    >
                      {formatPct(pnlPct)}
                    </div>
                  </div>
                </div>

                {h.track === 'left_334' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--ink-muted)]">3-3-4 分批建倉進度</span>
                      <span className="font-bold text-[var(--ink-primary)] tabular-nums">
                        {stats.completedPct}% 完成
                      </span>
                    </div>
                    <div className="grid grid-cols-10 gap-1 h-2">
                      <div
                        className={`col-span-3 rounded-l-full ${
                          h.tranches.some((t) => t.batch === 1)
                            ? 'bg-[var(--success)]'
                            : 'bg-[var(--bg-subtle)] border border-[var(--border)]'
                        }`}
                        title="第 1 批 (30%)"
                      />
                      <div
                        className={`col-span-3 ${
                          h.tranches.some((t) => t.batch === 2)
                            ? 'bg-[var(--success)]'
                            : 'bg-[var(--bg-subtle)] border border-[var(--border)]'
                        }`}
                        title="第 2 批 (30%)"
                      />
                      <div
                        className={`col-span-4 rounded-r-full ${
                          h.tranches.some((t) => t.batch === 3)
                            ? 'bg-[var(--success)]'
                            : 'bg-[var(--bg-subtle)] border border-[var(--border)]'
                        }`}
                        title="第 3 批 (40%)"
                      />
                    </div>
                  </div>
                )}

                {sig && (
                  <div className="text-xs font-semibold text-[var(--accent)]">
                    戰情室判定：{sig.headlineAction}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
