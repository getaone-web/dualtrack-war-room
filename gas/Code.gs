/**
 * DualTrack War Room - Google Apps Script Private Bridge & Telegram Notifier
 * --------------------------------------------------------------------------
 * Reads the user's 3 private Google Sheets, serves authenticated JSON to the
 * DualTrack War Room PWA, stores private 3-3-4 holdings safely, and sends
 * deduplicated intraday & daily closing briefings to Telegram.
 */

const SHEET_RIGHT_ID = '1-opmeEVyDhdnekJxaEsc8IeyA7ZDAhT46tC2frs87oU';
const SHEET_LEFT_ID = '1Zb5lpH9Wg5latlhjGYrL4csHHyLBlGs6Q9Jyncea79o';
const SHEET_VCP_ID = '1-SWiV3lOaKXkTlfnVDHvUPdolrsjlCP-wbDkGShPrnk';
const SHEET_BOTTLENECK_ID = '1SCJ8U3GNTXvzCDQ_yd1lU-_CWVzeBO20lEuCiL8wMPo';

const NON_AI_ETF_CONFIGS_ = [
  {
    symbol: 'GRID',
    name: 'First Trust NASDAQ Clean Edge Smart Grid',
    trackLabel: '電網配電與輸電瓶頸',
    coreHoldings: ['PWR', 'ETN', 'HUBB', 'JCI'],
    twMappingHint: '台股重電變壓器、配電盤、高壓線纜族群',
  },
  {
    symbol: 'ITA',
    name: 'iShares U.S. Aerospace & Defense',
    trackLabel: '國防航太與軍工安規',
    coreHoldings: ['GE', 'HWM', 'RTX', 'TDG'],
    twMappingHint: '台股航太精密鍛件、軍工無人機、低軌衛星地面終端',
  },
  {
    symbol: 'PAVE',
    name: 'Global X U.S. Infrastructure',
    trackLabel: '非老 AI 工業與能源基建',
    coreHoldings: ['PH', 'EMR', 'FAST', 'ROK'],
    twMappingHint: '台股工業自動化機電、特化耗材、先進封裝量測檢測',
  },
];

