import { deflateRawSync } from 'node:zlib';
import { BANNER_JPG, BG_JPG } from './xlsx-images.js';

// יוצר קובץ אקסל (xlsx) מעוצב בלי ספריות חיצוניות:
// באנר ברווזים בראש כל גיליון, רקע ברווזים עדין, כותרות בצבעי האתר, גיליון מימין לשמאל.

// ---------- ZIP ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files) {
  const local = []; const central = []; let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const comp = deflateRawSync(data);
    const nm = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(0, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(nm.length, 26); h.writeUInt16LE(0, 28);
    local.push(h, nm, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nm);
    offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

// ---------- XML ----------
const x = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = (i) => { let s = ''; i += 1; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

// סגנונות: 0 רגיל · 1 כותרת גדולה · 2 שורת משנה · 3 כותרת עמודה · 4 תא נתונים · 5 תא ממורכז · 6 ירוק (טופל) · 7 תווית זהב
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="7">
<font><sz val="11"/><color rgb="FF22363B"/><name val="Arial"/><family val="2"/></font>
<font><b/><sz val="22"/><color rgb="FF20414A"/><name val="Arial"/><family val="2"/></font>
<font><sz val="11"/><color rgb="FF5B6D72"/><name val="Arial"/><family val="2"/></font>
<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>
<font><sz val="11"/><color rgb="FF22363B"/><name val="Arial"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF24613D"/><name val="Arial"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF94620C"/><name val="Arial"/><family val="2"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF20414A"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFBEFD2"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFE6DCC0"/></left><right style="thin"><color rgb="FFE6DCC0"/></right><top style="thin"><color rgb="FFE6DCC0"/></top><bottom style="thin"><color rgb="FFE6DCC0"/></bottom><diagonal/></border>
<border><left/><right/><top/><bottom style="medium"><color rgb="FFE3A83A"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="49" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="49" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="49" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="49" fontId="6" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="2">
<dxf><font><b/><color rgb="FF24613D"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFE6F4EA"/><bgColor rgb="FFE6F4EA"/></patternFill></fill></dxf>
<dxf><font><b/><color rgb="FF94620C"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFFBEFD2"/><bgColor rgb="FFFBEFD2"/></patternFill></fill></dxf>
</dxfs>
</styleSheet>`;

// רוחב הבאנר = רוחב הטבלה (בפיקסלים)
const bannerSize = (cols) => { const w = Math.round(cols.reduce((a, c) => a + c.w * 7 + 5, 0)); return [w, Math.round(w * 340 / 1600)]; };
const EMU = 9525;
const HEADER_ROW = 5;

function sheetXml(sh) {
  const cols = sh.columns;
  const [, BANNER_H] = bannerSize(cols);
  const last = colName(cols.length - 1);
  const cell = (r, c, v, s) => `<c r="${colName(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  const rows = [];
  rows.push(`<row r="1" ht="${(BANNER_H * 0.75 + 6).toFixed(1)}" customHeight="1"/>`);
  rows.push(`<row r="2" ht="34" customHeight="1">${cell(2, 0, sh.title, 1)}</row>`);
  rows.push(`<row r="3" ht="20" customHeight="1">${cell(3, 0, sh.subtitle, 2)}</row>`);
  rows.push('<row r="4" ht="8" customHeight="1"/>');
  rows.push(`<row r="${HEADER_ROW}" ht="30" customHeight="1">${cols.map((c, i) => cell(HEADER_ROW, i, c.h, 3)).join('')}</row>`);
  sh.rows.forEach((vals, ri) => {
    const r = HEADER_ROW + 1 + ri;
    rows.push(`<row r="${r}" ht="24" customHeight="0">${vals.map((v, i) => {
      const st = cols[i].style === 'paid' || cols[i].style === 'center' ? 5 : cols[i].style === 'ok' ? (v ? 6 : 5) : cols[i].style === 'gold' ? (v ? 7 : 5) : 4;
      return cell(r, i, v, st);
    }).join('')}</row>`);
  });
  if (!sh.rows.length) rows.push(`<row r="${HEADER_ROW + 1}" ht="26" customHeight="1">${cell(HEADER_ROW + 1, 0, sh.empty || 'אין רשומות', 2)}</row>`);
  const lastRow = HEADER_ROW + Math.max(sh.rows.length, 1);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><tabColor rgb="FFE3A83A"/><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${last}${lastRow}"/>
<sheetViews><sheetView rightToLeft="1" showGridLines="0" workbookViewId="0" zoomScale="100"><selection activeCell="A${HEADER_ROW + 1}" sqref="A${HEADER_ROW + 1}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
${sh.rows.length ? `<autoFilter ref="A${HEADER_ROW}:${last}${lastRow}"/>` : ''}
<mergeCells count="2"><mergeCell ref="A2:${last}2"/><mergeCell ref="A3:${last}3"/></mergeCells>
${(() => {
  // רשימות נפתחות (למשל מזומן / צ'ק) - גם לשורות ריקות מתחת, להוספה ידנית באקסל
  const first = HEADER_ROW + 1, end = lastRow + 40;
  const cf = cols.map((c, i) => (c.style === 'paid' ? `<conditionalFormatting sqref="${colName(i)}${first}:${colName(i)}${end}"><cfRule type="cellIs" dxfId="0" priority="${i * 2 + 1}" operator="equal"><formula>"כן"</formula></cfRule><cfRule type="cellIs" dxfId="1" priority="${i * 2 + 2}" operator="equal"><formula>"לא"</formula></cfRule></conditionalFormatting>` : '')).join('');
  const dv = cols.map((c, i) => (c.list ? `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="בחירה מהרשימה" error="יש לבחור מהרשימה: ${x(c.list.join(' / '))}" sqref="${colName(i)}${first}:${colName(i)}${end}"><formula1>"${x(c.list.join(','))}"</formula1></dataValidation>` : '')).filter(Boolean);
  return cf + (dv.length ? `<dataValidations count="${dv.length}">${dv.join('')}</dataValidations>` : '');
})()}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
<drawing r:id="rId1"/>
<picture r:id="rId2"/>
</worksheet>`;
}

const drawingXml = (cols) => { const [BANNER_W, BANNER_H] = bannerSize(cols); return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
<xdr:ext cx="${BANNER_W * EMU}" cy="${BANNER_H * EMU}"/>
<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="ducks"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${BANNER_W * EMU}" cy="${BANNER_H * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>
<xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`; };

// sheets: [{ name, title, subtitle, columns: [{h, w, style}], rows: [[...]], empty }]
export function buildXlsx(sheets) {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files = [];
  files.push(['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('\n')}
</Types>`]);
  files.push(['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  files.push(['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}">
<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="16000" activeTab="0"/></bookViews>
<sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
<definedNames>${sheets.map((s, i) => (s.rows.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${x(s.name)}'!$A$${HEADER_ROW}:$${colName(s.columns.length - 1)}$${HEADER_ROW + s.rows.length}</definedName>` : '')).join('')}</definedNames>
</workbook>`]);
  files.push(['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}
<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/>
</Relationships>`]);
  files.push(['xl/styles.xml', STYLES]);
  files.push(['xl/media/banner.jpeg', Buffer.from(BANNER_JPG, 'base64')]);
  files.push(['xl/media/background.jpeg', Buffer.from(BG_JPG, 'base64')]);
  sheets.forEach((s, i) => {
    files.push([`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]);
    files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="${R}/drawing" Target="../drawings/drawing${i + 1}.xml"/>
<Relationship Id="rId2" Type="${R}/image" Target="../media/background.jpeg"/>
</Relationships>`]);
    files.push([`xl/drawings/drawing${i + 1}.xml`, drawingXml(s.columns)]);
    files.push([`xl/drawings/_rels/drawing${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/image" Target="../media/banner.jpeg"/></Relationships>`]);
  });
  return zip(files);
}
