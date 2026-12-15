import type { MarketLight, MarketType, PoolStatusCategory } from '../types/warRoom';

/**
 * Normalize stock ticker across all 3 Google Sheets:
 * - "LLY (Eli Lilly And Co)" -> "LLY"
 * - "3045.TW (台灣大)" -> "3045.TW"
 * - "2330" or "2330.0" -> "2330.TW"
 */
export function normalizeSymbol(raw: string | number, marketHint?: MarketType | string): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';

  // Extract token before space or '('
  const token = str.split(/[\s(（]/)[0].trim().toUpperCase();
  if (!token) return '';

  // Handle Excel numeric formatting like "2330.0"
  const numericOnly = token.replace(/\.0+$/, '');
  if (/^\d{4,6}$/.test(numericOnly)) {
    return `${numericOnly}.TW`;
  }

  if (token.endsWith('.TW') || token.endsWith('.TWO')) {
    return token;
  }

  if (marketHint && String(marketHint).includes('台') && /^\d{4,6}[A-Z]?$/.test(numericOnly)) {
    return `${numericOnly}.TW`;
  }

  return token;
}

/**
 * Extract the first valid number from messy financial cell strings:
 * - "$1,440.00 (短期頸線樞紐) / $1,475.25" -> 1440
 * - "NT$121.50 (-5.1% / ...)" -> 121.5
 */
export function parseNumberFromText(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;

  const cleaned = String(raw)
    .replace(/NT\$/gi, '')
    .replace(/\$/g, '')
    .replace(/,/g, '')
    .trim();

  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const val = Number(match[0]);
  return Number.isFinite(val) ? val : null;
}

/**
 * Parse strings like "$1,440.00 (短期頸線樞紐) / $1,475.25 (52W 高點)"
 */
export function parseDualPricePair(raw: string): {
  primary: number | null;
  secondary: number | null;
} {
  const parts = String(raw ?? '').split('/');
  const primary = parseNumberFromText(parts[0]);
  const secondary = parts.length > 1 ? parseNumberFromText(parts[1]) : null;
  return { primary, secondary };
}

/**
 * Parse "10% - 20% (防禦控倉期...)" -> { min: 10, max: 20 }
 */
export function parseExposureCapRange(raw: string): { min: number; max: number } {
  const matches = [...String(raw ?? '').matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
  if (matches.length >= 2) {
    return { min: matches[0], max: matches[1] };
  }
  if (matches.length === 1) {
    return { min: 0, max: matches[0] };
  }
  return { min: 10, max: 20 };
}

/**
 * Detect 4M Management/Internal-Control Red Flags
 */
export function detectRedFlag(
  statusText: string,
  noteText: string
): { isRedFlag: boolean; reason?: string } {
  const combined = `${statusText} ${noteText}`;
  const redPattern = /🚨|管理層.*紅燈|內控.*缺失|紅燈觀望|重大缺失|合規明朗/;
  if (redPattern.test(combined)) {
    return {
      isRedFlag: true,
      reason: '觸發 4M 管理層／內控紅旗（依紀律強制觀望，禁止買進）',
    };
  }
  return { isRedFlag: false };
}

/**
 * Detect 14-day earnings clearance & chase/volume warnings
 */
export function detectEarningsAndWarning(noteText: string): {
  earningsCleared: boolean;
  hasWarning: boolean;
  warningReason?: string;
} {
  const text = String(noteText ?? '');
  const hasClearedCue =
    /✅.*拆雷|無近\s*14\s*日財報|未來\s*14\s*天無.*風險|已公布財報.*無跳空/.test(text);
  const hasWarningCue = /⚠️|爆量震盪警示|爆量上影線|嚴禁追高|財報避雷/.test(text);

  let warningReason: string | undefined;
  if (/爆量震盪警示|爆量/.test(text)) {
    warningReason = '爆量震盪警示，待量縮沉澱，嚴禁追高';
  } else if (/⚠️/.test(text)) {
    warningReason = '存在風險警示，須嚴守紀律觀察';
  }

  return {
    earningsCleared: hasClearedCue || !/財報風險|財報避雷/.test(text),
    hasWarning: hasWarningCue,
    warningReason,
  };
}

/**
 * Convert Excel serial date (e.g., 46368) to ISO YYYY-MM-DD
 */
export function excelSerialToIsoDate(val: number | string): string {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) {
    return val.trim().slice(0, 10);
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < 20000) return String(val ?? '');
  // Excel epoch: 1899-12-30 UTC
  const utcMs = Math.round((num - 25569) * 86400 * 1000);
  return new Date(utcMs).toISOString().slice(0, 10);
}

export function inferMarketLight(text: string): MarketLight {
  if (/🔴|紅燈/.test(text)) return 'RED';
  if (/🟡|黃燈/.test(text)) return 'YELLOW';
  return 'GREEN';
}

export function inferPoolStatusCategory(text: string): {
  category: PoolStatusCategory;
  label: string;
} {
  if (text.startsWith('合格入選')) return { category: 'qualified', label: '合格入選' };
  if (text.startsWith('強勢候補')) return { category: 'strong_candidate', label: '強勢候補' };
  if (text.startsWith('轉觀察候補')) return { category: 'watch_candidate', label: '轉觀察候補' };
  if (text.startsWith('觀察候補') || text.startsWith('觀察中')) {
    return { category: 'watching', label: text.startsWith('觀察候補') ? '觀察候補' : '觀察中' };
  }
  return { category: 'failed', label: '未通過' };
}
