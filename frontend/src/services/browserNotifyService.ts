import type { UnifiedStockSignal } from '../types/warRoom';

const NOTIFY_DEDUP_KEY = 'dualtrack_browser_notify_sent_v1';

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission> {
  if (!isBrowserNotificationSupported()) return 'denied';
  return await Notification.requestPermission();
}

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function readSentSet(): Set<string> {
  try {
    const raw = localStorage.getItem(NOTIFY_DEDUP_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { date: string; keys: string[] };
    if (parsed.date !== getTodayKey()) return new Set();
    return new Set(parsed.keys);
  } catch {
    return new Set();
  }
}

function writeSentSet(set: Set<string>): void {
  try {
    localStorage.setItem(
      NOTIFY_DEDUP_KEY,
      JSON.stringify({ date: getTodayKey(), keys: [...set] })
    );
  } catch {
    // ignore
  }
}

export function notifyActionableSignals(signals: UnifiedStockSignal[]): void {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') return;

  const sent = readSentSet();
  const urgentOrBuy = signals.filter(
    (s) => s.bucket === 'P0_URGENT' || s.bucket === 'P1_LEFT_BUY' || s.bucket === 'P2_RIGHT_BREAKOUT'
  );

  for (const s of urgentOrBuy.slice(0, 5)) {
    const dedupId = `${s.symbol}:${s.bucket}`;
    if (sent.has(dedupId)) continue;

    const n = new Notification(`雙軌戰情室｜${s.symbol} ${s.name}`, {
      body: `${s.headlineAction}\n現價：${s.livePrice.toFixed(2)}`,
      tag: dedupId,
    });
    n.onclick = () => {
      window.focus();
    };
    sent.add(dedupId);
  }

  writeSentSet(sent);
}

export function sendTestBrowserNotification(): void {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') return;
  new Notification('雙軌戰情室｜瀏覽器通知測試', {
    body: '通知權限已啟用！當開著戰情室分頁時，將自動提醒 P0 停損與 P1/P2 買點。',
  });
}
