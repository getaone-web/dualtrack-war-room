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

  return {
    syncedAt: new Date().toISOString(),
    source: 'gas',
    marketRegimeHistory: marketRegimeHistory,
    rightPool: rightPool,
    rightAlerts: rightAlerts,
    vcpFourWeek: vcpFourWeek,
    rule1Globals: rule1Globals,
    leftRule1: leftRule1,
  };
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
    '<h3 style="color:#C81E1E;margin:14px 0 4px;">🚨 P0 停損警戒</h3>' +
    fmt(res.p0) +
    '<h3 style="color:#0F766E;margin:14px 0 4px;">🎯 P1 左側甜蜜買點</h3>' +
    fmt(res.p1) +
    '<h3 style="color:#1D4ED8;margin:14px 0 4px;">🚀 P2 右側突破射程</h3>' +
    fmt(res.p2) +
    '<h3 style="color:#B45309;margin:14px 0 4px;">🛑 P4 紀律攔截（禁止買進）</h3>' +
    fmt(res.p4) +
    '<h3 style="color:#1E3A5F;margin:14px 0 4px;">⚡ Pine v6 技術雷達（VCP BBW 放量突破）</h3>' +
    fmt(pineRes.pineBreakouts) +
    '<h3 style="color:#0284C7;margin:14px 0 4px;">💎 Pine v6 BBW 創低擠壓 (多頭)</h3>' +
    fmt(pineRes.pineSqueezes) +
    '<p style="margin-top:16px;"><a href="' +
    cfg.warRoomUrl +
    '" style="display:inline-block;padding:10px 16px;background:#1E3A5F;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">開啟完整戰情室</a></p>';

  dispatchAlert_('📊 雙軌戰情室｜' + label, bodyHtml);
}

function sendDailyBriefingTW() {
  sendDailyBriefing_('台股收盤戰報');
}

function sendDailyBriefingUS() {
  sendDailyBriefing_('美股收盤戰報');
}

function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkIntradayAlerts').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('sendDailyBriefingTW').timeBased().atHour(14).everyDays(1).inTimezone('Asia/Taipei').create();
  ScriptApp.newTrigger('sendDailyBriefingUS').timeBased().atHour(6).everyDays(1).inTimezone('Asia/Taipei').create();
}
