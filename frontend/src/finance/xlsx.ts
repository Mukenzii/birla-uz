import { t } from "./i18n";
/* Minimal .xlsx writer for report downloads: no dependencies, runs in the browser.
   A workbook is a ZIP (stored, no compression) of a few XML parts. Strings are written inline,
   so there is no shared-strings table. The palette mirrors ui/tokens.css; Excel needs literal colors. */

export type Style =
  | "title" | "subtitle" | "caption" | "section"
  | "kpi" | "kpiMoney" | "kpiPct" | "kpiBrand" | "kpiGood" | "kpiBad"
  | "head"
  | "text" | "textBold" | "muted" | "num" | "money" | "pct" | "good" | "bad"
  | "group" | "groupNum" | "groupMoney" | "groupPct"
  | "sub" | "subNum" | "subMoney" | "subPct" | "subMuted"
  | "total" | "totalNum" | "totalMoney" | "totalPct"
  | "delta" | "groupDelta" | "subDelta" | "totalDelta"
  | "abcA" | "abcB" | "abcC";

export type Value = string | number | null | undefined;
export type Cell = Value | { v: Value; s?: Style; f?: string };
export type Row = Cell[] | { cells: Cell[]; height?: number };
export type Sheet = {
  name: string;
  rows: Row[];
  cols?: number[];
  /** Rows / columns kept in view while scrolling. */
  freeze?: { rows?: number; cols?: number };
  /** Header row (1-based) that gets the Excel filter buttons. */
  filterRow?: number;
  /** Print landscape, scaled to the page width (wide tables). */
  landscape?: boolean;
};

const C = {
  brand: "0166FF",
  brandSoft: "EDF3FF",
  ink: "292936",
  muted: "656977",
  border: "E6E8EF",
  subtle: "FAFBFC",
  white: "FFFFFF",
  good: "008A3E", // darker than --color-success so it reads as text
  bad: "E03C00",
  warn: "B26B00",
};

