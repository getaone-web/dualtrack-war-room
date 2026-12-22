import {
  ArrowsClockwise,
  Broadcast,
  ChartLineUp,
  Compass,
  Crosshair,
  Moon,
  SlidersHorizontal,
  Sun,
  Wallet,
} from '@phosphor-icons/react';
import type { ColorConvention, TabKey, ThemeMode } from '../types/warRoom';

interface TopNavProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  colorConvention: ColorConvention;
  onChangeColorConvention: (conv: ColorConvention) => void;
  isFetchingQuotes: boolean;
  quotesUpdatedAt: string | null;
  onRefreshQuotes: () => void;
}

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Compass }> = [
  { key: 'mission', label: '作戰總覽', icon: Compass },
  { key: 'right', label: '右側 VCP', icon: ChartLineUp },
  { key: 'left', label: '左側 4M 估值', icon: Crosshair },
  { key: 'bottleneck', label: '新興瓶頸', icon: Broadcast },
  { key: 'portfolio', label: '持倉與控倉', icon: Wallet },
  { key: 'settings', label: '同步與協作', icon: SlidersHorizontal },
];

export function TopNav({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  colorConvention,
  onChangeColorConvention,
  isFetchingQuotes,
  quotesUpdatedAt,
  onRefreshQuotes,
}: TopNavProps) {
  const timeLabel = quotesUpdatedAt
    ? new Date(quotesUpdatedAt).toLocaleTimeString('zh-TW', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '內建快照';

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg-card)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white">
            <Compass size={20} weight="bold" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-[var(--ink-primary)] truncate">
              雙軌投資戰情室
            </div>
            <div className="hidden text-xs text-[var(--ink-muted)] sm:block">
              DualTrack Desk · VCP × Rule #1 &amp; 4M
            </div>
          </div>
        </div>

        <nav
          aria-label="主導覽列"
          className="hidden lg:flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] p-1 border border-[var(--border)]"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectTab(item.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon size={16} weight={isActive ? 'bold' : 'regular'} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefreshQuotes}
            disabled={isFetchingQuotes}
            title="刷新台美股即時報價"
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer disabled:opacity-60"
          >
            <ArrowsClockwise
              size={15}
              className={isFetchingQuotes ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            <span className="hidden sm:inline tabular-nums">{timeLabel}</span>
          </button>

          <select
            aria-label="漲跌顏色習慣"
            value={colorConvention}
            onChange={(e) => onChangeColorConvention(e.target.value as ColorConvention)}
            className="hidden sm:block rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-secondary)] cursor-pointer"
          >
            <option value="market">依市場習慣</option>
            <option value="tw">統一紅漲綠跌</option>
            <option value="us">統一綠漲紅跌</option>
          </select>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? '切換為深色模式' : '切換為淺色模式'}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            {theme === 'light' ? (
              <Moon size={16} aria-hidden="true" />
            ) : (
              <Sun size={16} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
