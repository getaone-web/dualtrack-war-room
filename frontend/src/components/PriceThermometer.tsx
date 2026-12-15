import type { MarketType } from '../types/warRoom';
import { formatPrice } from '../utils/formatters';

interface RightThermometerProps {
  mode: 'right';
  market: MarketType;
  livePrice: number;
  stopLoss: number;
  ema20: number;
  pivot: number;
  maxChase: number;
}

interface LeftThermometerProps {
  mode: 'left';
  market: MarketType;
  livePrice: number;
  mosPrice: number;
  aiBuyPrice: number;
  stickerPrice: number;
  isRedFlag?: boolean;
}

type PriceThermometerProps = RightThermometerProps | LeftThermometerProps;

function clampPct(val: number): number {
  return Math.max(2, Math.min(98, val));
}

export function PriceThermometer(props: PriceThermometerProps) {
  if (props.mode === 'right') {
    const min = props.stopLoss * 0.96;
    const max = props.maxChase * 1.03;
    const span = max - min || 1;
    const pos = (v: number) => clampPct(((v - min) / span) * 100);

    const stopPos = pos(props.stopLoss);
    const pivotPos = pos(props.pivot);
    const chasePos = pos(props.maxChase);
    const pricePos = pos(props.livePrice);

    return (
      <div className="space-y-1.5">
        <div className="relative h-2.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden border border-[var(--border)]">
          {/* Safe hold zone: stop -> pivot */}
          <div
            className="absolute top-0 bottom-0 bg-[var(--success)]/25"
            style={{ left: `${stopPos}%`, width: `${Math.max(0, pivotPos - stopPos)}%` }}
          />
          {/* Breakout buy zone: pivot -> +5% */}
          <div
            className="absolute top-0 bottom-0 bg-[var(--breakout)]/35"
            style={{ left: `${pivotPos}%`, width: `${Math.max(0, chasePos - pivotPos)}%` }}
          />
          {/* Overextended chase zone */}
          <div
            className="absolute top-0 bottom-0 right-0 bg-[var(--danger)]/25"
            style={{ left: `${chasePos}%` }}
          />
          {/* Pivot & Stop markers */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-[var(--danger)]"
            style={{ left: `${stopPos}%` }}
            title={`停損 ${formatPrice(props.stopLoss, props.market)}`}
          />
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-[var(--breakout)]"
            style={{ left: `${pivotPos}%` }}
            title={`Pivot ${formatPrice(props.pivot, props.market)}`}
          />
          {/* Live price pin */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full border-2 border-white bg-[var(--ink-primary)] shadow-sm"
            style={{ left: `${pricePos}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
          <span>停損 {formatPrice(props.stopLoss, props.market)}</span>
          <span>Pivot {formatPrice(props.pivot, props.market)}</span>
          <span>+5% {formatPrice(props.maxChase, props.market)}</span>
        </div>
      </div>
    );
  }

  // Left-side valuation thermometer
  const min = Math.min(props.mosPrice * 0.85, props.livePrice * 0.92);
  const max = Math.max(props.stickerPrice * 1.25, props.livePrice * 1.05);
  const span = max - min || 1;
  const pos = (v: number) => clampPct(((v - min) / span) * 100);

  const mosPos = pos(props.mosPrice);
  const aiPos = pos(props.aiBuyPrice);
  const stickerPos = pos(props.stickerPrice);
  const pricePos = pos(props.livePrice);

  return (
    <div className="space-y-1.5">
      <div className="relative h-2.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden border border-[var(--border)]">
        {/* 50% MOS deep value */}
        <div
          className={`absolute top-0 bottom-0 left-0 ${
            props.isRedFlag ? 'bg-[var(--warn)]/30' : 'bg-[var(--success)]/35'
          }`}
          style={{ width: `${mosPos}%` }}
        />
        {/* 70% AI sweet zone */}
        <div
          className={`absolute top-0 bottom-0 ${
            props.isRedFlag ? 'bg-[var(--warn)]/20' : 'bg-[var(--success)]/20'
          }`}
          style={{ left: `${mosPos}%`, width: `${Math.max(0, aiPos - mosPos)}%` }}
        />
        {/* Below Sticker */}
        <div
          className="absolute top-0 bottom-0 bg-[var(--accent)]/15"
          style={{ left: `${aiPos}%`, width: `${Math.max(0, stickerPos - aiPos)}%` }}
        />
        {/* Ticks */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-[var(--success)]"
          style={{ left: `${aiPos}%` }}
        />
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-[var(--ink-muted)]"
          style={{ left: `${stickerPos}%` }}
        />
        {/* Live price pin */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full border-2 border-white shadow-sm ${
            props.isRedFlag ? 'bg-[var(--danger)]' : 'bg-[var(--ink-primary)]'
          }`}
          style={{ left: `${pricePos}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
        <span>5折 {formatPrice(props.mosPrice, props.market)}</span>
        <span>7折 {formatPrice(props.aiBuyPrice, props.market)}</span>
        <span>合理 {formatPrice(props.stickerPrice, props.market)}</span>
      </div>
    </div>
  );
}