type Font = { b?: boolean; sz?: number; color?: string };
type Def = {
  font?: Font;
  fill?: string;
  border?: boolean;
  fmt?: number;
  h?: "left" | "center" | "right";
  wrap?: boolean;
  indent?: number;
};
const MONEY = 164, PCT = 165, DELTA = 166, INT = 3;
const line = { border: true } as const;
const DEFS: Record<Style, Def> = {
  title: { font: { b: true, sz: 18, color: C.ink } },
  subtitle: { font: { sz: 10, color: C.muted } },
  caption: { font: { b: true, sz: 8, color: C.muted } },
  section: { font: { b: true, sz: 9, color: C.brand } },
  kpi: { font: { b: true, sz: 14, color: C.ink }, fmt: INT, h: "left" },
  kpiMoney: { font: { b: true, sz: 14, color: C.ink }, fmt: MONEY, h: "left" },
  kpiPct: { font: { b: true, sz: 14, color: C.ink }, fmt: PCT, h: "left" },
  kpiBrand: { font: { b: true, sz: 14, color: C.brand }, fmt: MONEY, h: "left" },
  kpiGood: { font: { b: true, sz: 14, color: C.good }, fmt: PCT, h: "left" },
  kpiBad: { font: { b: true, sz: 14, color: C.bad }, fmt: PCT, h: "left" },
  head: { font: { b: true, sz: 10, color: C.white }, fill: C.brand, h: "center", wrap: true },
  text: { font: { color: C.ink }, ...line },
  textBold: { font: { b: true, color: C.ink }, ...line, wrap: true },
  muted: { font: { sz: 9, color: C.muted }, ...line },
  num: { font: { color: C.ink }, ...line, fmt: INT },
  money: { font: { color: C.ink }, ...line, fmt: MONEY },
  pct: { font: { sz: 9, color: C.muted }, ...line, fmt: PCT },
  good: { font: { b: true, color: C.good }, ...line, fmt: MONEY },
  bad: { font: { b: true, color: C.bad }, ...line, fmt: MONEY },
  group: { font: { b: true, color: C.ink }, ...line, wrap: true },
  groupNum: { font: { b: true, color: C.ink }, ...line, fmt: INT },
  groupMoney: { font: { b: true, color: C.ink }, ...line, fmt: MONEY },
  groupPct: { font: { b: true, sz: 9, color: C.muted }, ...line, fmt: PCT },
  sub: { font: { sz: 9, color: C.ink }, fill: C.subtle, ...line, wrap: true, indent: 2 },
  subMuted: { font: { sz: 9, color: C.muted }, fill: C.subtle, ...line },
  subNum: { font: { sz: 9, color: C.muted }, fill: C.subtle, ...line, fmt: INT },
  subMoney: { font: { sz: 9, color: C.muted }, fill: C.subtle, ...line, fmt: MONEY },
  subPct: { font: { sz: 9, color: C.muted }, fill: C.subtle, ...line, fmt: PCT },
  total: { font: { b: true, color: C.ink }, fill: C.brandSoft, ...line },
  totalNum: { font: { b: true, color: C.ink }, fill: C.brandSoft, ...line, fmt: INT },
  totalMoney: { font: { b: true, color: C.ink }, fill: C.brandSoft, ...line, fmt: MONEY },
  totalPct: { font: { b: true, color: C.ink }, fill: C.brandSoft, ...line, fmt: PCT },
  delta: { font: { sz: 9, color: C.ink }, ...line, fmt: DELTA },
  groupDelta: { font: { b: true, sz: 9, color: C.ink }, ...line, fmt: DELTA },
  subDelta: { font: { sz: 9, color: C.muted }, fill: C.subtle, ...line, fmt: DELTA },
  totalDelta: { font: { b: true, color: C.ink }, fill: C.brandSoft, ...line, fmt: DELTA },
  abcA: { font: { b: true, color: C.good }, ...line, h: "center" },
  abcB: { font: { b: true, color: C.warn }, ...line, h: "center" },
  abcC: { font: { b: true, color: C.muted }, ...line, h: "center" },
};
const KEYS = Object.keys(DEFS) as Style[];

/* ------------------------------------------------------------------ XML parts */
const esc = (s: string) =>
  s
    // Characters XML 1.0 forbids would make Excel refuse the file.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const rgb = (hex: string) => `FF${hex}`;

function stylesXml() {
  const fonts: string[] = ['<font><sz val="11"/><color rgb="FF292936"/><name val="Calibri"/><family val="2"/></font>'];
  const fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const fontIx = new Map<string, number>(), fillIx = new Map<string, number>();
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  for (const k of KEYS) {
    const d = DEFS[k];
    const f = d.font ?? {};
    const fk = JSON.stringify(f);
    if (!fontIx.has(fk)) {
      fontIx.set(fk, fonts.length);
      fonts.push(
        `<font>${f.b ? "<b/>" : ""}<sz val="${f.sz ?? 11}"/><color rgb="${rgb(f.color ?? C.ink)}"/><name val="Calibri"/><family val="2"/></font>`,
      );
    }
    let fill = 0;
    if (d.fill) {
      if (!fillIx.has(d.fill)) {
        fillIx.set(d.fill, fills.length);
        fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${rgb(d.fill)}"/><bgColor indexed="64"/></patternFill></fill>`);
      }
      fill = fillIx.get(d.fill)!;
    }
    const align = `<alignment vertical="center"${d.h ? ` horizontal="${d.h}"` : ""}${d.wrap ? ' wrapText="1"' : ""}${d.indent ? ` indent="${d.indent}"` : ""}/>`;
    xfs.push(
      `<xf numFmtId="${d.fmt ?? 0}" fontId="${fontIx.get(fk)}" fillId="${fill}" borderId="${d.border ? 1 : 0}" xfId="0"` +
        `${d.fmt ? ' applyNumberFormat="1"' : ""} applyFont="1"${fill ? ' applyFill="1"' : ""}${d.border ? ' applyBorder="1"' : ""} applyAlignment="1">${align}</xf>`,
    );
  }
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<numFmts count="3"><numFmt numFmtId="${MONEY}" formatCode="#,##0;[Red]-#,##0"/><numFmt numFmtId="${PCT}" formatCode="0.0%"/><numFmt numFmtId="${DELTA}" formatCode="+0.0%;[Red]-0.0%;0.0%"/></numFmts>` +
    `<fonts count="${fonts.length}">${fonts.join("")}</fonts>` +
    `<fills count="${fills.length}">${fills.join("")}</fills>` +
    `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="${rgb(C.border)}"/></bottom><diagonal/></border></borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    "</styleSheet>"
  );
}

