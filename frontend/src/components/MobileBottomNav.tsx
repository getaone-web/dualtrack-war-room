import {
  Broadcast,
  ChartLineUp,
  Compass,
  Crosshair,
  SlidersHorizontal,
  Wallet,
} from '@phosphor-icons/react';
import type { TabKey } from '../types/warRoom';

interface MobileBottomNavProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
}

const ITEMS: Array<{ key: TabKey; label: string; icon: typeof Compass }> = [
  { key: 'mission', label: '總覽', icon: Compass },
  { key: 'right', label: '右側', icon: ChartLineUp },
  { key: 'left', label: '左側', icon: Crosshair },
  { key: 'bottleneck', label: '瓶頸', icon: Broadcast },
  { key: 'portfolio', label: '持倉', icon: Wallet },
  { key: 'settings', label: '設定', icon: SlidersHorizontal },
];

export function MobileBottomNav({ activeTab, onSelectTab }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="行動版底部導覽"
      className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-[var(--border)] bg-[var(--bg-card)]/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelectTab(item.key)}
            aria-current={isActive ? 'page' : undefined}
            className={`flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-semibold transition-colors cursor-pointer ${
              isActive ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            <Icon size={20} weight={isActive ? 'bold' : 'regular'} aria-hidden="true" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
