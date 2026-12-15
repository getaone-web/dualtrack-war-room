import {
  Bell,
  Check,
  CloudArrowDown,
  Copy,
  PaperPlaneTilt,
  Sparkle,
} from '@phosphor-icons/react';
import { useState } from 'react';
import {
  isBrowserNotificationSupported,
  requestBrowserNotificationPermission,
  sendTestBrowserNotification,
} from '../services/browserNotifyService';
import { fetchGasSnapshot, triggerTestTelegram } from '../services/gasSyncService';
import { buildWeeklyGeminiPrompt, generateGeminiBriefing } from '../services/geminiService';
import type {
  MarketRegime,
  PortfolioExposureSummary,
  UnifiedStockSignal,
  WarRoomSnapshot,
} from '../types/warRoom';

interface SettingsSyncViewProps {
  gasUrl: string;
  gasToken: string;
  workerUrl: string;
  browserNotifyEnabled: boolean;
  geminiApiKey: string;
  geminiModel: string;
  snapshot: WarRoomSnapshot;
  regime: MarketRegime;
  signals: UnifiedStockSignal[];
  exposure: PortfolioExposureSummary;
  onUpdateConfig: (patch: {
    gasUrl?: string;
    gasToken?: string;
    workerUrl?: string;
    browserNotifyEnabled?: boolean;
    geminiApiKey?: string;
    geminiModel?: string;
  }) => void;
  onApplySnapshot: (s: WarRoomSnapshot) => void;
  onResetBuiltin: () => void;
}