export const colName = (i: number) => {
  let s = "";
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};

function sheetXml(sh: Sheet) {
  let width = 1;
  const body = sh.rows
    .map((row, ri) => {
      const cells = Array.isArray(row) ? row : row.cells;
      const height = Array.isArray(row) ? undefined : row.height;
      width = Math.max(width, cells.length);
      const xml = cells
        .map((cell, ci) => {
          if (cell === null || cell === undefined) return "";
          const { v, s, f } = typeof cell === "object" ? cell : { v: cell, s: undefined, f: undefined };
          const ref = colName(ci) + (ri + 1);
          const st = s ? ` s="${KEYS.indexOf(s) + 1}"` : "";
          if (f) return `<c r="${ref}"${st}><f>${esc(f)}</f>${typeof v === "number" && Number.isFinite(v) ? `<v>${v}</v>` : ""}</c>`;
          if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}"${st}/>`;
          if (v === null || v === undefined || v === "") return s ? `<c r="${ref}"${st}/>` : "";
          return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
        })
        .join("");
      return `<row r="${ri + 1}"${height ? ` ht="${height}" customHeight="1"` : ""}>${xml}</row>`;
    })
    .join("");
  const fr = sh.freeze?.rows ?? 0, fc = sh.freeze?.cols ?? 0;
  const pane =
    fr || fc
      ? `<pane${fc ? ` xSplit="${fc}"` : ""}${fr ? ` ySplit="${fr}"` : ""} topLeftCell="${colName(fc)}${fr + 1}" activePane="${fr && fc ? "bottomRight" : fr ? "bottomLeft" : "topRight"}" state="frozen"/>`
      : "";
  const cols = sh.cols?.length
    ? `<cols>${sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const filter = sh.filterRow ? `<autoFilter ref="${filterRef(sh, width)}"/>` : "";
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    (sh.landscape ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : "") +
    `<sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="18"/>' +
    cols +
    `<sheetData>${body}</sheetData>${filter}` +
    '<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
    (sh.landscape ? '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' : "") +
    "</worksheet>"
  );
}
const rowCells = (r: Row) => (Array.isArray(r) ? r : r.cells);
function filterRef(sh: Sheet, width: number) {
  const head = sh.filterRow!;
  let last = head;
  for (let i = head; i < sh.rows.length && rowCells(sh.rows[i]).some((c) => c !== null && c !== undefined); i++) last = i + 1;
  return `A${head}:${colName(width - 1)}${last}`;
}

/** Excel sheet names: at most 31 characters, none of []:*?/\ , unique. */
function sheetNames(sheets: Sheet[]) {
  const used = new Set<string>();
  return sheets.map((s) => {
    const base = (s.name.replace(/[[\]:*?/\\]/g, " ").trim() || "Лист").slice(0, 31);
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = base.slice(0, 28) + " " + i;
    used.add(name.toLowerCase());
    return name;
  });
}

export function workbookFiles(sheets: Sheet[]): [string, string][] {
  const names = sheetNames(sheets);
  const defined = sheets
    .map((s, i) =>
      s.filterRow
        ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i]).replace(/'/g, "''")}'!${filterRef(s, Math.max(1, ...s.rows.map((r) => rowCells(r).length))).replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}</definedName>`
        : "",
    )
    .join("");
  return [
    [
      "[Content_Types].xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        "</Types>",
    ],
    [
      "_rels/.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ],
    [
      "xl/workbook.xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<bookViews><workbookView/></bookViews><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>` +
        (defined ? `<definedNames>${defined}</definedNames>` : "") +
        '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>',
    ],
    [
      "xl/_rels/workbook.xml.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", stylesXml()],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
}

