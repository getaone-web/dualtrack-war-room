import { useCallback, useEffect, useMemo } from 'react';
import { BottleneckRadarView } from './components/BottleneckRadarView';
import { LeftSideRule1View } from './components/LeftSideRule1View';
import { MissionControlView } from './components/MissionControlView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PortfolioTrancheView } from './components/PortfolioTrancheView';
import { RightSideVcpView } from './components/RightSideVcpView';
import { SettingsSyncView } from './components/SettingsSyncView';
import { StockDetailDrawer } from './components/StockDetailDrawer';
import { TopNav } from './components/TopNav';
import { NON_AI_BENCHMARK_ETFS } from './engine/bottleneckEngine';
import { evaluateAllSignals, evaluatePortfolioExposure } from './engine/signalEngine';
import { notifyActionableSignals } from './services/browserNotifyService';
import { fetchGasIndustryRadar } from './services/gasSyncService';
import { fetchIndustryRadarClientSide, fetchLiveQuotes } from './services/quoteService';
import { useWarRoomStore } from './store/useWarRoomStore';
import type { UnifiedStockSignal } from './types/warRoom';

export function App() {
  const {
    activeTab,
    selectedSymbol,
    theme,
    colorConvention,
    snapshot,
    quotes,
    quotesUpdatedAt,
    isFetchingQuotes,
    industryRadar,
    isLoadingIndustryRadar,
    rule1GlobalsOverride,
    rule1StockOverrides,
    totalCapitalTwd,
    usdTwdRate,
    holdings,
    gasUrl,
    gasToken,
    workerUrl,
    browserNotifyEnabled,
    geminiApiKey,
    geminiModel,
    setActiveTab,
    setSelectedSymbol,
    setTheme,
    setColorConvention,
    setSnapshot,
    resetSnapshotToBuiltin,
    setQuotes,
    setIsFetchingQuotes,
    setIndustryRadar,
    setIsLoadingIndustryRadar,
    setRule1Globals,
    resetRule1Globals,
    setRule1StockOverride,
    setCapitalConfig,
    upsertHolding,
    removeHolding,
    setSyncConfig,
    hydrateFromDurableStorage,
    flushDurablePrefs,
  } = useWarRoomStore();

  // Hydrate from IndexedDB/CacheStorage backup & flush on iOS pagehide/backgrounding
  useEffect(() => {
    void hydrateFromDurableStorage();
    const handleFlush = () => {
      void flushDurablePrefs();
    };
    const handleVis = () => {
      if (document.visibilityState === 'hidden') handleFlush();
    };
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      window.removeEventListener('pagehide', handleFlush);
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, [hydrateFromDurableStorage, flushDurablePrefs]);

  // Sync theme attribute to <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const regime = snapshot.marketRegimeHistory[0];

  const exposure = useMemo(
    () =>
      evaluatePortfolioExposure(
        holdings,
        quotes,
        snapshot,
        totalCapitalTwd,
        usdTwdRate,
        regime
      ),
    [holdings, quotes, snapshot, totalCapitalTwd, usdTwdRate, regime]
  );

  const signals = useMemo(
    () =>
      evaluateAllSignals(
        snapshot,
        quotes,
        holdings,
        rule1GlobalsOverride,
        rule1StockOverrides,
        exposure
      ),
    [snapshot, quotes, holdings, rule1GlobalsOverride, rule1StockOverrides, exposure]
  );

  const refreshQuotes = useCallback(
    async (force = false) => {
      const targetSymbols = Array.from(
        new Set([
          ...snapshot.rightAlerts.map((a) => a.symbol),
          ...snapshot.leftRule1.map((l) => l.symbol),
          ...(snapshot.bottleneckItems ?? []).map((b) => b.symbol),
          ...NON_AI_BENCHMARK_ETFS.map((e) => e.symbol),
          'SPY',
          ...holdings.map((h) => h.symbol),
        ])
      );
      setIsFetchingQuotes(true);
      try {
        const res = await fetchLiveQuotes(
          targetSymbols,
          { gasUrl, gasToken, workerUrl },
          force
        );
        if (Object.keys(res).length > 0) {
          setQuotes(res);
        }
      } finally {
        setIsFetchingQuotes(false);
      }
    },
    [snapshot, holdings, gasUrl, gasToken, workerUrl, setIsFetchingQuotes, setQuotes]
  );

  const refreshIndustryRadar = useCallback(
    async (force = false) => {
      setIsLoadingIndustryRadar(true);
      try {
        if (gasUrl && gasToken) {
          try {
            const res = await fetchGasIndustryRadar(gasUrl, gasToken, force);
            if (res.etfs.length > 0) {
              setIndustryRadar(res.etfs, res.updatedAt);
              return;
            }
          } catch {
            // Fall through to client-side radar
          }
        }
        const items = await fetchIndustryRadarClientSide(
          { gasUrl, gasToken, workerUrl },
          quotes
        );
        setIndustryRadar(items);
      } finally {
        setIsLoadingIndustryRadar(false);
      }
    },
    [gasUrl, gasToken, workerUrl, quotes, setIndustryRadar, setIsLoadingIndustryRadar]
  );

  // Initial quote fetch on boot
  useEffect(() => {
    refreshQuotes(false);
  }, [refreshQuotes]);

  // Initial Industry ETF Radar fetch on boot
  useEffect(() => {
    void refreshIndustryRadar(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gasUrl, gasToken, workerUrl]);

  // Browser notification check when enabled
  useEffect(() => {
    if (browserNotifyEnabled && signals.length > 0) {
      notifyActionableSignals(signals);
    }
  }, [browserNotifyEnabled, signals]);

  const selectedSignal = useMemo(() => {
    if (!selectedSymbol) return null;
    const found = signals.find((s) => s.symbol === selectedSymbol);
    if (found) return found;
    const etfCfg = NON_AI_BENCHMARK_ETFS.find((e) => e.symbol === selectedSymbol);
    if (etfCfg || selectedSymbol === 'SPY') {
      const radar = industryRadar.find((r) => r.symbol === selectedSymbol);
      const q = quotes[selectedSymbol];
      const synth: UnifiedStockSignal = {
        symbol: selectedSymbol,
        market: 'US',
        name: etfCfg?.name ?? 'SPDR S&P 500 ETF Trust',
        sector: etfCfg?.trackLabel ?? '美股大盤基準',
        livePrice: radar?.price || q?.price || 0,
        quoteSource: q?.source ?? 'snapshot',
        changePct: radar?.changePct ?? q?.changePct,
        isDualTrack: false,
        holdingShares: 0,
        holdingAvgCost: null,
        holdingUnrealizedPct: null,
        bucket: 'P3_WATCH',
        priorityScore: 100,
        headlineAction: radar?.statusLabel ?? '產業 ETF 基準追蹤',
        reasons: radar ? [radar.actionHint, `台股對照：${radar.twMappingHint}`] : [],
        guardrails: [],
        redLightCapWarning: false,
        isHeldAlert: false,
      };
      return synth;
    }
    return null;
  }, [signals, selectedSymbol, industryRadar, quotes]);

  return (
    <div className="min-h-screen flex flex-col pb-20 lg:pb-8">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        colorConvention={colorConvention}
        onChangeColorConvention={setColorConvention}
        isFetchingQuotes={isFetchingQuotes}
        quotesUpdatedAt={quotesUpdatedAt}
        onRefreshQuotes={() => refreshQuotes(true)}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        {activeTab === 'mission' && (
          <MissionControlView
            regimeHistory={snapshot.marketRegimeHistory}
            signals={signals}
            exposure={exposure}
            bottleneckItems={snapshot.bottleneckItems ?? []}
            industryRadar={industryRadar}
            isLoadingIndustryRadar={isLoadingIndustryRadar}
            quotes={quotes}
            colorConvention={colorConvention}
            onSelectSymbol={setSelectedSymbol}
            onGoToPortfolio={() => setActiveTab('portfolio')}
            onGoToBottleneck={() => setActiveTab('bottleneck')}
            onRefreshIndustryRadar={() => void refreshIndustryRadar(true)}
          />
        )}

        {activeTab === 'right' && (
          <RightSideVcpView
            signals={signals}
            rightPool={snapshot.rightPool}
            vcpFourWeek={snapshot.vcpFourWeek}
            regime={regime}
            colorConvention={colorConvention}
            gasUrl={gasUrl}
            gasToken={gasToken}
            workerUrl={workerUrl}
            onSelectSymbol={setSelectedSymbol}
          />
        )}

        {activeTab === 'left' && (
          <LeftSideRule1View
            signals={signals}
            globals={rule1GlobalsOverride}
            stockOverrides={rule1StockOverrides}
            colorConvention={colorConvention}
            onChangeGlobals={setRule1Globals}
            onResetGlobals={resetRule1Globals}
            onChangeStockOverride={setRule1StockOverride}
            onSelectSymbol={setSelectedSymbol}
          />
        )}

        {activeTab === 'bottleneck' && (
          <BottleneckRadarView
            bottleneckItems={snapshot.bottleneckItems ?? []}
            bottleneckThemes={snapshot.bottleneckThemes ?? []}
            bottleneckRules={snapshot.bottleneckRules ?? []}
            industryRadar={industryRadar}
            isLoadingIndustryRadar={isLoadingIndustryRadar}
            quotes={quotes}
            colorConvention={colorConvention}
            gasUrl={gasUrl}
            gasToken={gasToken}
            workerUrl={workerUrl}
            onSelectSymbol={setSelectedSymbol}
            onRefreshIndustryRadar={() => void refreshIndustryRadar(true)}
            onApplySnapshot={setSnapshot}
          />
        )}

        {activeTab === 'portfolio' && (
          <PortfolioTrancheView
            holdings={holdings}
            signals={signals}
            exposure={exposure}
            totalCapitalTwd={totalCapitalTwd}
            usdTwdRate={usdTwdRate}
            colorConvention={colorConvention}
            gasUrl={gasUrl}
            gasToken={gasToken}
            onChangeCapital={setCapitalConfig}
            onUpsertHolding={upsertHolding}
            onRemoveHolding={removeHolding}
            onSelectSymbol={setSelectedSymbol}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsSyncView
            gasUrl={gasUrl}
            gasToken={gasToken}
            workerUrl={workerUrl}
            browserNotifyEnabled={browserNotifyEnabled}
            geminiApiKey={geminiApiKey}
            geminiModel={geminiModel}
            snapshot={snapshot}
            regime={regime}
            signals={signals}
            exposure={exposure}
            bottleneckItems={snapshot.bottleneckItems ?? []}
            industryRadar={industryRadar}
            onUpdateConfig={setSyncConfig}
            onApplySnapshot={setSnapshot}
            onResetBuiltin={resetSnapshotToBuiltin}
          />
        )}
      </main>

      <MobileBottomNav activeTab={activeTab} onSelectTab={setActiveTab} />

      <StockDetailDrawer
        signal={selectedSignal}
        exposure={exposure}
        theme={theme}
        colorConvention={colorConvention}
        gasUrl={gasUrl}
        gasToken={gasToken}
        workerUrl={workerUrl}
        onClose={() => setSelectedSymbol(null)}
        onGoToPortfolio={() => setActiveTab('portfolio')}
      />
    </div>
  );
}

export default App;