function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  return {
    apiSecret: props.getProperty('API_SECRET') || '',
    alertEmail: props.getProperty('ALERT_EMAIL') || Session.getEffectiveUser().getEmail() || 'getaone@gmail.com',
    tgBotToken: props.getProperty('TG_BOT_TOKEN') || '',
    tgChatId: props.getProperty('TG_CHAT_ID') || '',
    warRoomUrl: props.getProperty('WAR_ROOM_URL') || 'https://getaone-web.github.io/dualtrack-war-room/',
  };
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function doGet(e) {
  const cfg = getConfig_();
  const params = (e && e.parameter) || {};
  if (!cfg.apiSecret || params.token !== cfg.apiSecret) {
    return jsonOutput_({ ok: false, error: 'Unauthorized: invalid token' });
  }

  const action = params.action || 'snapshot';
  try {
    if (action === 'snapshot') {
      return jsonOutput_({ ok: true, snapshot: buildSnapshot_() });
    }
    if (action === 'quotes') {
      const syms = String(params.symbols || '')
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      return jsonOutput_({ ok: true, quotes: fetchQuotesServerSide_(syms) });
    }
    if (action === 'candles') {
      const sym = String(params.symbol || '').trim().toUpperCase();
      const range = String(params.range || '2y').trim();
      const interval = String(params.interval || '1d').trim();
      if (!sym) return jsonOutput_({ ok: false, error: 'Missing symbol' });
      return jsonOutput_({ ok: true, symbol: sym, candles: fetchCandlesServerSide_(sym, range, interval) });
    }
    if (action === 'industry_radar') {
      const force = params.force === '1';
      return jsonOutput_({
        ok: true,
        updatedAt: new Date().toISOString(),
        etfs: evaluateIndustryEtfRadarServerSide_(force),
      });
    }
    if (action === 'sync_bottleneck_tech') {
      const syncRes = updateBottleneckSheetTechnicals_();
      return jsonOutput_({
        ok: true,
        updatedCount: syncRes.updatedCount,
        updatedAt: syncRes.updatedAt,
        message: '已成功計算並回填第 4 張試算表 P～T 欄（共 ' + syncRes.updatedCount + ' 檔）！',
      });
    }
    if (action === 'holdings') {
      const raw = PropertiesService.getScriptProperties().getProperty('USER_HOLDINGS_JSON');
      return jsonOutput_({ ok: true, data: raw ? JSON.parse(raw) : null });
    }
    if (action === 'test_email' || action === 'test_telegram') {
      const subject = '📊 雙軌戰情室｜Gmail 連線測試成功';
      const bodyHtml =
        '<p>Google Apps Script 已成功連接您的 Gmail 戰報信箱（<b>' +
        cfg.alertEmail +
        '</b>），盤中觸價急件與台美股收盤戰報已就緒。</p>' +
        '<p><a href="' +
        cfg.warRoomUrl +
        '" style="display:inline-block;padding:10px 16px;background:#1E3A5F;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">開啟雙軌戰情室</a></p>';
      dispatchAlert_(subject, bodyHtml);
      return jsonOutput_({ ok: true, message: '已發送測試戰報信至 ' + cfg.alertEmail + '！' });
    }
    return jsonOutput_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  const cfg = getConfig_();
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!cfg.apiSecret || body.token !== cfg.apiSecret) {
      return jsonOutput_({ ok: false, error: 'Unauthorized' });
    }
    if (body.action === 'save_holdings' && body.payload) {
      PropertiesService.getScriptProperties().setProperty(
        'USER_HOLDINGS_JSON',
        JSON.stringify(body.payload)
      );
      return jsonOutput_({ ok: true, savedAt: new Date().toISOString() });
    }
    return jsonOutput_({ ok: false, error: 'Unsupported POST action' });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

// ---------- Sheet Parsers (mirroring frontend/src/engine/sheetParser.ts) ----------

function normalizeSymbol_(raw, marketHint) {
  const str = String(raw || '').trim();
  if (!str) return '';
  const token = str.split(/[\s(（]/)[0].trim().toUpperCase();
  const numericOnly = token.replace(/\.0+$/, '');
  if (/^\d{4,6}$/.test(numericOnly)) return numericOnly + '.TW';
  if (token.endsWith('.TW') || token.endsWith('.TWO')) return token;
  if (marketHint && String(marketHint).indexOf('台') >= 0 && /^\d{4,6}[A-Z]?$/.test(numericOnly)) {
    return numericOnly + '.TW';
  }
  return token;
}

function parseNumber_(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return isFinite(raw) ? raw : null;
  const cleaned = String(raw).replace(/NT\$/gi, '').replace(/\$/g, '').replace(/,/g, '').trim();
  const m = cleaned.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function parseDualPair_(raw) {
  const parts = String(raw || '').split('/');
  return {
    primary: parseNumber_(parts[0]),
    secondary: parts.length > 1 ? parseNumber_(parts[1]) : null,
  };
}

function findCol_(headers, regex, fallbackIdx) {
  if (!headers) return fallbackIdx;
  for (let i = 0; i < headers.length; i++) {
    if (regex.test(String(headers[i] || ''))) return i;
  }
  return fallbackIdx;
}

function formatDateIso_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy-MM-dd');
  }
  return String(val || '').slice(0, 10);
}

function buildSnapshot_() {
  const ssRight = SpreadsheetApp.openById(SHEET_RIGHT_ID);
  const ssLeft = SpreadsheetApp.openById(SHEET_LEFT_ID);
  const ssVcp = SpreadsheetApp.openById(SHEET_VCP_ID);

  // 1. Pool
  const poolRows = ssRight.getSheetByName('Pool').getDataRange().getValues();
  const rightPool = [];
  for (let i = 3; i < poolRows.length; i++) {
    const r = poolRows[i];
    if (!r[1]) continue;
    const market = String(r[0]).indexOf('台') >= 0 ? 'TW' : 'US';
    const note = String(r[4] || '');
    let cat = 'failed';
    let label = '未通過';
    if (note.indexOf('合格入選') === 0) { cat = 'qualified'; label = '合格入選'; }
    else if (note.indexOf('強勢候補') === 0) { cat = 'strong_candidate'; label = '強勢候補'; }
    else if (note.indexOf('轉觀察候補') === 0) { cat = 'watch_candidate'; label = '轉觀察候補'; }
    else if (note.indexOf('觀察') === 0) { cat = 'watching'; label = '觀察中'; }

    rightPool.push({
      market: market,
      symbol: normalizeSymbol_(r[1], r[0]),
      name: String(r[2] || ''),
      sector: String(r[3] || ''),
      statusCategory: cat,
      statusLabel: label,
      statusNote: note,
      snapshotPrice: parseNumber_(note) || undefined,
    });
  }

  // 2. VCP Weekly Room (enriched, header-aware) + Alerts merge
  const vcpRoomRows = ssVcp.getSheetByName('本週精選戰情室').getDataRange().getValues();
  const vcpHdr = vcpRoomRows[0] || [];
  const vSymCol = findCol_(vcpHdr, /代碼|代號/, 4);
  const vMktCol = findCol_(vcpHdr, /市場/, 1);
  const vTierCol = findCol_(vcpHdr, /分層/, 2);
  const vSecCol = findCol_(vcpHdr, /產業|族群/, 3);
  const vNameCol = findCol_(vcpHdr, /名稱/, 5);
  const vMaCol = findCol_(vcpHdr, /均線/, 7);
  const vVcpCol = findCol_(vcpHdr, /VCP|布林|量能/, 8);
  const vRsCol = findCol_(vcpHdr, /相對強度|\bRS\b/, 9);
  const vEvtCol = findCol_(vcpHdr, /事件|避雷/, 12);
  const vNoteCol = findCol_(vcpHdr, /備註|週數/, 13);

  const vcpMap = {};
  for (let i = 1; i < vcpRoomRows.length; i++) {
    const r = vcpRoomRows[i];
    if (!r[vSymCol]) continue;
    const sym = normalizeSymbol_(r[vSymCol], r[vMktCol]);
    vcpMap[sym] = r;
  }

  const alertRows = ssRight.getSheetByName('Alerts').getDataRange().getValues();
  const aHdr = alertRows[2] || [];
  const aSymCol = findCol_(aHdr, /代碼|名稱/, 0);
  const aPriceCol = findCol_(aHdr, /股價|現價/, 1);
  const aPatCol = findCol_(aHdr, /型態|收斂|布林/, 2);
  const aPivotCol = findCol_(aHdr, /進場|Pivot/, 3);
  const aChaseCol = findCol_(aHdr, /追價|上限|\+5%/, 4);
  const aStopCol = findCol_(aHdr, /停損/, 5);
  const aEmaCol = findCol_(aHdr, /停利|20\s*EMA|10\s*週/, 6);
  const aNoteCol = findCol_(aHdr, /備註|量能|催化/, 7);

  const rightAlerts = [];
  for (let i = 3; i < alertRows.length; i++) {
    const r = alertRows[i];
    if (!r[aSymCol]) continue;
    const sym = normalizeSymbol_(r[aSymCol]);
    const isTw = sym.endsWith('.TW') || sym.endsWith('.TWO');
    const nameMatch = String(r[aSymCol]).match(/\(([^)]+)\)/);
    const pivots = parseDualPair_(r[aPivotCol]);
    const pivot = pivots.primary || 0;
    const maxChase = parseNumber_(r[aChaseCol]) || pivot * 1.05;
    const stopLoss = parseNumber_(r[aStopCol]) || 0;
    const ema20 = parseNumber_(r[aEmaCol]) || 0;
    const note = String(r[aNoteCol] || '');
    const extra = vcpMap[sym];
    const extraNote = extra ? String(extra[vNoteCol] || '') : '';
    const combinedNote = note + ' ' + extraNote;
    const hasWarn = /⚠️|爆量震盪警示|嚴禁追高|觸及停損退回觀察/.test(combinedNote);
    const trackMatch = combinedNote.match(/Track\s*([AB])/i);

    rightAlerts.push({
      symbol: sym,
      market: isTw ? 'TW' : 'US',
      name: (extra && String(extra[vNameCol])) || (nameMatch ? nameMatch[1] : sym),
      tier: extra ? String(extra[vTierCol]) : undefined,
      sector: extra ? String(extra[vSecCol]) : undefined,
      snapshotPrice: parseNumber_(r[aPriceCol]) || 0,
      pattern: String(r[aPatCol] || ''),
      pivotPrice: pivot,
      secondaryPivotPrice: pivots.secondary || undefined,
      maxChasePrice: maxChase,
      stopLossPrice: stopLoss,
      trailingEma20: ema20,
      rsSummary: extra ? String(extra[vRsCol]) : undefined,
      vcpFeatures: extra ? String(extra[vVcpCol] || '') : undefined,
      maTrendText: extra ? String(extra[vMaCol] || '') : undefined,
      eventNote: extra ? String(extra[vEvtCol] || '') : undefined,
      trackType: trackMatch ? trackMatch[1].toUpperCase() : undefined,
      earningsCleared: !/財報風險|財報避雷/.test(combinedNote),
      hasWarning: hasWarn,
      warningReason: /觸及停損/.test(combinedNote)
        ? '🔴 已觸及停損退回觀察'
        : hasWarn
        ? '爆量震盪警示，待量縮沉澱，嚴禁追高'
        : undefined,
      notes: note,
    });
  }

  // 3. 4-Week Evolution
  const fourWRows = ssVcp.getSheetByName('近 4 週趨勢比較').getDataRange().getValues();
  const vcpFourWeek = [];
  for (let i = 1; i < fourWRows.length; i++) {
    const r = fourWRows[i];
    if (!r[2]) continue;
    vcpFourWeek.push({
      market: String(r[0]).indexOf('台') >= 0 ? 'TW' : 'US',
      tier: String(r[1] || ''),
      symbol: normalizeSymbol_(r[2], r[0]),
      name: String(r[3] || ''),
      sector: String(r[4] || ''),
      weeksLabel: String(r[5] || ''),
      latestStatus: String(r[6] || ''),
      w3: String(r[7] || ''),
      w2: String(r[8] || ''),
      w1: String(r[9] || ''),
      current: String(r[10] || ''),
      summary: String(r[11] || ''),
      pivotStopText: String(r[12] || ''),
    });
  }

  // 4. Market Regime History
  const regimeRows = ssVcp.getSheetByName('每週籌碼與市場燈號').getDataRange().getValues();
  const marketRegimeHistory = [];
  for (let i = 1; i < regimeRows.length; i++) {
    const r = regimeRows[i];
    if (!r[0]) continue;
    const lightText = String(r[1] || '');
    const light = lightText.indexOf('紅') >= 0 ? 'RED' : lightText.indexOf('黃') >= 0 ? 'YELLOW' : 'GREEN';
    const capMatches = String(r[2] || '').match(/(\d+(?:\.\d+)?)\s*%/g) || [];
    const capMin = capMatches[0] ? parseFloat(capMatches[0]) : 10;
    const capMax = capMatches[1] ? parseFloat(capMatches[1]) : 20;

    marketRegimeHistory.push({
      date: formatDateIso_(r[0]),
      light: light,
      lightLabel: lightText,
      exposureCapMin: capMin,
      exposureCapMax: capMax,
      exposureCapText: String(r[2] || ''),
      usWeeklySummary: String(r[3] || ''),
      twWeeklySummary: String(r[4] || ''),
      twMarginBalanceBillion: parseNumber_(r[5]) || 0,
      twMarginDeltaText: String(r[6] || ''),
      twMarginRatioPct: parseNumber_(r[7]) || 0,
      twMarginRatioNote: String(r[7] || ''),
      etfFlowNote: String(r[8] || ''),
      leftOversoldStatus: String(r[9] || ''),
      weeklyStrategyNote: String(r[10] || ''),
    });
  }
  marketRegimeHistory.sort((a, b) => b.date.localeCompare(a.date));

  // 5. Left Rule #1 & 4M
  const leftSheet = ssLeft.getSheetByName('Rule1_4M獵殺清單');
  const leftRows = leftSheet.getDataRange().getValues();
  const globalRow = leftRows[3] || [];
  const rule1Globals = {
    baseDate: formatDateIso_(globalRow[2]),
    years: Number(globalRow[5]) || 5,
    marr: Number(globalRow[8]) || 0.15,
    mosDiscount: Number(globalRow[11]) || 0.5,
    aiDiscount: Number(globalRow[14]) || 0.7,
  };

  const leftRule1 = [];
  for (let i = 7; i < leftRows.length; i++) {
    const r = leftRows[i];
    const rawSym = String(r[0] || '').trim();
    if (!rawSym || rawSym.indexOf('平均') >= 0 || rawSym.indexOf('基準') >= 0) break;
    const sym = normalizeSymbol_(rawSym);
    const isTw = sym.endsWith('.TW') || sym.endsWith('.TWO');
    const tierStr = String(r[2] || '');
    const tierCat = tierStr.indexOf('A級') >= 0 ? 'A' : tierStr.indexOf('C級') >= 0 ? 'C' : 'B';
    const statusLabel = String(r[17] || '');
    const diag = String(r[18] || '');
    const isRedFlag = /🚨|管理層.*紅燈|內控.*缺失|紅燈觀望/.test(statusLabel + ' ' + diag);

    leftRule1.push({
      symbol: sym,
      market: isTw ? 'TW' : 'US',
      name: String(r[1] || ''),
      tierCategory: tierCat,
      tierLabel: tierStr,
      rating4M: String(r[3] || ''),
      moatSummary: String(r[4] || ''),
      snapshotPrice: Number(r[5]) || 0,
      normalizedEps: Number(r[6]) || 0,
      cagr5Y: Number(r[7]) || 0,
      fairPe: Number(r[8]) || 20,
      aiRangeText: String(r[14] || ''),
      sheetStatusLabel: statusLabel,
      isRedFlag: isRedFlag,
      redFlagReason: isRedFlag ? '觸發 4M 管理層／內控紅旗（依紀律強制觀望，禁止買進）' : undefined,
      diagnosisNote: diag,
    });
  }

  const bottleneckData = parseBottleneckSheet_();

  return {
    syncedAt: new Date().toISOString(),
    source: 'gas',
    marketRegimeHistory: marketRegimeHistory,
    rightPool: rightPool,
    rightAlerts: rightAlerts,
    vcpFourWeek: vcpFourWeek,
    rule1Globals: rule1Globals,
    leftRule1: leftRule1,
    bottleneckItems: bottleneckData.bottleneckItems,
    bottleneckThemes: bottleneckData.bottleneckThemes,
    bottleneckRules: bottleneckData.bottleneckRules,
  };
}

