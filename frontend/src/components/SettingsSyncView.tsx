import {
  Bell,
  Check,
  CloudArrowDown,
  Copy,
  DownloadSimple,
  FloppyDisk,
  MagnifyingGlass,
  PaperPlaneTilt,
  Sparkle,
  WarningCircle,
} from '@phosphor-icons/react';
import { useState } from 'react';
import {
  isBrowserNotificationSupported,
  requestBrowserNotificationPermission,
  sendTestBrowserNotification,
} from '../services/browserNotifyService';
import { fetchGasSnapshot, triggerTestAlert } from '../services/gasSyncService';
import {
  GEMINI_MODEL_OPTIONS,
  buildWeeklyGeminiPrompt,
  fetchAvailableGeminiModels,
  generateGeminiBriefing,
} from '../services/geminiService';
import { useWarRoomStore } from '../store/useWarRoomStore';
import type {
  BottleneckWatchItem,
  IndustryEtfRadarItem,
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
  bottleneckItems: BottleneckWatchItem[];
  industryRadar: IndustryEtfRadarItem[];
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
  bottleneckItems,
  industryRadar,
  onUpdateConfig,
  onApplySnapshot,
  onResetBuiltin,
}: SettingsSyncViewProps) {
  const {
    storageHealth,
    flushDurablePrefs,
    exportConfigCode,
    importConfigCode,
  } = useWarRoomStore();

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedBundle, setCopiedBundle] = useState(false);
  const [showImportBox, setShowImportBox] = useState(false);
  const [importInput, setImportInput] = useState('');

  const [aiBriefing, setAiBriefing] = useState<string | null>(null);
  const [aiMeta, setAiMeta] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [detectedModels, setDetectedModels] = useState<
    Array<{ id: string; displayName: string }>
  >([]);
  const [detectingModels, setDetectingModels] = useState(false);
  const [customModelMode, setCustomModelMode] = useState(false);

  const weeklyPrompt = buildWeeklyGeminiPrompt(
    regime,
    signals,
    exposure,
    bottleneckItems,
    industryRadar
  );

  const allModelOptions = [
    ...GEMINI_MODEL_OPTIONS.map((m) => ({ id: m.id, label: m.label })),
    ...detectedModels
      .filter((d) => !GEMINI_MODEL_OPTIONS.some((m) => m.id === d.id))
      .map((d) => ({ id: d.id, label: `${d.displayName} (${d.id})` })),
  ];

  const handleExplicitSave = async () => {
    const health = await flushDurablePrefs();
    setStatusMsg(
      health.localStorageOk
        ? `設定已寫入持久儲存（localStorage${health.idbOk ? ' + IndexedDB' : ''}${
            health.cacheOk ? ' + Cache' : ''
          }）。`
        : '⚠️ 瀏覽器阻擋了本機儲存，請確認未使用 Safari「私密瀏覽」模式加入主畫面。'
    );
  };

  const handleCopyConfigBundle = async () => {
    try {
      const code = exportConfigCode();
      await navigator.clipboard.writeText(code);
      setCopiedBundle(true);
      setStatusMsg('已複製整組設定碼！可直接傳到手機端貼上還原所有金鑰。');
      setTimeout(() => setCopiedBundle(false), 2500);
    } catch {
      setStatusMsg('無法存取剪貼簿，請手動複製。');
    }
  };

  const handleImportBundle = async () => {
    if (!importInput.trim()) return;
    try {
      await importConfigCode(importInput);
      setImportInput('');
      setShowImportBox(false);
      setStatusMsg('✅ 已還原整組設定並寫入三重持久儲存！可立即按「立即同步三張試算表」。');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '設定碼格式錯誤');
    }
  };

  const handleSyncGas = async () => {
    if (!gasUrl || !gasToken) {
      setStatusMsg('請先填入 Google Apps Script Web App URL 與 API Secret Token。');
      return;
    }
    try {
      await flushDurablePrefs();
      setStatusMsg('正在從私人試算表同步最新資料...');
      const next = await fetchGasSnapshot(gasUrl, gasToken);
      onApplySnapshot(next);
      setStatusMsg(
        `同步成功！已更新四張試算表資料（${next.rightPool.length} 檔右側 / ${next.leftRule1.length} 檔左側 / ${
          next.bottleneckItems?.length ?? 0
        } 檔瓶頸雷達）。`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '同步失敗');
    }
  };

  const handleTestAlert = async () => {
    if (!gasUrl || !gasToken) {
      setStatusMsg('請先設定 GAS URL 與 Secret Token。');
      return;
    }
    try {
      setStatusMsg('發送 Gmail 測試戰報信中...');
      const res = await triggerTestAlert(gasUrl, gasToken);
      setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '測試戰報信發送失敗');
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

  const handleDetectModels = async () => {
    if (!geminiApiKey.trim()) {
      setStatusMsg('請先輸入您的 Gemini API Key 再偵測可用模型。');
      return;
    }
    try {
      setDetectingModels(true);
      const list = await fetchAvailableGeminiModels(geminiApiKey);
      setDetectedModels(list);
      if (list.length > 0 && !list.some((m) => m.id === geminiModel)) {
        onUpdateConfig({ geminiModel: list[0].id });
      }
      setStatusMsg(`已偵測到 ${list.length} 個可用 Gemini 模型，請於下拉選單挑選。`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '無法偵測模型列表');
    } finally {
      setDetectingModels(false);
    }
  };

  const handleRunGemini = async () => {
    if (!geminiApiKey) {
      setStatusMsg('請先填入您的 Gemini API Key（僅存於本機瀏覽器）。');
      return;
    }
    try {
      setAiLoading(true);
      await flushDurablePrefs();
      const res = await generateGeminiBriefing(
        geminiApiKey,
        geminiModel,
        regime,
        signals,
        exposure,
        bottleneckItems,
        industryRadar
      );
      setAiBriefing(res.text);
      setAiMeta(
        res.fellBack
          ? `模型 ${geminiModel} 無法使用，已自動備援切換至 ${res.usedModel}`
          : `使用模型：${res.usedModel}`
      );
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

      {/* Storage Health & Mobile Transfer */}
      <section className="bento-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2 text-xs">
          {storageHealth.localStorageOk ? (
            <Check size={16} weight="bold" className="text-[var(--success)] shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <WarningCircle size={16} weight="bold" className="text-[var(--danger)] shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div>
            <div className="font-bold text-[var(--ink-primary)]">
              {storageHealth.localStorageOk
                ? `三重持久儲存就緒（本機${storageHealth.idbOk ? ' + IndexedDB' : ''}${
                    storageHealth.cacheOk ? ' + Cache' : ''
                  }）`
                : '本機儲存受限（請勿使用 Safari 無痕模式加入主畫面）'}
              {storageHealth.restoredFromBackup ? ' · 已自動從備份還原設定' : ''}
            </div>
            <div className="text-[11px] text-[var(--ink-muted)]">
              iOS Safari 主畫面 App 與網頁版為獨立沙盒，請在「正常 Safari」加入主畫面，或用右側設定碼一鍵傳入手機。
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExplicitSave}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-primary)] cursor-pointer"
          >
            <FloppyDisk size={14} weight="bold" aria-hidden="true" />
            <span>立即儲存設定</span>
          </button>
          <button
            type="button"
            onClick={handleCopyConfigBundle}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] cursor-pointer"
          >
            {copiedBundle ? <Check size={14} weight="bold" /> : <Copy size={14} />}
            <span>{copiedBundle ? '已複製設定碼' : '複製整組設定碼（傳手機）'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowImportBox((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] cursor-pointer"
          >
            <DownloadSimple size={14} weight="bold" aria-hidden="true" />
            <span>貼上設定碼還原</span>
          </button>
        </div>

        {showImportBox && (
          <div className="w-full flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
            <input
              type="text"
              placeholder="貼上 DTWR1:... 設定碼"
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              className="flex-1 min-w-[220px] rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--ink-primary)]"
            />
            <button
              type="button"
              onClick={handleImportBundle}
              className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              套用還原
            </button>
          </div>
        )}
      </section>

      {/* 1. Google Apps Script & Gmail */}
      <section className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-[var(--ink-primary)]">
              私人 Google Apps Script 同步與 Gmail 戰報推播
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
            <span>立即同步四張試算表</span>
          </button>
          <button
            type="button"
            onClick={handleTestAlert}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-bold text-[var(--ink-primary)] hover:border-[var(--border-strong)] cursor-pointer"
          >
            <PaperPlaneTilt size={15} weight="bold" aria-hidden="true" />
            <span>發送 Gmail 測試戰報信</span>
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

      {/* 2. Gemini Weekly Workflow & Model Selector */}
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

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 pt-2 border-t border-[var(--border)]">
          <label className="space-y-1 text-xs md:col-span-5">
            <span className="font-semibold text-[var(--ink-secondary)]">
              個人 Gemini API Key（僅存本機）
            </span>
            <input
              type="password"
              placeholder="AIza..."
              value={geminiApiKey}
              onChange={(e) => onUpdateConfig({ geminiApiKey: e.target.value })}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-primary)]"
            />
          </label>

          <div className="space-y-1 text-xs md:col-span-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--ink-secondary)]">選擇 Gemini 模型</span>
              <button
                type="button"
                onClick={() => setCustomModelMode((v) => !v)}
                className="text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                {customModelMode ? '回下拉選單' : '手動輸入模型 ID'}
              </button>
            </div>
            {customModelMode ? (
              <input
                type="text"
                placeholder="例如 gemini-3.5-flash-lite"
                value={geminiModel}
                onChange={(e) => onUpdateConfig({ geminiModel: e.target.value })}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-primary)]"
              />
            ) : (
              <select
                aria-label="選擇 Gemini 模型"
                value={
                  allModelOptions.some((o) => o.id === geminiModel)
                    ? geminiModel
                    : allModelOptions[0].id
                }
                onChange={(e) => onUpdateConfig({ geminiModel: e.target.value })}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] cursor-pointer"
              >
                {allModelOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-end gap-2 md:col-span-3">
            <button
              type="button"
              onClick={handleDetectModels}
              disabled={detectingModels}
              title="向 Google AI 查詢此 Key 可用的模型"
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs font-semibold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] cursor-pointer disabled:opacity-50"
            >
              <MagnifyingGlass size={14} aria-hidden="true" />
              <span>{detectingModels ? '偵測中' : '偵測模型'}</span>
            </button>
            <button
              type="button"
              onClick={handleRunGemini}
              disabled={aiLoading}
              className="flex-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
            >
              {aiLoading ? '生成中...' : '產生今日簡評'}
            </button>
          </div>
        </div>

        {aiBriefing && (
          <div className="bento-subtle p-4 space-y-2">
            {aiMeta && (
              <div className="text-[11px] font-semibold text-[var(--accent)]">{aiMeta}</div>
            )}
            <div className="text-xs leading-relaxed whitespace-pre-wrap text-[var(--ink-primary)]">
              {aiBriefing}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
