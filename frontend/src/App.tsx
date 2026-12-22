import { useCallback, useEffect, useMemo } from 'react';
import { LeftSideRule1View } from './components/LeftSideRule1View';
import { MissionControlView } from './components/MissionControlView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PortfolioTrancheView } from './components/PortfolioTrancheView';
import { RightSideVcpView } from './components/RightSideVcpView';
import { SettingsSyncView } from './components/SettingsSyncView';
import { StockDetailDrawer } from './components/StockDetailDrawer';
import { TopNav } from './components/TopNav';
import { evaluateAllSignals, evaluatePortfolioExposure } from './engine/signalEngine';
import { notifyActionableSignals } from './services/browserNotifyService';
import { fetchLiveQuotes } from './services/quoteService';
import { useWarRoomStore } from './store/useWarRoomStore';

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

  // Initial quote fetch on boot
  useEffect(() => {
    refreshQuotes(false);
  }, [refreshQuotes]);

  // Browser notification check when enabled
  useEffect(() => {
    if (browserNotifyEnabled && signals.length > 0) {
      notifyActionableSignals(signals);
    }
  }, [browserNotifyEnabled, signals]);

  const selectedSignal = useMemo(
    () => signals.find((s) => s.symbol === selectedSymbol) ?? null,
    [signals, selectedSymbol]
  );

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
            colorConvention={colorConvention}
            onSelectSymbol={setSelectedSymbol}
            onGoToPortfolio={() => setActiveTab('portfolio')}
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
