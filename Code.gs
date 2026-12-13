/**
 * Combined PV + Sky Camera Monitoring API
 *
 * Configure Script Properties:
 *   PV_SHEET_ID       = spreadsheet ID containing ESP8266/PV data
 *   PV_SHEET_TAB      = worksheet tab name for PV data
 *   SKY_SHEET_ID      = spreadsheet ID containing SkyImage data
 *   SKY_SHEET_TAB     = worksheet tab name for SkyImage data
 *
 * Deploy as Web app, execute as Me. Public access makes returned data public.
 */

const API_MAX_LIMIT = 5000;

function doGet(e) {
  const params = (e && e.parameter) || {};
  try {
    const action = String(params.action || 'latest').toLowerCase();
    let result;
    if (action === 'latest') result = getLatestCombined_(params);
    else if (action === 'history') result = getHistory_(params, 'pv');
    else if (action === 'skyhistory') result = getHistory_(params, 'sky');
    else result = { error: 'Unsupported action. Use latest, history, or skyHistory.' };
    return output_(result, params.callback);
  } catch (err) {
    return output_({ error: String(err && err.message ? err.message : err) }, params.callback);
  }
}

function getConfig_(kind) {
  const p = PropertiesService.getScriptProperties();
  const prefix = kind === 'sky' ? 'SKY' : 'PV';
  const id = p.getProperty(prefix + '_SHEET_ID');
  const tab = p.getProperty(prefix + '_SHEET_TAB') || (kind === 'sky' ? 'SkyImages_info' : 'Sheet1');
  if (!id) throw new Error('Missing ' + prefix + '_SHEET_ID in Apps Script Script Properties.');
  const ss = SpreadsheetApp.openById(id);
  const sheet = ss.getSheetByName(tab);
  if (!sheet) throw new Error(prefix + ' sheet tab not found: ' + tab);
  return sheet;
}

function getHeadersAndRecords_(kind) {
  const sheet = getConfig_(kind);
  const values = sheet.getDataRange().getValues();
  if (!values.length) return { headers: [], records: [] };
  const headers = values[0].map(h => String(h).trim());
  const records = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (!row.some(v => v !== '' && v !== null)) continue;
    const obj = {};
    headers.forEach((h, i) => {
      const v = row[i];
      obj[h] = v instanceof Date ? v.toISOString() : v;
    });

    const timeHeader = kind === 'sky' ? 'Date time' : 'ESP8266sent DATE+TIME';
    const receivedHeader = kind === 'sky' ? null : 'GSHEET DATE+TIME';
    const time = parseDateForSheet_(row[headers.indexOf(timeHeader)], kind);
    const received = receivedHeader && headers.indexOf(receivedHeader) >= 0
      ? parseDateForSheet_(row[headers.indexOf(receivedHeader)], 'pvReceived')
      : null;

    obj._timeMs = time ? time.getTime() : null;
    obj._timeISO = time ? time.toISOString() : null;
    obj._receivedISO = received ? received.toISOString() : null;
    obj._row = r + 1;
    records.push(obj);
  }
  return { headers, records };
}

/**
 * PV sample's GSHEET DATE+TIME uses M/D/YYYY.
 * PV ESP8266 timestamp uses ISO YYYY-MM-DD HH:mm:ss.
 * SkyImage Date time uses D/M/YYYY HH:mm:ss (e.g. 26/11/2026).
 */
function parseDateForSheet_(value, kind) {
  if (value instanceof Date && !isNaN(value.getTime())) return value;
  if (value === '' || value === null || value === undefined) return null;
  const s = String(value).trim();
  let m, d;

  if (kind === 'sky') {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      // SkyImage sample is DD/MM/YYYY.
      d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]),
                   Number(m[4]), Number(m[5]), Number(m[6] || 0));
      return isNaN(d.getTime()) ? null : d;
    }
  } else if (kind === 'pvReceived') {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      // Example PV received time: 11/26/2026 = MM/DD/YYYY.
      d = new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]),
                   Number(m[4]), Number(m[5]), Number(m[6] || 0));
      return isNaN(d.getTime()) ? null : d;
    }
  } else {
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
                   Number(m[4]), Number(m[5]), Number(m[6] || 0));
      return isNaN(d.getTime()) ? null : d;
    }
    // Also accept M/D/YYYY for the PV device timestamp if it appears as text.
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      d = new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]),
                   Number(m[4]), Number(m[5]), Number(m[6] || 0));
      return isNaN(d.getTime()) ? null : d;
    }
  }
  d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function getLatestCombined_(params) {
  const limit = clampInt_(params.limit, 300, 1, API_MAX_LIMIT);
  const pv = getHeadersAndRecords_('pv');
  const sky = getHeadersAndRecords_('sky');
  pv.records.sort((a, b) => (b._timeMs || 0) - (a._timeMs || 0));
  sky.records.sort((a, b) => (b._timeMs || 0) - (a._timeMs || 0));
  return {
    ok: true,
    action: 'latest',
    pvHeaders: pv.headers,
    skyHeaders: sky.headers,
    pvRecords: pv.records.slice(0, limit).map(cleanRecord_),
    skyRecords: sky.records.slice(0, Math.min(limit, 100)).map(cleanRecord_),
    serverTime: new Date().toISOString()
  };
}

function getHistory_(params, kind) {
  const start = params.start ? new Date(params.start) : null;
  const end = params.end ? new Date(params.end) : null;
  if (params.start && isNaN(start.getTime())) throw new Error('Invalid start date. Use ISO 8601.');
  if (params.end && isNaN(end.getTime())) throw new Error('Invalid end date. Use ISO 8601.');
  const limit = clampInt_(params.limit, 1000, 1, API_MAX_LIMIT);
  const data = getHeadersAndRecords_(kind);
  let records = data.records.filter(r => {
    if (r._timeMs === null) return false;
    if (start && r._timeMs < start.getTime()) return false;
    if (end && r._timeMs > end.getTime()) return false;
    return true;
  });
  records.sort((a, b) => (a._timeMs || 0) - (b._timeMs || 0));
  const totalMatching = records.length;
  if (records.length > limit) records = records.slice(records.length - limit);
  return {
    ok: true,
    action: kind === 'sky' ? 'skyHistory' : 'history',
    count: records.length,
    totalMatching,
    truncated: totalMatching > records.length,
    headers: data.headers,
    records: records.map(cleanRecord_),
    serverTime: new Date().toISOString()
  };
}

function cleanRecord_(record) {
  const out = {};
  Object.keys(record).forEach(k => { if (k.charAt(0) !== '_') out[k] = record[k]; });
  out.measurementTimeISO = record._timeISO;
  out.receivedTimeISO = record._receivedISO;
  out.sourceRow = record._row;
  return out;
}

function clampInt_(value, fallback, min, max) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function output_(data, callback) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  if (callback) {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callback)) {
      return ContentService.createTextOutput('/* invalid callback */')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function testReadBothSheets() {
  const pv = getHeadersAndRecords_('pv');
  const sky = getHeadersAndRecords_('sky');
  Logger.log('PV headers: ' + JSON.stringify(pv.headers) + '; rows=' + pv.records.length);
  Logger.log('Sky headers: ' + JSON.stringify(sky.headers) + '; rows=' + sky.records.length);
}