function isPlaceholderSymbol_(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  return /範例|待填|\[|\]/.test(s);
}

function inferSourceEtf_(catalystTag, notes) {
  const combined = (String(catalystTag || '') + ' ' + String(notes || '')).toUpperCase();
  if (/\(GRID\)|\bGRID\b/.test(combined)) return 'GRID';
  if (/\(ITA\)|\bITA\b/.test(combined)) return 'ITA';
  if (/\(PAVE\)|\bPAVE\b/.test(combined)) return 'PAVE';
  if (/電網|配電|輸電/.test(combined)) return 'GRID';
  if (/航太|國防|軍工|衛星/.test(combined)) return 'ITA';
  if (/工業|自動化|基建|流體/.test(combined)) return 'PAVE';
  return 'OTHER';
}

function computeDaysSinceIso_(isoDate) {
  const clean = String(isoDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 0;
  const parts = clean.split('-');
  const startMs = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const todayStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const tParts = todayStr.split('-');
  const endMs = Date.UTC(Number(tParts[0]), Number(tParts[1]) - 1, Number(tParts[2]));
  if (!isFinite(startMs) || !isFinite(endMs) || endMs <= startMs) return 0;
  return Math.floor((endMs - startMs) / 86400000);
}

function findBottleneckListHeader_(rows) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const line = rows[i].map((c) => String(c || '')).join('|');
    if (line.indexOf('代號') >= 0 && line.indexOf('池別') >= 0) {
      return i;
    }
  }
  return 4; // 0-based Row 5
}

function parseBottleneckSheet_() {
  const empty = { bottleneckItems: [], bottleneckThemes: [], bottleneckRules: [] };
  try {
    const ss = SpreadsheetApp.openById(SHEET_BOTTLENECK_ID);
    const listSheet = ss.getSheetByName('雙池追蹤清單');
    const bottleneckItems = [];
    if (listSheet && listSheet.getLastRow() > 5) {
      const lastRow = listSheet.getLastRow();
      const lastCol = Math.max(listSheet.getLastColumn(), 21);
      const rows = listSheet.getRange(1, 1, lastRow, lastCol).getValues();
      const hdrIdx = findBottleneckListHeader_(rows);
      const hdr = rows[hdrIdx] || [];
      const cSym = findCol_(hdr, /代號|代碼/, 1);
      const cName = findCol_(hdr, /名稱/, 2);
      const cMkt = findCol_(hdr, /市場/, 3);
      const cTag = findCol_(hdr, /標籤|catalystTag/, 4);
      const cPool = findCol_(hdr, /池別/, 5);
      const cYoy = findCol_(hdr, /營收/, 6);
      const cOrd = findCol_(hdr, /訂單能見度/, 7);
      const cPrc = findCol_(hdr, /定價權/, 8);
      const cSwt = findCol_(hdr, /替代難度/, 9);
      const cCap = findCol_(hdr, /資本消耗/, 10);
      const cTot = findCol_(hdr, /總分/, 11);
      const cDate = findCol_(hdr, /加入Seed|加入日期/, 12);
      const cRs = findCol_(hdr, /RS相對強度/, 15);
      const cBbw = findCol_(hdr, /BBW百分位/, 16);
      const cVol = findCol_(hdr, /量比/, 17);
      const cState = findCol_(hdr, /技術狀態/, 18);
      const cRr = findCol_(hdr, /R:R/, 19);
      const cNote = findCol_(hdr, /備註/, 20);

      for (let i = hdrIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        const rawSym = String(r[cSym] || '').trim();
        if (isPlaceholderSymbol_(rawSym)) continue;
        const mktHint = String(r[cMkt] || '');
        const sym = normalizeSymbol_(rawSym, mktHint === 'TW' ? '台' : 'US');
        const market = mktHint.toUpperCase() === 'TW' || sym.endsWith('.TW') || sym.endsWith('.TWO') ? 'TW' : 'US';
        const poolRaw = String(r[cPool] || 'WATCH').trim().toUpperCase();
        const pool = poolRaw === 'ACTIVE' ? 'ACTIVE' : poolRaw === 'SEED' ? 'SEED' : 'WATCH';
        const sOrd = parseNumber_(r[cOrd]) || 0;
        const sPrc = parseNumber_(r[cPrc]) || 0;
        const sSwt = parseNumber_(r[cSwt]) || 0;
        const sCap = parseNumber_(r[cCap]) || 0;
        const total = parseNumber_(r[cTot]);
        const bottleneckScore = total !== null ? total : sOrd + sPrc + sSwt + sCap;
        const seedAddedDate = formatDateIso_(r[cDate]);
        const daysInSeed = seedAddedDate ? computeDaysSinceIso_(seedAddedDate) : 0;
        const isExpired90d = pool === 'SEED' && daysInSeed >= 90;
        const isApproaching90d = pool === 'SEED' && daysInSeed >= 75 && daysInSeed < 90;
        const status90dLabel = isExpired90d
          ? '⚠️滿90天檢討淘汰'
          : pool === 'ACTIVE'
          ? '現役觀察中'
          : isApproaching90d
          ? '⏳ 剩 ' + (90 - daysInSeed) + ' 天到期'
          : '正常追蹤';
        const catalystTag = String(r[cTag] || '');
        const notes = String(r[cNote] || '');

        bottleneckItems.push({
          symbol: sym,
          name: String(r[cName] || sym),
          market: market,
          catalystTag: catalystTag,
          sourceEtf: inferSourceEtf_(catalystTag, notes),
          pool: pool,
          revenueYoYText: String(r[cYoy] || '—'),
          scores: {
            orderVisibility: sOrd,
            pricingPower: sPrc,
            switchingCost: sSwt,
            capitalDiscipline: sCap,
          },
          bottleneckScore: bottleneckScore,
          seedAddedDate: seedAddedDate,
          daysInSeed: daysInSeed,
          status90dLabel: status90dLabel,
          isExpired90d: isExpired90d,
          isApproaching90d: isApproaching90d,
          isEventWhitelist: /事件驅動白名單|Event-Only/i.test(notes),
          sheetRsText: String(r[cRs] || '') || undefined,
          sheetBbwPctText: String(r[cBbw] || '') || undefined,
          sheetVolRatioText: String(r[cVol] || '') || undefined,
          sheetTechState: String(r[cState] || '') || undefined,
          sheetRrText: String(r[cRr] || '') || undefined,
          notes: notes,
        });
      }
    }

    const bottleneckThemes = [];
    const themeSheet = ss.getSheetByName('2027非老AI瓶頸雷達');
    if (themeSheet && themeSheet.getLastRow() > 4) {
      const tRows = themeSheet.getDataRange().getValues();
      const twHints = {
        1: '台股重電變壓器、配電盤、高壓線纜族群',
        2: '台股航太精密鍛件、軍工無人機、低軌衛星地面終端',
        3: '台股半導體特化氣體、光阻耗材、量測/檢測設備族群',
        4: '台股工業自動化機電、BESS 儲能整合與電力管理系統',
      };
      for (let i = 4; i < tRows.length; i++) {
        const r = tRows[i];
        const idNum = parseNumber_(r[1]);
        if (!idNum || !r[2]) continue;
        const tag = String(r[5] || '');
        bottleneckThemes.push({
          id: idNum,
          name: String(r[2] || ''),
          bottleneckNodes: String(r[3] || ''),
          keyIndicators: String(r[4] || ''),
          catalystTag: tag,
          relatedEtf: inferSourceEtf_(tag, String(r[2] || '')),
          twSupplyChainHint: twHints[idNum] || '台股相關高認證門檻供應鏈',
        });
      }
    }

    const bottleneckRules = [];
    const ruleSheet = ss.getSheetByName('雙池配置與停損規則');
    if (ruleSheet && ruleSheet.getLastRow() > 4) {
      const rRows = ruleSheet.getDataRange().getValues();
      for (let i = 4; i < rRows.length; i++) {
        const r = rRows[i];
        if (!r[1]) continue;
        bottleneckRules.push({
          poolName: String(r[1] || ''),
          criteria: String(r[2] || ''),
          singleStockCap: String(r[3] || ''),
          totalAllocation: String(r[4] || ''),
          entryRule: String(r[5] || ''),
          stopAndExitRule: String(r[6] || ''),
        });
      }
    }

    return {
      bottleneckItems: bottleneckItems,
      bottleneckThemes: bottleneckThemes,
      bottleneckRules: bottleneckRules,
    };
  } catch (err) {
    return empty;
  }
}