/* ------------------------------------------------------------------ ZIP (stored) */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function zip(files: [string, string][], now = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true); // UTF-8 names
    head.setUint16(8, 0, true); // stored
    head.setUint16(10, time, true);
    head.setUint16(12, date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, n.length, true);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(12, time, true);
    dir.setUint16(14, date, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, data.length, true);
    dir.setUint32(24, data.length, true);
    dir.setUint16(28, n.length, true);
    dir.setUint32(42, offset, true);
    parts.push(new Uint8Array(head.buffer), n, data);
    central.push(new Uint8Array(dir.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((a, p) => a + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function downloadXlsx(sheets: Sheet[], filename: string) {
  const blob = new Blob([zip(workbookFiles(sheets)) as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/\.(csv|xlsx)$/i, "") + ".xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ simple table exports */
/** Width in characters that fits the longest value of each column (header counted), within limits. */
export function fitColumns(rows: Value[][], min = 8, max = 48) {
  const widths: number[] = [];
  for (const r of rows)
    r.forEach((v, i) => {
      const s = typeof v === "number" ? v.toLocaleString("ru-RU") : String(v ?? "");
      widths[i] = Math.max(widths[i] ?? min, Math.min(max, s.length + 2));
    });
  return widths;
}

/**
 * One styled sheet from a flat table: a title block, a blue header row with filters, rows with
 * separators and number formats. `meta` pairs (e.g. ["Период", "…"]) become the subtitle line.
 */
export function tableSheet(opts: {
  name: string;
  title: string;
  meta?: [string, Value][];
  head: string[];
  rows: Value[][];
  /** Columns holding money (thousands separators, red negatives); other numbers get #,##0. */
  money?: number[];
  /** Columns holding fractions (0.25) shown as percents. */
  percent?: number[];
  totals?: Value[];
}): Sheet {
  // Translate report metadata and headers, never seller/customer row values.
  opts = { ...opts, name: t(opts.name), title: t(opts.title), head: opts.head.map(t),
    meta: opts.meta?.map(([label, value]) => [t(label), value]) };
  const money = new Set(opts.money ?? []), percent = new Set(opts.percent ?? []);
  const style = (i: number, v: Value, kind: "" | "total"): Cell => {
    if (typeof v !== "number") return { v: v ?? "", s: kind === "total" ? "total" : i === 0 ? "textBold" : "text" };
    const base = percent.has(i) ? "Pct" : money.has(i) ? "Money" : "Num";
    if (kind === "total") return { v, s: `total${base}` as Style };
    return { v, s: base === "Pct" ? "pct" : base === "Money" ? "money" : Number.isInteger(v) ? "num" : "money" };
  };
  const subtitle = (opts.meta ?? [])
    .filter(([, v]) => v !== "" && v !== null && v !== undefined)
    .map(([k, v]) => `${k}: ${v}`)
    .join("  ·  ");
  const top: Row[] = [[{ v: opts.title, s: "title" }], [{ v: subtitle, s: "subtitle" }], []];
  const head = top.length + 1;
  return {
    name: opts.name,
    cols: fitColumns([opts.head, ...opts.rows]).map((w, i) => (i === 0 ? Math.max(w, 24) : w)),
    freeze: { rows: head, cols: 1 },
    filterRow: head,
    landscape: opts.head.length > 6,
    rows: [
      ...top,
      { cells: opts.head.map((h) => ({ v: h, s: "head" as Style })), height: 32 },
      ...opts.rows.map((r) => ({ cells: r.map((v, i) => style(i, v, "")), height: 20 })),
      ...(opts.totals ? [{ cells: opts.totals.map((v, i) => style(i, v, "total")), height: 22 }] : []),
    ],
  };
}
