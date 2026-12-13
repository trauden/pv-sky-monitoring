/**
 * Combined PV + SkyImage Monitoring API
 *
 * Script Properties (Project Settings > Script Properties):
 *   PV_SHEET_ID   = Google Spreadsheet ID for PV/ESP8266 data
 *   PV_SHEET_TAB  = exact PV worksheet tab name
 *   SKY_SHEET_ID  = Google Spreadsheet ID for SkyImage data
 *   SKY_SHEET_TAB = exact SkyImage worksheet tab name
 *
 * API:
 *   ?action=latest                 Reads ONLY the latest appended row from each sheet.
 *   ?action=history&start=...      Reads PV history for the requested date range.
 *   ?action=skyHistory&start=...   Reads SkyImage history for the requested date range.
 *
 * Deploy as a Web App, Execute as: Me. Anyone access makes returned data public.
 */

const API_MAX_LIMIT = 5000;

function doGet(e) {
  const params = (e && e.parameter) || {};
  try {
    const action = String(params.action || 'latest').toLowerCase();
    let result;

    if (action === 'latest') {
      result = getLatestCombined_();
    } else if (action === 'history') {
      result = getHistory_(params, 'pv');
    } else if (action === 'skyhistory') {
      result = getHistory_(params, 'sky');
    } else {
      result = { ok: false, error: 'Unsupported action. Use latest, history, or skyHistory.' };
    }

    return output_(result, params.callback);
  } catch (err) {
    return output_({ ok: false, error: String(err && err.message ? err.message : err) }, params.callback);
  }
}

/** Return the configured worksheet. */
function getConfig_(kind) {
  const props = PropertiesService.getScriptProperties();
  const prefix = kind === 'sky' ? 'SKY' : 'PV';
  const id = props.getProperty(prefix + '_SHEET_ID');
  const tab = props.getProperty(prefix + '_SHEET_TAB') || (kind === 'sky' ? 'SkyImages_info' : 'Sheet1');

  if (!id) throw new Error('Missing ' + prefix + '_SHEET_ID in Apps Script Script Properties.');

  const ss = SpreadsheetApp.openById(id);
  const sheet = ss.getSheetByName(tab);
  if (!sheet) throw new Error(prefix + ' worksheet tab not found: ' + tab);
  return sheet;
}

/**
 * Efficient live endpoint: reads the header row and exactly one data row
 * (the last appended row) from the requested sheet.
 */
function getLatestRow_(kind) {
  const sheet = getConfig_(kind);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();

  if (lastRow < 2 || lastCol < 1) {
    return { headers: [], records: [] };
  }

  // One header row plus only the latest data row; never calls getDataRange().
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(h => String(h).trim());
  const row = sheet.getRange(lastRow, 1, 1, lastCol).getValues()[0];

  // If the apparent last row is blank, return no record rather than old data.
  if (!row.some(v => v !== '' && v !== null)) {
    return { headers: headers, records: [] };
  }

  const obj = {};
  headers.forEach((header, i) => {
    if (!header) return;
    const value = row[i];
    obj[header] = value instanceof Date ? value.toISOString() : value;
  });

  const timeHeader = kind === 'sky' ? 'Date time' : 'ESP8266sent DATE+TIME';
  const receivedHeader = kind === 'pv' ? 'GSHEET DATE+TIME' : null;
  const timeIndex = headers.indexOf(timeHeader);
  const time = timeIndex >= 0 ? parseDateForSheet_(row[timeIndex], kind) : null;

  let received = null;
  if (receivedHeader) {
    const receivedIndex = headers.indexOf(receivedHeader);
    if (receivedIndex >= 0) received = parseDateForSheet_(row[receivedIndex], 'pvReceived');
  }

  obj._timeMs = time ? time.getTime() : null;
  obj._timeISO = time ? time.toISOString() : null;
  obj._receivedISO = received ? received.toISOString() : null;
  obj._row = lastRow;

  return { headers: headers, records: [obj] };
}