function fetchCandlesServerSide_(symbol, range, interval) {
  const rng = range || '2y';
  const itv = interval || '1d';
  const cache = CacheService.getScriptCache();
  const cacheKey = 'CANDLES_' + symbol + '_' + rng + '_' + itv;
  try {
    const hit = cache.get(cacheKey);
    if (hit) {
      const parsed = JSON.parse(hit);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    // ignore cache error
  }

  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  for (let h = 0; h < hosts.length; h++) {
    try {
      const url =
        'https://' +
        hosts[h] +
        '/v8/finance/chart/' +
        encodeURIComponent(symbol) +
        '?range=' +
        encodeURIComponent(rng) +
        '&interval=' +
        encodeURIComponent(itv);
      const resp = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      if (resp.getResponseCode() !== 200) continue;
      const json = JSON.parse(resp.getContentText());
      const res = json.chart && json.chart.result && json.chart.result[0];
      const ts = (res && res.timestamp) || [];
      const q = res && res.indicators && res.indicators.quote && res.indicators.quote[0];
      if (!ts.length || !q || !q.close) continue;

      const candles = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open && q.open[i];
        const hi = q.high && q.high[i];
        const lo = q.low && q.low[i];
        const c = q.close[i];
        if (o != null && hi != null && lo != null && c != null) {
          candles.push({
            time: Utilities.formatDate(new Date(ts[i] * 1000), 'Asia/Taipei', 'yyyy-MM-dd'),
            open: Number(o),
            high: Number(hi),
            low: Number(lo),
            close: Number(c),
            volume: Number(q.volume && q.volume[i] != null ? q.volume[i] : 0),
          });
        }
      }
      if (candles.length > 0) {
        try {
          const serialized = JSON.stringify(candles);
          if (serialized.length < 90000) {
            cache.put(cacheKey, serialized, 900);
          }
        } catch (e) {
          // ignore cache quota
        }
        return candles;
      }
    } catch (e) {
      // try next host
    }
  }
  return [];
}

function calcTrailingRet_(candles, lookback) {
  if (!candles || candles.length <= lookback) return null;
  const last = candles[candles.length - 1].close;
  const prev = candles[candles.length - 1 - lookback].close;
  if (!last || !prev || prev <= 0) return null;
  return ((last - prev) / prev) * 100;
}

