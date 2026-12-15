import type { ColorConvention, MarketType } from '../types/warRoom';

export function formatPrice(price: number | null | undefined, market: MarketType): string {
  if (price === null || price === undefined || !Number.isFinite(price)) return '-';
  const prefix = market === 'TW' ? 'NT$' : '$';
  const decimals = market === 'TW' && price >= 100 ? 1 : 2;
  return `${prefix}${price.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatPct(val: number | null | undefined, showPlus = true): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '-';
  const sign = showPlus && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}%`;
}

export function formatTwd(val: number): string {
  if (!Number.isFinite(val)) return '-';
  return `NT$${Math.round(val).toLocaleString('en-US')}`;
}

/**
 * Market-aware up/down color tokens (compatible with my-stock-terminal conventions)
 */
export function getDeltaColorClass(
  delta: number | null | undefined,
  market: MarketType,
  convention: ColorConvention
): string {
  if (delta === null || delta === undefined || delta === 0 || !Number.isFinite(delta)) {
    return 'text-[var(--ink-muted)]';
  }
  const isPositive = delta > 0;
  const redIsUp =
    convention === 'tw' ? true : convention === 'us' ? false : market === 'TW';

  if (redIsUp) {
    return isPositive ? 'text-[var(--danger)]' : 'text-[var(--success)]';
  }
  return isPositive ? 'text-[var(--success)]' : 'text-[var(--danger)]';
}

export function getMyStockTerminalUrl(symbol: string): string {
  return `https://getaone-web.github.io/my-stock-terminal/?symbol=${encodeURIComponent(symbol)}`;
}
