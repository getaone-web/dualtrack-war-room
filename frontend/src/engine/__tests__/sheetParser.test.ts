import { describe, expect, it } from 'vitest';
import {
  detectEarningsAndWarning,
  detectRedFlag,
  excelSerialToIsoDate,
  normalizeSymbol,
  parseDualPricePair,
  parseExposureCapRange,
  parseNumberFromText,
} from '../sheetParser';

describe('sheetParser', () => {
  it('normalizes US and TW symbols across sheets', () => {
    expect(normalizeSymbol('LLY (Eli Lilly And Co)')).toBe('LLY');
    expect(normalizeSymbol('3045.TW (台灣大)')).toBe('3045.TW');
    expect(normalizeSymbol('2330')).toBe('2330.TW');
    expect(normalizeSymbol('2330.0')).toBe('2330.TW');
    expect(normalizeSymbol(3017)).toBe('3017.TW');
  });

  it('parses numbers and dual pivot pairs from formatted cells', () => {
    expect(parseNumberFromText('NT$121.50 (-5.1% / 20EMA)')).toBe(121.5);
    expect(parseNumberFromText('$1,374.86')).toBe(1374.86);
    const pair = parseDualPricePair('$1,440.00 (短期頸線樞紐) / $1,475.25 (52W 高點)');
    expect(pair.primary).toBe(1440);
    expect(pair.secondary).toBe(1475.25);
  });

  it('parses exposure cap range and red flags', () => {
    expect(parseExposureCapRange('10% - 20% (防禦控倉期，總持倉嚴格限制)')).toEqual({
      min: 10,
      max: 20,
    });
    expect(detectRedFlag('🚨 達5折MOS｜管理層/內控紅燈觀望', '').isRedFlag).toBe(true);
    expect(detectRedFlag('🎯 達7折AI甜蜜買點', '正常追蹤').isRedFlag).toBe(false);
  });

  it('detects earnings clearance and volume surge warnings', () => {
    const ok = detectEarningsAndWarning('【✅ 財報已拆雷：未來 14 天無財報風險】');
    expect(ok.earningsCleared).toBe(true);
    expect(ok.hasWarning).toBe(false);

    const warn = detectEarningsAndWarning('【⚠️ 爆量震盪警示：嚴禁追高】');
    expect(warn.hasWarning).toBe(true);
  });

  it('converts Excel serial dates to ISO YYYY-MM-DD', () => {
    expect(excelSerialToIsoDate(46368)).toBe('2026-12-12');
    expect(excelSerialToIsoDate(46369)).toBe('2026-12-13');
  });
});