function computePineAndRsForSymbol_(symbol, benchCandles) {
  const candles = fetchCandlesServerSide_(symbol, '2y', '1d');
  if (!candles || candles.length < 65) return null;

  const n = candles.length;
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const vols = candles.map((c) => c.volume || 0);

  const calcEma = function (arr, p) {
    const out = new Array(arr.length).fill(null);
    if (arr.length < p) return out;
    let sum = 0;
    for (let i = 0; i < p; i++) sum += arr[i];
    let e = sum / p;
    out[p - 1] = e;
    const k = 2 / (p + 1);
    for (let i = p; i < arr.length; i++) {
      e = arr[i] * k + e * (1 - k);
      out[i] = e;
    }
    return out;
  };

  const ema20 = calcEma(closes, 20);
  const ema50 = calcEma(closes, 50);
  const ema200 = calcEma(closes, 200);

  const bbw = new Array(n).fill(null);
  const bbUpper = new Array(n).fill(null);
  const bbBasis = new Array(n).fill(null);
  for (let i = 19; i < n; i++) {
    let s = 0;
    for (let j = i - 19; j <= i; j++) s += closes[j];
    const m = s / 20;
    let v = 0;
    for (let j = i - 19; j <= i; j++) v += (closes[j] - m) * (closes[j] - m);
    const sd = Math.sqrt(v / 20);
    bbBasis[i] = m;
    bbUpper[i] = m + 2 * sd;
    const lo = m - 2 * sd;
    bbw[i] = m > 0 ? (bbUpper[i] - lo) / m : 0;
  }

  const bbwNewLow = new Array(n).fill(false);
  let lastLockedBreakout = null;
  let lastBreakoutCond = false;
  for (let i = 0; i < n; i++) {
    if (i >= 60 && bbw[i] != null) {
      let minP = Infinity;
      for (let j = i - 60; j < i; j++) {
        if (bbw[j] != null && bbw[j] < minP) minP = bbw[j];
      }
      if (bbw[i] <= minP) bbwNewLow[i] = true;
    }

    let sqzActive = false;
    for (let j = Math.max(0, i - 9); j <= i; j++) {
      if (bbwNewLow[j]) { sqzActive = true; break; }
    }

    const tOk =
      ema20[i] != null &&
      ema50[i] != null &&
      ema200[i] != null &&
      closes[i] > ema20[i] &&
      ema20[i] > ema50[i] &&
      ema50[i] > ema200[i];

    let vOk = false;
    if (i >= 19) {
      let vSum = 0;
      for (let j = i - 19; j <= i; j++) vSum += vols[j];
      const vAvg = vSum / 20;
      vOk = vAvg > 0 && vols[i] > vAvg * 1.5;
    }

    const bo = Boolean(
      i > 0 &&
        sqzActive &&
        tOk &&
        vOk &&
        bbUpper[i] != null &&
        bbUpper[i - 1] != null &&
        closes[i] > bbUpper[i] &&
        closes[i - 1] <= bbUpper[i - 1]
    );

    if (i === n - 1) lastBreakoutCond = bo;

    if (bo) {
      let sLow = Infinity;
      let sHigh = -Infinity;
      for (let j = Math.max(0, i - 49); j <= i; j++) {
        if (lows[j] < sLow) sLow = lows[j];
        if (highs[j] > sHigh) sHigh = highs[j];
      }
      let low10 = Infinity;
      for (let j = Math.max(0, i - 9); j <= i; j++) if (lows[j] < low10) low10 = lows[j];
      const stopRef = Math.max(low10, bbBasis[i]);
      const fib1618 = sLow + Math.max(sHigh - sLow, 0.0001) * 1.618;
      lastLockedBreakout = {
        entry: closes[i],
        stopRef: stopRef,
        fib1618: fib1618,
      };
    }
  }

  const last = n - 1;
  let squeezeActive = false;
  for (let j = Math.max(0, last - 9); j <= last; j++) {
    if (bbwNewLow[j]) { squeezeActive = true; break; }
  }

  let volSum20 = 0;
  for (let j = last - 19; j <= last; j++) volSum20 += vols[j];
  const volAvg20 = volSum20 / 20;
  const volRatio20 = volAvg20 > 0 ? vols[last] / volAvg20 : 0;

  const emaTrendOk = Boolean(
    ema20[last] != null &&
      ema50[last] != null &&
      ema200[last] != null &&
      closes[last] > ema20[last] &&
      ema20[last] > ema50[last] &&
      ema50[last] > ema200[last]
  );
  const aboveEma50 = Boolean(ema50[last] != null && closes[last] > ema50[last]);

  let countBelow = 0;
  let validB = 0;
  for (let j = Math.max(0, last - 60); j < last; j++) {
    if (bbw[j] != null) {
      validB++;
      if (bbw[j] <= bbw[last]) countBelow++;
    }
  }
  const bbwPct = validB > 0 ? (countBelow * 100) / validB : null;

  let rr1618 = null;
  if (lastLockedBreakout && lastLockedBreakout.entry > lastLockedBreakout.stopRef && lastLockedBreakout.fib1618 > lastLockedBreakout.entry) {
    rr1618 = (lastLockedBreakout.fib1618 - lastLockedBreakout.entry) / (lastLockedBreakout.entry - lastLockedBreakout.stopRef);
  }

  const vcpMonitorState = lastBreakoutCond
    ? 'BREAKOUT'
    : squeezeActive && emaTrendOk
    ? 'SQUEEZE_READY'
    : emaTrendOk
    ? 'BULL_CONSOLIDATING'
    : 'TREND_NOT_READY';

  const stateLabel =
    vcpMonitorState === 'BREAKOUT'
      ? '突破觸發'
      : vcpMonitorState === 'SQUEEZE_READY'
      ? '擠壓待破'
      : vcpMonitorState === 'BULL_CONSOLIDATING'
      ? '多頭整理'
      : '趨勢未齊';

  let washoutReclaim = false;
  if (last >= 25) {
    let prior20Low = Infinity;
    for (let j = last - 25; j < last - 5; j++) {
      if (lows[j] < prior20Low) prior20Low = lows[j];
    }
    let brokeBelow = false;
    for (let j = last - 5; j <= last; j++) {
      if (lows[j] < prior20Low) { brokeBelow = true; break; }
    }
    if (brokeBelow && closes[last] > prior20Low) {
      washoutReclaim = true;
    }
  }

  const sheetStateLabel =
    vcpMonitorState === 'BREAKOUT'
      ? '突破觸發'
      : vcpMonitorState === 'SQUEEZE_READY'
      ? '擠壓待破'
      : vcpMonitorState === 'BULL_CONSOLIDATING'
      ? '多頭整理'
      : washoutReclaim
      ? '破底翻'
      : '';

  const ret20 = calcTrailingRet_(candles, 20);
  const ret60 = calcTrailingRet_(candles, 60);
  const bench20 = calcTrailingRet_(benchCandles, 20);
  const bench60 = calcTrailingRet_(benchCandles, 60);
  const rs20 = ret20 != null && bench20 != null ? ret20 - bench20 : null;
  const rs60 = ret60 != null && bench60 != null ? ret60 - bench60 : null;
  const fmtSigned = (v) => (v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%');

  const prevClose = candles[last - 1].close;
  const changePct = prevClose > 0 ? ((closes[last] - prevClose) / prevClose) * 100 : 0;

  return {
    price: closes[last],
    changePct: changePct,
    ret20Pct: ret20,
    ret60Pct: ret60,
    rs20VsSpy: rs20,
    rs60VsSpy: rs60,
    rsText: rs20 == null && rs60 == null ? '—' : '20D ' + fmtSigned(rs20) + ' / 60D ' + fmtSigned(rs60),
    emaTrendOk: emaTrendOk,
    aboveEma50: aboveEma50,
    bbwPct: bbwPct,
    bbwNewLow: bbwNewLow[last],
    squeezeActive: squeezeActive,
    volRatio20: volRatio20,
    pineBreakoutCond: lastBreakoutCond,
    vcpMonitorState: vcpMonitorState,
    stateLabel: stateLabel,
    sheetStateLabel: sheetStateLabel,
    rr1618: rr1618,
  };
}

function evaluateIndustryEtfRadarServerSide_(forceRefresh) {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'INDUSTRY_RADAR_V1';
  if (!forceRefresh) {
    try {
      const hit = cache.get(cacheKey);
      if (hit) {
        const parsed = JSON.parse(hit);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      // ignore
    }
  }

  const spyCandles = fetchCandlesServerSide_('SPY', '2y', '1d');
  const results = [];
  for (let i = 0; i < NON_AI_ETF_CONFIGS_.length; i++) {
    const cfg = NON_AI_ETF_CONFIGS_[i];
    const m = computePineAndRsForSymbol_(cfg.symbol, spyCandles);
    if (!m) continue;

    let status = 'WEAK';
    let statusLabel = '⚪ 動能偏弱';
    let actionHint = '跌破 50EMA 或落後大盤，暫不主動加碼此賽道';
    if (m.pineBreakoutCond || (m.emaTrendOk && ((m.rs20VsSpy != null && m.rs20VsSpy > 0) || (m.rs60VsSpy != null && m.rs60VsSpy > 0)))) {
      status = 'LEADING';
      statusLabel = m.pineBreakoutCond ? '🟢 突破領漲' : '🟢 強勢領漲';
      actionHint = m.pineBreakoutCond
        ? 'ETF 觸發 BBW 放量突破，優先檢視現役主池與台股對應供應鏈'
        : '多頭排列且跑贏 SPY，資金正流入此非老 AI 賽道';
    } else if ((m.emaTrendOk || m.aboveEma50) && (m.squeezeActive || (m.bbwPct != null && m.bbwPct <= 20))) {
      status = 'SQUEEZE';
      statusLabel = '🔵 擠壓蓄勢';
      actionHint = '波動率壓縮待變盤，留意中段班權重上調與成分股突破';
    } else if (m.aboveEma50) {
      status = 'NEUTRAL';
      statusLabel = '🟡 區間整理';
      actionHint = '守穩 50EMA 之上整理，維持追蹤現役主池個股結構';
    }

    results.push({
      symbol: cfg.symbol,
      name: cfg.name,
      trackLabel: cfg.trackLabel,
      price: m.price,
      changePct: m.changePct,
      ret20Pct: m.ret20Pct,
      ret60Pct: m.ret60Pct,
      rs20VsSpy: m.rs20VsSpy,
      rs60VsSpy: m.rs60VsSpy,
      emaTrendOk: m.emaTrendOk,
      aboveEma50: m.aboveEma50,
      bbwPct: m.bbwPct,
      squeezeActive: m.squeezeActive,
      volRatio20: m.volRatio20,
      pineBreakoutCond: m.pineBreakoutCond,
      vcpMonitorState: m.vcpMonitorState,
      status: status,
      statusLabel: statusLabel,
      actionHint: actionHint,
      twMappingHint: cfg.twMappingHint,
      coreHoldings: cfg.coreHoldings,
      updatedAt: new Date().toISOString(),
    });
  }

  if (results.length > 0) {
    try {
      cache.put(cacheKey, JSON.stringify(results), 900);
    } catch (e) {
      // ignore
    }
  }
  return results;
}

function updateBottleneckSheetTechnicals_() {
  const ss = SpreadsheetApp.openById(SHEET_BOTTLENECK_ID);
  const sheet = ss.getSheetByName('雙池追蹤清單');
  if (!sheet || sheet.getLastRow() <= 5) {
    return { updatedCount: 0, updatedAt: new Date().toISOString() };
  }
  const lastRow = sheet.getLastRow();
  const lastCol = Math.max(sheet.getLastColumn(), 21);
  const rows = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const hdrIdx = findBottleneckListHeader_(rows);
  const hdr = rows[hdrIdx] || [];
  const cSym = findCol_(hdr, /代號|代碼/, 1);
  const cMkt = findCol_(hdr, /市場/, 3);
  const cRs = findCol_(hdr, /RS相對強度/, -1);
  const cBbw = findCol_(hdr, /BBW百分位/, -1);
  const cVol = findCol_(hdr, /量比/, -1);
  const cState = findCol_(hdr, /技術狀態/, -1);
  const cRr = findCol_(hdr, /R:R/, -1);

  if (cRs < 15 || cBbw < 15 || cVol < 15 || cState < 15 || cRr < 15) {
    throw new Error('試算表 P～T 欄位位置不符，已中止寫回以保護公式');
  }

  const spyCandles = fetchCandlesServerSide_('SPY', '2y', '1d');
  let twBenchCandles = null;
  let updatedCount = 0;

  for (let i = hdrIdx + 1; i < rows.length; i++) {
    const rawSym = String(rows[i][cSym] || '').trim();
    if (isPlaceholderSymbol_(rawSym)) continue;
    const mktHint = String(rows[i][cMkt] || '');
    const sym = normalizeSymbol_(rawSym, mktHint === 'TW' ? '台' : 'US');
    const isTw = mktHint.toUpperCase() === 'TW' || sym.endsWith('.TW') || sym.endsWith('.TWO');
    if (isTw && twBenchCandles === null) {
      twBenchCandles = fetchCandlesServerSide_('0050.TW', '2y', '1d');
    }
    const bench = isTw && twBenchCandles && twBenchCandles.length > 0 ? twBenchCandles : spyCandles;
    const m = computePineAndRsForSymbol_(sym, bench);
    if (!m) continue;

    const rowNum = i + 1;
    sheet.getRange(rowNum, cRs + 1).setValue(m.rsText);
    sheet.getRange(rowNum, cBbw + 1).setValue(m.bbwPct != null ? m.bbwPct.toFixed(1) + '%' : '—');
    sheet.getRange(rowNum, cVol + 1).setValue(m.volRatio20 != null ? m.volRatio20.toFixed(2) + 'x' : '—');

    const stateCell = sheet.getRange(rowNum, cState + 1);
    const dv = stateCell.getDataValidation();
    let allowedList = [];
    if (dv && dv.getCriteriaType() === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
      allowedList = dv.getCriteriaValues()[0] || [];
    }
    if (m.sheetStateLabel && (allowedList.length === 0 || allowedList.indexOf(m.sheetStateLabel) >= 0)) {
      stateCell.setValue(m.sheetStateLabel);
    } else {
      stateCell.clearContent();
    }

    sheet.getRange(rowNum, cRr + 1).setValue(m.rr1618 != null ? '1 : ' + m.rr1618.toFixed(2) : '尚未突破');
    updatedCount++;
  }

  SpreadsheetApp.flush();
  return { updatedCount: updatedCount, updatedAt: new Date().toISOString() };
}

// ---------- Server-side Quote Fetcher (Yahoo v8) ----------

function fetchQuotesServerSide_(symbols) {
  const out = {};
  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i];
    try {
      const url =
        'https://query1.finance.yahoo.com/v8/finance/chart/' +
        encodeURIComponent(sym) +
        '?range=5d&interval=1d';
      const resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) continue;
      const json = JSON.parse(resp.getContentText());
      const meta = json.chart && json.chart.result && json.chart.result[0] && json.chart.result[0].meta;
      if (!meta || !meta.regularMarketPrice) continue;
      const price = Number(meta.regularMarketPrice);
      const prev = Number(meta.chartPreviousClose || meta.previousClose || price);
      const changePct = prev > 0 ? ((price - prev) / prev) * 100 : 0;
      out[sym] = {
        symbol: sym,
        price: price,
        prevClose: prev,
        changePct: changePct,
        updatedAt: new Date().toISOString(),
        source: 'gas',
      };
    } catch (e) {
      // ignore per-symbol error
    }
  }
  return out;
}

