// Escritor mínimo de planillas .xlsx (Office Open XML) sin dependencias.
// Genera un zip sin compresión con una o más hojas: texto, números y fechas.
// hojas: [{ nombre, columnas: [{ t: 'Título', ancho: 14, tipo: 'texto'|'pesos'|'numero'|'fecha'|'pct' }], filas: [[...]] , total: [...] }]
const enc = new TextEncoder();
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(archivos) {
  const partes = [], central = [];
  let off = 0;
  const u16 = (n) => [n & 255, (n >>> 8) & 255], u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  archivos.forEach(({ nombre, datos }) => {
    const n = enc.encode(nombre), d = typeof datos === 'string' ? enc.encode(datos) : datos, c = crc32(d);
    const cab = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0)]);
    partes.push(cab, n, d);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), n);
    off += cab.length + n.length + d.length;
  });
  const tamC = central.reduce((t, x) => t + x.length, 0);
  const fin = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(archivos.length), ...u16(archivos.length), ...u32(tamC), ...u32(off), ...u16(0)]);
  return new Blob([...partes, ...central, fin], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const x = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const ESTILO = { texto: 0, pesos: 1, numero: 2, fecha: 3, pct: 4, titulo: 5, cab: 6, totalTxt: 7, totalPesos: 8 };
function serialFecha(iso) { const [a, m, d] = iso.split('-').map(Number); return (Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; }
function hoja(h) {
  const filas = [];
  let r = 1;
  const celda = (c, v, tipo) => {
    const ref = col(c) + r;
    if (v == null || v === '') return `<c r="${ref}" s="${tipo === 'cab' ? ESTILO.cab : tipo?.startsWith('total') ? ESTILO.totalTxt : 0}"/>`;
    if (tipo === 'fecha' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return `<c r="${ref}" s="${ESTILO.fecha}"><v>${serialFecha(v)}</v></c>`;
    if ((tipo === 'pesos' || tipo === 'numero' || tipo === 'pct' || tipo === 'totalPesos') && typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${ESTILO[tipo]}"><v>${tipo === 'pct' ? v / 100 : v}</v></c>`;
    return `<c r="${ref}" s="${ESTILO[tipo] ?? 0}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  };
  if (h.titulo) { filas.push(`<row r="${r}">${celda(0, h.titulo, 'titulo')}</row>`); r++; }
  (h.subtitulos || []).forEach((s) => { filas.push(`<row r="${r}">${celda(0, s, 'texto')}</row>`); r++; });
  if (h.titulo || (h.subtitulos || []).length) r++;
  const filaCab = r;
  filas.push(`<row r="${r}">${h.columnas.map((c, i) => celda(i, c.t, 'cab')).join('')}</row>`); r++;
  h.filas.forEach((f) => { filas.push(`<row r="${r}">${f.map((v, i) => celda(i, v, h.columnas[i]?.tipo || 'texto')).join('')}</row>`); r++; });
  if (h.total) { filas.push(`<row r="${r}">${h.total.map((v, i) => celda(i, v, typeof v === 'number' ? 'totalPesos' : 'totalTxt')).join('')}</row>`); r++; }
  const cols = `<cols>${h.columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho || 16}" customWidth="1"/>`).join('')}</cols>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${filaCab}" topLeftCell="A${filaCab + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${filas.join('')}</sheetData>${h.filas.length ? `<autoFilter ref="A${filaCab}:${col(h.columnas.length - 1)}${filaCab + h.filas.length}"/>` : ''}</worksheet>`;
}
export function crearXlsx(hojas) {
  const nombres = hojas.map((h, i) => (String(h.nombre || `Hoja ${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Hoja ${i + 1}`));
  const estilos = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;$&quot; #,##0;[Red]&quot;−$&quot; #,##0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="13"/><color rgb="FF2F5A47"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2F5A47"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9F2EC"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="9"><xf/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="166" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="0" fillId="3" applyFill="1"/><xf numFmtId="164" fillId="3" applyNumberFormat="1" applyFill="1"/></cellXfs></styleSheet>`;
  const archivos = [
    { nombre: '[Content_Types].xml', datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { nombre: '_rels/.rels', datos: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { nombre: 'xl/workbook.xml', datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nombres.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { nombre: 'xl/_rels/workbook.xml.rels', datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { nombre: 'xl/styles.xml', datos: estilos },
    ...hojas.map((h, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: hoja(h) })),
  ];
  return zip(archivos);
}
export function descargar(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
