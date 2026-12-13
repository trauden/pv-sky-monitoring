# Combined PV + SkyImage Monitoring Website

This project combines two independent Google Sheets into one GitHub Pages dashboard.

## Files
- `Code.gs` — one Apps Script API reading both spreadsheets.
- `index.html` — dashboard markup.
- `style.css` — responsive styling.
- `script.js` — 10-second live refresh, charts, image preview, date filters and combined CSV export.

## Configure the two source spreadsheets

In the Apps Script project, open **Project Settings → Script Properties** and add four properties:

| Property | Value |
|---|---|
| `PV_SHEET_ID` | Spreadsheet ID containing ESP8266/PV data |
| `PV_SHEET_TAB` | Exact worksheet tab name containing PV data |
| `SKY_SHEET_ID` | Spreadsheet ID containing SkyImage records |
| `SKY_SHEET_TAB` | Exact worksheet tab name containing SkyImage records |

The spreadsheet ID is the string between `/d/` and `/edit` in the Google Sheets URL.

### Expected PV headers
`GSHEET DATE+TIME`, `ESP8266sent DATE+TIME`, `Temperature`, `Humidity`, `Lux`, `PV POWER`, `MIN POWER`, `MAX POWER`, `VAR POWER`, `STAN_ERR POWER`.

### Expected SkyImage headers
`Date time`, `Image's name`, `Image's info`, `Image's link`, `Azimuth (deg)`, `Roll angle (deg)`, `Pitch angle (deg)`, `Yaw angle (deg)`, `Battery level (%)`, `Phone temperature (°C)`.

Header matching is case-insensitive only for locating timestamp fields? Other display fields are looked up by exact spelling. Keep header spelling consistent with the table.

## Date parsing assumptions
- PV `ESP8266sent DATE+TIME`: ISO-like `YYYY-MM-DD HH:mm:ss`.
- PV `GSHEET DATE+TIME`: `MM/DD/YYYY H:mm:ss` text (e.g. `11/26/2026`), or a native Sheets date/time cell.
- SkyImage `Date time`: `DD/MM/YYYY HH:mm:ss` text (e.g. `26/11/2026`), or a native Sheets date/time cell.
- Script project timezone should match the spreadsheet timezone. The browser displays date/time in the visitor's local timezone.

If your date columns are real Google Sheets date/time values, Apps Script receives Date objects and uses those directly.

## Apps Script deployment
1. Open one of the spreadsheets (or create a standalone Apps Script project).
2. Extensions → Apps Script.
3. Replace the code with `Code.gs`.
4. Set the four Script Properties above.
5. Save, then run `testReadBothSheets` once and authorize.
6. Deploy → New deployment → Web app.
7. Execute as: **Me**.
8. Who has access: **Anyone** only if the returned monitoring data and image metadata are intended to be public.
9. Deploy and copy the `/exec` URL.

API routes:
- `?action=latest&limit=300` returns the latest PV and SkyImage rows.
- `?action=history&start=ISO&end=ISO&limit=1000` returns PV history.
- `?action=skyHistory&start=ISO&end=ISO&limit=1000` returns SkyImage history.
- JSONP is supported with `callback=someFunction`.

## Connect GitHub Pages
In `script.js`, replace `PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE` with the deployed `/exec` URL.

Upload `index.html`, `style.css`, and `script.js` to your GitHub repository. Enable Pages in Settings → Pages → Deploy from a branch → `main` → `/ (root)`.

## Google Drive image preview
The dashboard extracts the Drive file ID from links like:
`https://drive.google.com/file/d/FILE_ID/view`
and requests a thumbnail preview. The image file must be shared so the browser can view it (for example, “Anyone with the link – Viewer”) if the website is public. Otherwise the preview will be unavailable, though the original Drive link may still open for authorized users.

## Security
GitHub Pages is public hosting. A public Apps Script endpoint exposes the data it returns. Do not include personal, confidential or security-sensitive fields in either source sheet if you make the API public. The API is read-only; it does not write to the sheets. Do not put Google account credentials or secrets in client-side JavaScript.

## Performance
The live endpoint returns the latest records from both sheets. Historical queries are separate and run only when the user applies a date filter. For very large spreadsheets, consider caching or storing time-series data in a database.
