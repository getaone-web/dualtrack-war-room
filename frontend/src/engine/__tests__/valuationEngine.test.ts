import { describe, expect, it } from 'vitest';
import { INITIAL_SNAPSHOT } from '../../data/initialSnapshot';
import { computeRule1Valuation } from '../valuationEngine';

describe('valuationEngine - Phil Town Rule #1', () => {
  const globals = INITIAL_SNAPSHOT.rule1Globals;

  it('matches NVDA sheet calculations and enforces RED_FLAG zone', () => {
    const nvda = INITIAL_SNAPSHOT.leftRule1.find((x) => x.symbol === 'NVDA')!;
    const res = computeRule1Valuation(nvda, nvda.snapshotPrice, globals);

    expect(res.futureEps).toBeCloseTo(23.31, 1);
    expect(res.futureTarget).toBeCloseTo(699.19, 1);
    expect(res.stickerPrice).toBeCloseTo(347.62, 1);
    expect(res.mosPrice).toBeCloseTo(173.81, 1);
    expect(res.aiBuyPrice).toBeCloseTo(243.34, 1);
    expect(res.zone).toBe('RED_FLAG');
  });

  it('matches 2330.TW sheet calculations and detects AI_70 zone', () => {
    const tsmc = INITIAL_SNAPSHOT.leftRule1.find((x) => x.symbol === '2330.TW')!;
    const res = computeRule1Valuation(tsmc, 2010, globals);

    expect(res.stickerPrice).toBeCloseTo(3129.95, 1);
    expect(res.mosPrice).toBeCloseTo(1564.98, 1);
    expect(res.aiBuyPrice).toBeCloseTo(2190.97, 1);
    expect(res.zone).toBe('AI_70');
  });

  it('matches AVGO and SNDK sheet calculations', () => {
    const avgo = INITIAL_SNAPSHOT.leftRule1.find((x) => x.symbol === 'AVGO')!;
    const avgoRes = computeRule1Valuation(avgo, 350.8, globals);
    expect(avgoRes.stickerPrice).toBeCloseTo(583.18, 1);
    expect(avgoRes.aiBuyPrice).toBeCloseTo(408.22, 1);
    expect(avgoRes.zone).toBe('AI_70');

    const sndk = INITIAL_SNAPSHOT.leftRule1.find((x) => x.symbol === 'SNDK')!;
    const sndkRes = computeRule1Valuation(sndk, 85.59, globals);
    expect(sndkRes.stickerPrice).toBeCloseTo(137.02, 1);
    expect(sndkRes.aiBuyPrice).toBeCloseTo(95.91, 1);
    expect(sndkRes.zone).toBe('AI_70');
  });

  it('recalculates sticker price dynamically when MARR slider changes', () => {
    const avgo = INITIAL_SNAPSHOT.leftRule1.find((x) => x.symbol === 'AVGO')!;
    const base = computeRule1Valuation(avgo, 350.8, globals);
    const lowerMarr = computeRule1Valuation(avgo, 350.8, { ...globals, marr: 0.12 });

    expect(lowerMarr.stickerPrice).toBeGreaterThan(base.stickerPrice);
  });
});
