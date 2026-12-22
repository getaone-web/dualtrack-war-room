import type { HoldingRecord, IndustryEtfRadarItem, WarRoomSnapshot } from '../types/warRoom';

export async function fetchGasSnapshot(
  gasUrl: string,
  token: string
): Promise<WarRoomSnapshot> {
  const cleanUrl = gasUrl.trim();
  const url = `${cleanUrl}?action=snapshot&token=${encodeURIComponent(token.trim())}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Apps Script HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as {
    ok: boolean;
    error?: string;
    snapshot?: WarRoomSnapshot;
  };
  if (!json.ok || !json.snapshot) {
    throw new Error(json.error ?? '無法解析試算表快照');
  }
  return {
    ...json.snapshot,
    source: 'gas',
    syncedAt: json.snapshot.syncedAt || new Date().toISOString(),
  };
}

export async function syncHoldingsToGas(
  gasUrl: string,
  token: string,
  payload: {
    totalCapitalTwd: number;
    usdTwdRate: number;
    holdings: HoldingRecord[];
  }
): Promise<{ ok: boolean; savedAt: string }> {
  // Use text/plain to avoid CORS preflight on Google Apps Script Web Apps
  const resp = await fetch(gasUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'save_holdings',
      token: token.trim(),
      payload,
    }),
  });
  if (!resp.ok) {
    throw new Error(`Apps Script POST HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as { ok: boolean; error?: string; savedAt?: string };
  if (!json.ok) {
    throw new Error(json.error ?? '持倉同步失敗');
  }
  return { ok: true, savedAt: json.savedAt ?? new Date().toISOString() };
}

export async function fetchHoldingsFromGas(
  gasUrl: string,
  token: string
): Promise<{
  totalCapitalTwd?: number;
  usdTwdRate?: number;
  holdings?: HoldingRecord[];
} | null> {
  const url = `${gasUrl.trim()}?action=holdings&token=${encodeURIComponent(token.trim())}`;
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const json = (await resp.json()) as {
    ok: boolean;
    data?: {
      totalCapitalTwd?: number;
      usdTwdRate?: number;
      holdings?: HoldingRecord[];
    };
  };
  return json.ok ? json.data ?? null : null;
}

export async function triggerTestAlert(
  gasUrl: string,
  token: string
): Promise<{ ok: boolean; message: string }> {
  const url = `${gasUrl.trim()}?action=test_email&token=${encodeURIComponent(token.trim())}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as { ok: boolean; error?: string; message?: string };
  if (!json.ok) {
    throw new Error(json.error ?? '測試戰報信發送失敗');
  }
  return { ok: true, message: json.message ?? '已發送測試戰報信至您的 Gmail' };
}

export const triggerTestTelegram = triggerTestAlert;

export async function fetchGasIndustryRadar(
  gasUrl: string,
  token: string,
  force = false
): Promise<{ updatedAt: string; etfs: IndustryEtfRadarItem[] }> {
  const cleanUrl = gasUrl.trim();
  const url = `${cleanUrl}?action=industry_radar${force ? '&force=1' : ''}&token=${encodeURIComponent(
    token.trim()
  )}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Apps Script HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as {
    ok: boolean;
    error?: string;
    updatedAt?: string;
    etfs?: IndustryEtfRadarItem[];
  };
  if (!json.ok || !json.etfs) {
    throw new Error(json.error ?? '無法取得產業 ETF 雷達');
  }
  return {
    updatedAt: json.updatedAt || new Date().toISOString(),
    etfs: json.etfs,
  };
}

export async function triggerBottleneckTechSync(
  gasUrl: string,
  token: string
): Promise<{ ok: boolean; updatedCount: number; updatedAt: string; message: string }> {
  const cleanUrl = gasUrl.trim();
  const url = `${cleanUrl}?action=sync_bottleneck_tech&token=${encodeURIComponent(token.trim())}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Apps Script HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as {
    ok: boolean;
    error?: string;
    updatedCount?: number;
    updatedAt?: string;
    message?: string;
  };
  if (!json.ok) {
    throw new Error(json.error ?? '試算表技術欄位回填失敗');
  }
  return {
    ok: true,
    updatedCount: json.updatedCount ?? 0,
    updatedAt: json.updatedAt ?? new Date().toISOString(),
    message: json.message ?? `已回填 ${json.updatedCount ?? 0} 檔技術面欄位`,
  };
}