// ---------- Gmail & Optional Telegram Push ----------

function wrapEmailHtml_(title, bodyHtml) {
  return (
    '<div style="background:#F6F5F1;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,\'Noto Sans TC\',sans-serif;color:#111827;">' +
    '<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E2DA;border-radius:14px;overflow:hidden;">' +
    '<div style="background:#1E3A5F;color:#FFFFFF;padding:16px 20px;">' +
    '<div style="font-size:16px;font-weight:700;">' +
    title +
    '</div>' +
    '<div style="font-size:12px;opacity:0.85;margin-top:2px;">DualTrack Desk · VCP × Rule #1 &amp; 4M</div>' +
    '</div>' +
    '<div style="padding:20px;font-size:14px;line-height:1.65;">' +
    bodyHtml +
    '</div></div></div>'
  );
}

function sendGmailMessage_(subject, bodyHtml) {
  const cfg = getConfig_();
  if (!cfg.alertEmail) return;
  MailApp.sendEmail({
    to: cfg.alertEmail,
    subject: subject,
    htmlBody: wrapEmailHtml_(subject, bodyHtml),
  });
}

function sendTelegramMessage_(htmlText) {
  const cfg = getConfig_();
  if (!cfg.tgBotToken || !cfg.tgChatId) return;
  const url = 'https://api.telegram.org/bot' + cfg.tgBotToken + '/sendMessage';
  UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      chat_id: cfg.tgChatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    muteHttpExceptions: true,
  });
}

function dispatchAlert_(subject, bodyHtml) {
  sendGmailMessage_(subject, bodyHtml);
  const cfg = getConfig_();
  if (cfg.tgBotToken && cfg.tgChatId) {
    sendTelegramMessage_('<b>' + subject + '</b>\n\n' + bodyHtml.replace(/<[^>]+>/g, ''));
  }
}

function evaluateSignalsServerSide_(snapshot, quotes) {
  const regime = snapshot.marketRegimeHistory[0];
  const isRed = regime && regime.light === 'RED';
  const g = snapshot.rule1Globals;
  const alerts = { p0: [], p1: [], p2: [], p4: [] };

  snapshot.rightAlerts.forEach(function (a) {
    const price = (quotes[a.symbol] && quotes[a.symbol].price) || a.snapshotPrice;
    if (price <= a.stopLossPrice * 1.02) {
      alerts.p0.push({ symbol: a.symbol, name: a.name, price: price, msg: '觸及/瀕臨停損 ' + a.stopLossPrice });
    } else if (price > a.maxChasePrice) {
      alerts.p4.push({ symbol: a.symbol, name: a.name, price: price, msg: '超過 Pivot +5% 上限 (' + a.maxChasePrice + ')' });
    } else if (a.hasWarning || !a.earningsCleared) {
      alerts.p4.push({ symbol: a.symbol, name: a.name, price: price, msg: a.warningReason || '爆量/財報風險警示' });
    } else if (price >= a.pivotPrice * 0.98) {
      const capTag = isRed ? ' [🔴紅燈限倉 ' + regime.exposureCapMin + '%-' + regime.exposureCapMax + '%]' : '';
      alerts.p2.push({ symbol: a.symbol, name: a.name, price: price, msg: 'Pivot ' + a.pivotPrice + capTag });
    }
  });

  snapshot.leftRule1.forEach(function (l) {
    const price = (quotes[l.symbol] && quotes[l.symbol].price) || l.snapshotPrice;
    const fEps = l.normalizedEps * Math.pow(1 + l.cagr5Y, g.years);
    const sticker = (fEps * l.fairPe) / Math.pow(1 + g.marr, g.years);
    const mos = sticker * g.mosDiscount;
    const ai70 = sticker * g.aiDiscount;

    if (l.isRedFlag) {
      alerts.p4.push({ symbol: l.symbol, name: l.name, price: price, msg: '4M 紅旗強制觀望（禁止買進）' });
    } else if (price <= mos) {
      alerts.p1.push({ symbol: l.symbol, name: l.name, price: price, msg: '達 5 折 MOS (' + mos.toFixed(2) + ')' });
    } else if (price <= ai70) {
      alerts.p1.push({ symbol: l.symbol, name: l.name, price: price, msg: '達 7 折 AI (' + ai70.toFixed(2) + ')' });
    }
  });

  return alerts;
}