export function SettingsSyncView({
  gasUrl,
  gasToken,
  workerUrl,
  browserNotifyEnabled,
  geminiApiKey,
  geminiModel,
  snapshot,
  regime,
  signals,
  exposure,
  onUpdateConfig,
  onApplySnapshot,
  onResetBuiltin,
}: SettingsSyncViewProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [aiBriefing, setAiBriefing] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const weeklyPrompt = buildWeeklyGeminiPrompt(regime, signals, exposure);

  const handleSyncGas = async () => {
    if (!gasUrl || !gasToken) {
      setStatusMsg('請先填入 Google Apps Script Web App URL 與 API Secret Token。');
      return;
    }
    try {
      setStatusMsg('正在從私人試算表同步最新資料...');
      const next = await fetchGasSnapshot(gasUrl, gasToken);
      onApplySnapshot(next);
      setStatusMsg(`同步成功！已更新三張試算表資料（${next.rightPool.length} 檔觀察池 / ${next.leftRule1.length} 檔左側）。`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '同步失敗');
    }
  };

  const handleTestTelegram = async () => {
    if (!gasUrl || !gasToken) {
      setStatusMsg('請先設定 GAS URL 與 Secret Token。');
      return;
    }
    try {
      setStatusMsg('發送 Telegram 測試推播中...');
      const res = await triggerTestTelegram(gasUrl, gasToken);
      setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Telegram 推播失敗');
    }
  };

  const handleToggleBrowserNotify = async () => {
    if (!isBrowserNotificationSupported()) {
      setStatusMsg('此瀏覽器不支援桌面通知 API。');
      return;
    }
    if (!browserNotifyEnabled) {
      const perm = await requestBrowserNotificationPermission();
      if (perm === 'granted') {
        onUpdateConfig({ browserNotifyEnabled: true });
        sendTestBrowserNotification();
        setStatusMsg('已啟用瀏覽器即時通知！');
      } else {
        setStatusMsg('瀏覽器通知權限遭拒絕，請於網址列左側重設權限。');
      }
    } else {
      onUpdateConfig({ browserNotifyEnabled: false });
      setStatusMsg('已關閉瀏覽器通知。');
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(weeklyPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleRunGemini = async () => {
    if (!geminiApiKey) {
      setStatusMsg('請先填入您的 Gemini API Key（僅存於本機瀏覽器）。');
      return;
    }
    try {
      setAiLoading(true);
      const text = await generateGeminiBriefing(
        geminiApiKey,
        geminiModel,
        regime,
        signals,
        exposure
      );
      setAiBriefing(text);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Gemini 簡評產生失敗');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {statusMsg && (
        <div className="bento-card border-[var(--accent)] px-4 py-3 text-xs font-semibold text-[var(--accent)]">
          {statusMsg}
        </div>
      )}

      {/* 1. Google Apps Script & Telegram */}
      <section className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-[var(--ink-primary)]">
              私人 Google Apps Script 同步與 Telegram 推播
            </h1>
            <p className="text-xs text-[var(--ink-muted)]">
              目前資料來源：{snapshot.source === 'gas' ? 'Google 試算表即時同步' : '內建 2026-12-13 快照'} ·
              完整部署教學請見專案內 <code>gas/SETUP_GUIDE.md</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onResetBuiltin}
            className="text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            重設為內建快照
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-[var(--ink-secondary)]">
              GAS Web App URL（部署後取得之 /exec 網址）
            </span>
            <input
              type="url"
              placeholder="https://script.google.com/macros/s/.../exec"
              value={gasUrl}
              onChange={(e) => onUpdateConfig({ gasUrl: e.target.value })}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-primary)]"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-[var(--ink-secondary)]">
              API Secret Token（與 Apps Script 屬性 API_SECRET 相同）
            </span>
            <input
              type="password"
              placeholder="輸入自訂密鑰"
              value={gasToken}
              onChange={(e) => onUpdateConfig({ gasToken: e.target.value })}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-primary)]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSyncGas}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <CloudArrowDown size={15} weight="bold" aria-hidden="true" />
            <span>立即同步三張試算表</span>
          </button>
          <button
            type="button"
            onClick={handleTestTelegram}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-bold text-[var(--ink-primary)] hover:border-[var(--border-strong)] cursor-pointer"
          >
            <PaperPlaneTilt size={15} weight="bold" aria-hidden="true" />
            <span>發送 Telegram 測試推播</span>
          </button>
          <button
            type="button"
            onClick={handleToggleBrowserNotify}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-bold text-[var(--ink-primary)] hover:border-[var(--border-strong)] cursor-pointer"
          >
            <Bell size={15} weight="bold" aria-hidden="true" />
            <span>{browserNotifyEnabled ? '瀏覽器通知：已開啟' : '開啟瀏覽器桌面通知'}</span>
          </button>
        </div>

        <label className="block space-y-1 text-xs pt-2 border-t border-[var(--border)]">
          <span className="font-semibold text-[var(--ink-secondary)]">
            選填：Cloudflare Worker Proxy URL（可複用 my-stock-terminal 的 Worker 加速歷史 K 線）
          </span>
          <input
            type="url"
            placeholder="https://your-worker.workers.dev"
            value={workerUrl}
            onChange={(e) => onUpdateConfig({ workerUrl: e.target.value })}
            className="w-full max-w-xl rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-primary)]"
          />
        </label>
      </section>

      {/* 2. Gemini Weekly Workflow & Optional API Briefing */}
      <section className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkle size={18} className="text-[var(--accent)]" weight="bold" aria-hidden="true" />
            <h2 className="text-base font-bold text-[var(--ink-primary)]">
              Gemini 週報盤點與策略協作中心
            </h2>
          </div>

          <button
            type="button"
            onClick={handleCopyPrompt}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            {copiedPrompt ? (
              <>
                <Check size={14} weight="bold" aria-hidden="true" />
                <span>已複製週報提示詞</span>
              </>
            ) : (
              <>
                <Copy size={14} aria-hidden="true" />
                <span>一鍵複製 Gemini 週報更新提示詞</span>
              </>
            )}
          </button>
        </div>

        <textarea
          readOnly
          rows={7}
          value={weeklyPrompt}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3 text-xs leading-relaxed text-[var(--ink-secondary)] font-mono"
        />

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 pt-2 border-t border-[var(--border)]">
          <label className="space-y-1 text-xs md:col-span-2">
            <span className="font-semibold text-[var(--ink-secondary)]">
              選填：個人 Gemini API Key（僅存本機，用於網頁內即時產出 300 字作戰簡評）
            </span>
            <input
              type="password"
              placeholder="AIza..."
              value={geminiApiKey}
              onChange={(e) => onUpdateConfig({ geminiApiKey: e.target.value })}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-primary)]"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={handleRunGemini}
              disabled={aiLoading}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-bold text-[var(--accent)] hover:border-[var(--border-strong)] cursor-pointer disabled:opacity-50"
            >
              {aiLoading ? '產生簡評中...' : '產生今日雙軌作戰簡評'}
            </button>
          </div>
        </div>

        {aiBriefing && (
          <div className="bento-subtle p-4 text-xs leading-relaxed whitespace-pre-wrap text-[var(--ink-primary)]">
            {aiBriefing}
          </div>
        )}
      </section>
    </div>
  );
}