/** Full data reader reserved for explicit historical queries and diagnostics. */
function getHeadersAndRecords_(kind) {
  const sheet = getConfig_(kind);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return { headers: [], records: [] };

  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(h => String(h).trim());
  const records = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (!row.some(v => v !== '' && v !== null)) continue;

    const obj = {};
    headers.forEach((h, i) => {
      if (!h) return;
      const value = row[i];
      obj[h] = value instanceof Date ? value.toISOString() : value;
    });

    const timeHeader = kind === 'sky' ? 'Date time' : 'ESP8266sent DATE+TIME';
    const receivedHeader = kind === 'sky' ? null : 'GSHEET DATE+TIME';
    const timeIndex = headers.indexOf(timeHeader);
    const time = timeIndex >= 0 ? parseDateForSheet_(row[timeIndex], kind) : null;
    const receivedIndex = receivedHeader ? headers.indexOf(receivedHeader) : -1;
    const received = receivedIndex >= 0
      ? parseDateForSheet_(row[receivedIndex], 'pvReceived')
      : null;

    obj._timeMs = time ? time.getTime() : null;
    obj._timeISO = time ? time.toISOString() : null;
    obj._receivedISO = received ? received.toISOString() : null;
    obj._row = r + 1;
    records.push(obj);
  }

  return { headers: headers, records: records };
}

/**
 * Date parsing rules based on the supplied sheet formats:
 * PV device: YYYY-MM-DD HH:mm:ss
 * PV received: MM/DD/YYYY HH:mm:ss
 * SkyImage: DD/MM/YYYY HH:mm:ss
 */
function parseDateForSheet_(value, kind) {
  if (value instanceof Date && !isNaN(value.getTime())) return value;
  if (value === '' || value === null || value === undefined) return null;

  const s = String(value).trim();
  let m;
  let d;

  if (kind === 'sky') {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]),
        Number(m[4]), Number(m[5]), Number(m[6] || 0));
      return isNaN(d.getTime()) ? null : d;
    }
  } else if (kind === 'pvReceived') {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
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
    // Also accept M/D/YYYY if the PV device timestamp is stored as text in that form.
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

/** Live response: one latest appended row from each sheet only. */
function getLatestCombined_() {
  const pv = getLatestRow_('pv');
  const sky = getLatestRow_('sky');

  return {
    ok: true,
    action: 'latest',
    pvHeaders: pv.headers,
    skyHeaders: sky.headers,
    pvRecords: pv.records.map(cleanRecord_),
    skyRecords: sky.records.map(cleanRecord_),
    serverTime: new Date().toISOString()
  };
}

/** Historical endpoint; called only when a user applies the date filter. */
function getHistory_(params, kind) {
  const start = params.start ? new Date(params.start) : null;
  const end = params.end ? new Date(params.end) : null;
  if (params.start && isNaN(start.getTime())) throw new Error('Invalid start date. Use ISO 8601.');
  if (params.end && isNaN(end.getTime())) throw new Error('Invalid end date. Use ISO 8601.');

  const limit = clampInt_(params.limit, 1000, 1, API_MAX_LIMIT);
  const data = getHeadersAndRecords_(kind);
  let records = data.records.filter(record => {
    if (record._timeMs === null) return false;
    if (start && record._timeMs < start.getTime()) return false;
    if (end && record._timeMs > end.getTime()) return false;
    return true;
  });

  records.sort((a, b) => (a._timeMs || 0) - (b._timeMs || 0));
  const totalMatching = records.length;
  if (records.length > limit) records = records.slice(records.length - limit);

  return {
    ok: true,
    action: kind === 'sky' ? 'skyHistory' : 'history',
    count: records.length,
    totalMatching: totalMatching,
    truncated: totalMatching > records.length,
    headers: data.headers,
    records: records.map(cleanRecord_),
    serverTime: new Date().toISOString()
  };
}

function cleanRecord_(record) {
  const out = {};
  Object.keys(record).forEach(key => {
    if (key.charAt(0) !== '_') out[key] = record[key];
  });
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

/** Lightweight diagnostic: reads headers and latest row only. */
function testReadBothSheets() {
  const pv = getLatestRow_('pv');
  const sky = getLatestRow_('sky');
  const pvSheet = getConfig_('pv');
  const skySheet = getConfig_('sky');

  Logger.log('PV headers: ' + JSON.stringify(pv.headers));
  Logger.log('PV latest source row: ' + (pv.records[0] ? pv.records[0]._row : 'No data') +
    '; total sheet rows (including header): ' + pvSheet.getLastRow());
  Logger.log('Sky headers: ' + JSON.stringify(sky.headers));
  Logger.log('Sky latest source row: ' + (sky.records[0] ? sky.records[0]._row : 'No data') +
    '; total sheet rows (including header): ' + skySheet.getLastRow());
}