function evaluatePineVcpAlertsServerSide_(alerts) {
  const out = { pineBreakouts: [], pineSqueezes: [] };
  for (let idx = 0; idx < alerts.length; idx++) {
    const a = alerts[idx];
    try {
      const url =
        'https://query1.finance.yahoo.com/v8/finance/chart/' +
        encodeURIComponent(a.symbol) +
        '?range=2y&interval=1d';
      const resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) continue;
      const json = JSON.parse(resp.getContentText());
      const res = json.chart && json.chart.result && json.chart.result[0];
      const q = res && res.indicators && res.indicators.quote && res.indicators.quote[0];
      if (!q || !q.close || q.close.length < 210) continue;

      const closes = [];
      const highs = [];
      const lows = [];
      const vols = [];
      for (let i = 0; i < q.close.length; i++) {
        if (q.close[i] != null && q.high[i] != null && q.low[i] != null) {
          closes.push(Number(q.close[i]));
          highs.push(Number(q.high[i]));
          lows.push(Number(q.low[i]));
          vols.push(Number(q.volume && q.volume[i] != null ? q.volume[i] : 0));
        }
      }
      const n = closes.length;
      if (n < 210) continue;

      const calcEma = function (arr, p) {
        const resEma = new Array(arr.length).fill(null);
        let sum = 0;
        for (let i = 0; i < p; i++) sum += arr[i];
        let e = sum / p;
        resEma[p - 1] = e;
        const k = 2 / (p + 1);
        for (let i = p; i < arr.length; i++) {
          e = arr[i] * k + e * (1 - k);
          resEma[i] = e;
        }
        return resEma;
      };

      const ema20 = calcEma(closes, 20);
      const ema50 = calcEma(closes, 50);
      const ema200 = calcEma(closes, 200);

      const bbw = new Array(n).fill(null);
      const bbUpper = new Array(n).fill(null);
      const bbBasis = new Array(n).fill(null);
      for (let i = 19; i < n; i++) {
        let s = 0;
        for (let j = i - 19; j <= i; j++) s += closes[j];
        const m = s / 20;
        let v = 0;
        for (let j = i - 19; j <= i; j++) v += (closes[j] - m) * (closes[j] - m);
        const sd = Math.sqrt(v / 20);
        bbBasis[i] = m;
        bbUpper[i] = m + 2 * sd;
        const lo = m - 2 * sd;
        bbw[i] = m > 0 ? (bbUpper[i] - lo) / m : 0;
      }

      const bbwNewLow = new Array(n).fill(false);
      for (let i = 60; i < n; i++) {
        if (bbw[i] == null) continue;
        let minP = Infinity;
        for (let j = i - 60; j < i; j++) {
          if (bbw[j] != null && bbw[j] < minP) minP = bbw[j];
        }
        if (bbw[i] <= minP) bbwNewLow[i] = true;
      }

      const last = n - 1;
      let squeezeActive = false;
      for (let j = last - 9; j <= last; j++) {
        if (j >= 0 && bbwNewLow[j]) { squeezeActive = true; break; }
      }

      let volSum20 = 0;
      for (let j = last - 19; j <= last; j++) volSum20 += vols[j];
      const volAvg20 = volSum20 / 20;
      const volRatio = volAvg20 > 0 ? vols[last] / volAvg20 : 0;
      const volOk = vols[last] > volAvg20 * 1.5;

      const trendOk =
        closes[last] > ema20[last] &&
        ema20[last] > ema50[last] &&
        ema50[last] > ema200[last];

      let countBelow = 0;
      let validB = 0;
      for (let j = last - 60; j < last; j++) {
        if (bbw[j] != null) {
          validB++;
          if (bbw[j] <= bbw[last]) countBelow++;
        }
      }
      const bbwPct = validB > 0 ? (countBelow * 100) / validB : null;

      const breakoutCond =
        squeezeActive &&
        trendOk &&
        volOk &&
        closes[last] > bbUpper[last] &&
        closes[last - 1] <= bbUpper[last - 1];

      if (breakoutCond) {
        let sLow = Infinity;
        let sHigh = -Infinity;
        for (let j = last - 49; j <= last; j++) {
          if (lows[j] < sLow) sLow = lows[j];
          if (highs[j] > sHigh) sHigh = highs[j];
        }
        let low10 = Infinity;
        for (let j = last - 9; j <= last; j++) if (lows[j] < low10) low10 = lows[j];
        const stopRef = Math.max(low10, bbBasis[last]);
        const fib1618 = sLow + Math.max(sHigh - sLow, 0.0001) * 1.618;
        const rr = closes[last] > stopRef && fib1618 > closes[last]
          ? ((fib1618 - closes[last]) / (closes[last] - stopRef)).toFixed(2)
          : '-';
        out.pineBreakouts.push({
          symbol: a.symbol,
          name: a.name,
          price: closes[last],
          msg: 'BBW百分位 ' + (bbwPct != null ? bbwPct.toFixed(1) + '%' : '-') + '｜量比 ' + volRatio.toFixed(2) + 'x｜Fib1.618 R:R 1:' + rr,
        });
      } else if (bbwNewLow[last] && trendOk) {
        out.pineSqueezes.push({
          symbol: a.symbol,
          name: a.name,
          price: closes[last],
          msg: '多頭排列且 BBW 創 60 日新低擠壓（百分位 ' + (bbwPct != null ? bbwPct.toFixed(1) + '%' : '-') + '）',
        });
      }
    } catch (e) {
      // ignore per-symbol chart error
    }
  }
  return out;
}

function checkIntradayAlerts() {
  const now = new Date();
  const hhmm = Number(Utilities.formatDate(now, 'Asia/Taipei', 'HHmm'));
  const day = Number(Utilities.formatDate(now, 'Asia/Taipei', 'u')); // 1=Mon..7=Sun

  const isTwHours = day >= 1 && day <= 5 && hhmm >= 900 && hhmm <= 1335;
  const isUsHours = ((day >= 1 && day <= 5 && hhmm >= 2130) || (day >= 2 && day <= 6 && hhmm <= 500));
  if (!isTwHours && !isUsHours) return;

  const snapshot = buildSnapshot_();
  const cfg = getConfig_();
  const syms = [];
  snapshot.rightAlerts.forEach((a) => {
    if ((isTwHours && a.market === 'TW') || (isUsHours && a.market === 'US')) syms.push(a.symbol);
  });
  snapshot.leftRule1.forEach((l) => {
    if (((isTwHours && l.market === 'TW') || (isUsHours && l.market === 'US')) && syms.indexOf(l.symbol) < 0) {
      syms.push(l.symbol);
    }
  });

  const quotes = fetchQuotesServerSide_(syms);
  const res = evaluateSignalsServerSide_(snapshot, quotes);

  const props = PropertiesService.getScriptProperties();
  const todayKey = 'ALERT_SENT_' + Utilities.formatDate(now, 'Asia/Taipei', 'yyyy-MM-dd');
  const sent = JSON.parse(props.getProperty(todayKey) || '{}');

  const lines = [];
  const pushItems = function (bucket, arr, icon) {
    arr.forEach(function (item) {
      const k = bucket + ':' + item.symbol;
      if (sent[k]) return;
      sent[k] = true;
      lines.push(
        icon +
          ' <a href="' +
          cfg.warRoomUrl +
          '?symbol=' +
          encodeURIComponent(item.symbol) +
          '"><b>' +
          item.symbol +
          ' ' +
          item.name +
          '</b></a> 現價 ' +
          item.price.toFixed(2) +
          '｜' +
          item.msg
      );
    });
  };

  pushItems('P0', res.p0, '🚨');
  pushItems('P1', res.p1, '🎯');
  pushItems('P2', res.p2, '🚀');

  const pineRes = evaluatePineVcpAlertsServerSide_(
    snapshot.rightAlerts.filter((a) => (isTwHours && a.market === 'TW') || (isUsHours && a.market === 'US'))
  );
  pushItems('PINE_BO', pineRes.pineBreakouts, '🔥 VCP BBW 放量突破');
  pushItems('PINE_SQZ', pineRes.pineSqueezes, '💎 BBW 創低擠壓');

  // Active Bottleneck Pool ONLY (score >= 6); SEED stays silent on intraday breakouts
  const existingAlertSyms = {};
  snapshot.rightAlerts.forEach((a) => { existingAlertSyms[a.symbol] = true; });
  const activeBnTargets = (snapshot.bottleneckItems || []).filter(
    (b) =>
      b.pool === 'ACTIVE' &&
      b.bottleneckScore >= 6 &&
      !existingAlertSyms[b.symbol] &&
      ((isTwHours && b.market === 'TW') || (isUsHours && b.market === 'US'))
  );
  if (activeBnTargets.length > 0) {
    const bnPineRes = evaluatePineVcpAlertsServerSide_(activeBnTargets);
    pushItems('BN_BO', bnPineRes.pineBreakouts, '🔥 [瓶頸 ACTIVE] VCP BBW 放量突破');
    pushItems('BN_SQZ', bnPineRes.pineSqueezes, '💎 [瓶頸 ACTIVE] BBW 創低擠壓');
  }

  // Non-AI Industry ETF Radar alerts during US hours
  if (isUsHours) {
    const etfs = evaluateIndustryEtfRadarServerSide_(true);
    etfs.forEach(function (e) {
      if (e.pineBreakoutCond) {
        const k = 'ETF_BO:' + e.symbol;
        if (!sent[k]) {
          sent[k] = true;
          lines.push('🧭 <b>[非老 AI 產業突破] ' + e.symbol + ' ' + e.trackLabel + '</b> 現價 ' + e.price.toFixed(2) + '｜' + e.actionHint);
        }
      } else if (e.squeezeActive && e.emaTrendOk && e.rs20VsSpy != null && e.rs20VsSpy > 0) {
        const k = 'ETF_SQZ:' + e.symbol;
        if (!sent[k]) {
          sent[k] = true;
          lines.push('🧭 <b>[非老 AI 產業擠壓領漲] ' + e.symbol + ' ' + e.trackLabel + '</b> 現價 ' + e.price.toFixed(2) + '｜20D RS +' + e.rs20VsSpy.toFixed(1) + '%');
        }
      }
    });
  }

  if (lines.length > 0) {
    const bodyHtml = '<ul><li>' + lines.join('</li><li>') + '</li></ul>';
    dispatchAlert_('⚡ 雙軌戰情室｜盤中即時觸價急件', bodyHtml);
    props.setProperty(todayKey, JSON.stringify(sent));
  }
}

