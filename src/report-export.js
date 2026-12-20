import { formatDuration } from './logic.js';
import { displaySignedMinutes } from './clock-logic.js';

export function reportMatrix(report) {
  const header = ['Date', 'Prévu (minutes)', 'Réel (minutes)', 'Écart (minutes)'];
  const rows = report.rows.map((row) => [row.date, row.plannedMinutes, row.actualMinutes, row.diffMinutes]);
  rows.push(['TOTAL', report.plannedMinutes, report.actualMinutes, report.diffMinutes]);
  rows.push(['CONTRAT INDICATIF', report.contractMinutes, '', '']);
  rows.push(['ÉCART AU CONTRAT', report.contractDiffMinutes, '', '']);
  rows.push(['PAUSES PAYÉES', report.paidBreakMinutes, '', '']);
  rows.push(['PAUSES NON PAYÉES', report.unpaidBreakMinutes, '', '']);
  return [header, ...rows];
}

function neutralizeSpreadsheetFormula(value) {
  const text = String(value ?? '');
  return /^[\s\u0000-\u001f]*[=+@-]/.test(text) ? `'${text}` : text;
}

export function reportCsv(report) {
  return '\uFEFFsep=;\r\n' + reportMatrix(report).map((cells) => cells.map((value) => {
    const text = neutralizeSpreadsheetFormula(value);
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(';')).join('\r\n') + '\r\n';
}

// Dependency-free Office Open XML (.xlsx). Stored ZIP entries are valid without compression.
const encoder = new TextEncoder();
function put16(buf, n) { buf.push(n & 255, (n >>> 8) & 255); }
function put32(buf, n) { put16(buf, n & 65535); put16(buf, (n >>> 16) & 65535); }
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(data) {
  let c = 0xFFFFFFFF;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zipStored(files) {
  const output = [];
  const central = [];
  let offset = 0;
  for (const [filename, body] of files) {
    const name = encoder.encode(filename);
    const data = encoder.encode(body);
    const crc = crc32(data);
    const local = [];
    put32(local, 0x04034B50); put16(local, 20); put16(local, 0x0800); put16(local, 0);
    put16(local, 0); put16(local, 0); put32(local, crc); put32(local, data.length); put32(local, data.length);
    put16(local, name.length); put16(local, 0);
    output.push(new Uint8Array(local), name, data);
    const directory = [];
    put32(directory, 0x02014B50); put16(directory, 20); put16(directory, 20); put16(directory, 0x0800);
    put16(directory, 0); put16(directory, 0); put16(directory, 0); put32(directory, crc);
    put32(directory, data.length); put32(directory, data.length);
    put16(directory, name.length); put16(directory, 0); put16(directory, 0); put16(directory, 0);
    put16(directory, 0); put32(directory, 0); put32(directory, offset);
    central.push(new Uint8Array(directory), name);
    offset += local.length + name.length + data.length;
  }
  const centralLength = central.reduce((sum, item) => sum + item.length, 0);
  const end = [];
  put32(end, 0x06054B50); put16(end, 0); put16(end, 0);
  put16(end, files.length); put16(end, files.length); put32(end, centralLength);
  put32(end, offset); put16(end, 0);
  return new Blob([...output, ...central, new Uint8Array(end)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function xml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}
function columnName(index) {
  let result = '';
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result;
  return result;
}
export function reportXlsx(report) {
  const grid = reportMatrix(report);
  const rows = grid.map((cells, row) => `<row r="${row + 1}">${cells.map((value, col) => {
    const address = `${columnName(col)}${row + 1}`;
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${address}"><v>${value}</v></c>`;
    return `<c r="${address}" t="inlineStr"><is><t>${xml(neutralizeSpreadsheetFormula(value))}</t></is></c>`;
  }).join('')}</row>`).join('');
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Mon Planning" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><cols><col min="1" max="1" width="17" customWidth="1"/><col min="2" max="4" width="22" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`],
  ];
  return zipStored(files);
}

export function downloadBlob(blob, filename, environment = document) {
  const url = URL.createObjectURL(blob);
  const anchor = environment.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  environment.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function printableSummary(report) {
  return {
    period: `${report.first} au ${report.last}`,
    planned: formatDuration(report.plannedMinutes),
    actual: formatDuration(report.actualMinutes),
    variance: displaySignedMinutes(report.diffMinutes),
  };
}