function sendDailyBriefing_(label) {
  const snapshot = buildSnapshot_();
  const cfg = getConfig_();
  const regime = snapshot.marketRegimeHistory[0];
  const allSyms = snapshot.rightAlerts.map((a) => a.symbol).concat(snapshot.leftRule1.map((l) => l.symbol));
  const quotes = fetchQuotesServerSide_(allSyms.filter((v, i, a) => a.indexOf(v) === i));
  const res = evaluateSignalsServerSide_(snapshot, quotes);
  const pineRes = evaluatePineVcpAlertsServerSide_(snapshot.rightAlerts);

  const existingAlertSyms = {};
  snapshot.rightAlerts.forEach((a) => { existingAlertSyms[a.symbol] = true; });
  const activeBnItems = (snapshot.bottleneckItems || []).filter(
    (b) => b.pool === 'ACTIVE' && b.bottleneckScore >= 6 && !existingAlertSyms[b.symbol]
  );
  if (activeBnItems.length > 0) {
    const bnPine = evaluatePineVcpAlertsServerSide_(activeBnItems);
    bnPine.pineBreakouts.forEach((x) => {
      x.msg = '[瓶頸 ACTIVE] ' + x.msg;
      pineRes.pineBreakouts.push(x);
    });
    bnPine.pineSqueezes.forEach((x) => {
      x.msg = '[瓶頸 ACTIVE] ' + x.msg;
      pineRes.pineSqueezes.push(x);
    });
  }

  const etfRadar = evaluateIndustryEtfRadarServerSide_(false);
  const expiredSeeds = (snapshot.bottleneckItems || []).filter((b) => b.pool === 'SEED' && b.daysInSeed >= 90);
  const approachingSeeds = (snapshot.bottleneckItems || []).filter((b) => b.pool === 'SEED' && b.daysInSeed >= 75 && b.daysInSeed < 90);

  const etfHtml =
    etfRadar.length === 0
      ? '<p style="color:#57534E;margin:4px 0;">（暫無 ETF 資料）</p>'
      : '<ul style="margin:6px 0;padding-left:18px;">' +
        etfRadar
          .map(
            (e) =>
              '<li><b>' +
              e.symbol +
              '</b>（' +
              e.trackLabel +
              '）：' +
              e.statusLabel +
              '｜20D RS ' +
              (e.rs20VsSpy != null ? (e.rs20VsSpy >= 0 ? '+' : '') + e.rs20VsSpy.toFixed(1) + '%' : '—') +
              '｜BBW ' +
              (e.bbwPct != null ? e.bbwPct.toFixed(1) + '%' : '—') +
              '</li>'
          )
          .join('') +
        '</ul>';

  const seed90Html =
    expiredSeeds.length === 0 && approachingSeeds.length === 0
      ? '<p style="color:#57534E;margin:4px 0;">（目前無滿 90 天待淘汰之 SEED 標的）</p>'
      : '<ul style="margin:6px 0;padding-left:18px;">' +
        expiredSeeds
          .map(
            (s) =>
              '<li style="color:#C81E1E;font-weight:700;">⚠️ ' +
              s.symbol +
              ' ' +
              s.name +
              '｜已追蹤 ' +
              s.daysInSeed +
              ' 天（滿 90 天時間停損檢討淘汰）</li>'
          )
          .join('') +
        approachingSeeds
          .map(
            (s) =>
              '<li style="color:#B45309;">⏳ ' +
              s.symbol +
              ' ' +
              s.name +
              '｜已追蹤 ' +
              s.daysInSeed +
              ' / 90 天（即將到期）</li>'
          )
          .join('') +
        '</ul>';

  const fmt = (arr) =>
    arr.length === 0
      ? '<p style="color:#57534E;margin:4px 0;">（無）</p>'
      : '<ul style="margin:6px 0;padding-left:18px;">' +
        arr
          .map(
            (x) =>
              '<li><a href="' +
              cfg.warRoomUrl +
              '?symbol=' +
              encodeURIComponent(x.symbol) +
              '" style="color:#1E3A5F;font-weight:700;">' +
              x.symbol +
              ' ' +
              x.name +
              '</a>（現價 ' +
              x.price.toFixed(2) +
              '）｜' +
              x.msg +
              '</li>'
          )
          .join('') +
        '</ul>';

  const bodyHtml =
    '<p style="margin-top:0;"><b>大盤：</b>' +
    regime.lightLabel +
    '（建議上限 ' +
    regime.exposureCapMin +
    '%–' +
    regime.exposureCapMax +
    '%）<br/><b>融資維持率：</b>' +
    regime.twMarginRatioPct +
    '%</p>' +
    '<h3 style="color:#1E3A5F;margin:14px 0 4px;">🧭 非老 AI 產業風向（GRID / ITA / PAVE vs SPY）</h3>' +
    etfHtml +
    '<h3 style="color:#C81E1E;margin:14px 0 4px;">🚨 P0 停損警戒</h3>' +
    fmt(res.p0) +
    '<h3 style="color:#0F766E;margin:14px 0 4px;">🎯 P1 左側甜蜜買點</h3>' +
    fmt(res.p1) +
    '<h3 style="color:#1D4ED8;margin:14px 0 4px;">🚀 P2 右側突破射程</h3>' +
    fmt(res.p2) +
    '<h3 style="color:#B45309;margin:14px 0 4px;">🛑 P4 紀律攔截（禁止買進）</h3>' +
    fmt(res.p4) +
    '<h3 style="color:#1E3A5F;margin:14px 0 4px;">⚡ Pine v6 技術雷達（含瓶頸 ACTIVE 主池）</h3>' +
    fmt(pineRes.pineBreakouts) +
    '<h3 style="color:#0284C7;margin:14px 0 4px;">💎 Pine v6 BBW 創低擠壓 (多頭)</h3>' +
    fmt(pineRes.pineSqueezes) +
    '<h3 style="color:#B45309;margin:14px 0 4px;">⏰ 瓶頸種子池 90 天時間停損檢討</h3>' +
    seed90Html +
    '<p style="margin-top:16px;"><a href="' +
    cfg.warRoomUrl +
    '" style="display:inline-block;padding:10px 16px;background:#1E3A5F;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">開啟完整戰情室</a></p>';

  dispatchAlert_('📊 雙軌戰情室｜' + label, bodyHtml);
}

function sendDailyBriefingTW() {
  sendDailyBriefing_('台股收盤戰報');
}

function sendDailyBriefingUS() {
  try {
    updateBottleneckSheetTechnicals_();
  } catch (e) {
    // ignore sheet write-back error so briefing still sends
  }
  sendDailyBriefing_('美股收盤戰報');
}

function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkIntradayAlerts').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('sendDailyBriefingTW').timeBased().atHour(14).everyDays(1).inTimezone('Asia/Taipei').create();
  ScriptApp.newTrigger('sendDailyBriefingUS').timeBased().atHour(6).everyDays(1).inTimezone('Asia/Taipei').create();
}
