// SOP: coaching only, never generate submission text

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { zlibSync } from "fflate";
import { pdfInkRgb, type PauGradeInkChoice } from "@/lib/pau-grade/hand-graded-ink";
import type { HandGradedMark } from "@/lib/pau-grade/hand-graded-model";

type NanumMeta = {
  unitsPerEm: number;
  glyphCount: number;
  uniToGid: Record<string, number>;
  gidWidths: number[];
};

let cachedNanumTtf: Uint8Array | null = null;
let cachedNanumMeta: NanumMeta | null = null;

export function loadNanumPenFont(): { ttf: Uint8Array; meta: NanumMeta } {
  if (!cachedNanumTtf || !cachedNanumMeta) {
    const base = join(process.cwd(), "lib/pau-grade/fonts");
    cachedNanumTtf = new Uint8Array(readFileSync(join(base, "nanum-pen-script-subset.ttf")));
    cachedNanumMeta = JSON.parse(readFileSync(join(base, "nanum-pen-script-meta.json"), "utf8")) as NanumMeta;
  }
  return { ttf: cachedNanumTtf, meta: cachedNanumMeta };
}

function pdfEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function pdfBodyText(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\u201c" || ch === "\u201d") out += '"';
    else if (ch === "\u2018" || ch === "\u2019") out += "'";
    else if (ch === "—" || ch === "–") out += "-";
    else if (code >= 32 && code <= 126) out += ch;
    else if (ch === "\n" || ch === "\t") out += " ";
    else out += "?";
  }
  return out;
}

function nanumHex(text: string, meta: NanumMeta): string {
  let hex = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 63;
    const gid = meta.uniToGid[String(cp)] ?? meta.uniToGid[String("?".codePointAt(0)!)] ?? 0;
    hex += gid.toString(16).padStart(4, "0");
  }
  return `<${hex}>`;
}

function markCommands(mark: HandGradedMark, ink: PauGradeInkChoice): string[] {
  const [r, g, b] = pdfInkRgb(ink.color);
  const cmds = [`${r} ${g} ${b} RG`, `${r} ${g} ${b} rg`, "1 w"];
  switch (mark.kind) {
    case "circle": {
      const k = 0.5522847498;
      const { cx, cy, r: radius } = mark;
      const o = radius * k;
      cmds.push(
        `${cx + radius} ${cy} m`,
        `${cx + radius} ${cy + o} ${cx + o} ${cy + radius} ${cx} ${cy + radius} c`,
        `${cx - o} ${cy + radius} ${cx - radius} ${cy + o} ${cx - radius} ${cy} c`,
        `${cx - radius} ${cy - o} ${cx - o} ${cy - radius} ${cx} ${cy - radius} c`,
        `${cx + o} ${cy - radius} ${cx + radius} ${cy - o} ${cx + radius} ${cy} c`,
        "S",
      );
      break;
    }
    case "underline":
      cmds.push(`${mark.x} ${mark.y} m`, `${mark.x + mark.width} ${mark.y} l`, "S");
      break;
    case "arrow":
      cmds.push(`${mark.x1} ${mark.y1} m`, `${mark.x2} ${mark.y2} l`, "S");
      cmds.push(`${mark.x2} ${mark.y2} m`, `${mark.x2 - 6} ${mark.y2 + 3} l`, `${mark.x2} ${mark.y2} l`, `${mark.x2 - 6} ${mark.y2 - 3} l`, "S");
      break;
    case "check":
      cmds.push(`${mark.x} ${mark.y} m`, `${mark.x + 6} ${mark.y - 8} l`, `${mark.x + 16} ${mark.y + 8} l`, "S");
      break;
    case "star":
      cmds.push("BT", "/F2 16 Tf", `1 0 0 1 ${mark.x} ${mark.y} Tm`, `${nanumHex("★", loadNanumPenFont().meta)} Tj`, "ET");
      return cmds;
    case "smiley":
      cmds.push("BT", "/F2 16 Tf", `1 0 0 1 ${mark.x} ${mark.y} Tm`, `${nanumHex("☺", loadNanumPenFont().meta)} Tj`, "ET");
      return cmds;
    default:
      break;
  }
  return cmds;
}

function buildNanumFontObjects(meta: NanumMeta, ids: { font: number; desc: number; file: number; cid: number; cmap: number }, compressedLength: number, rawLength: number) {
  const widthList = meta.gidWidths.map((w) => Math.round((w / meta.unitsPerEm) * 1000));
  const wArray = `[0 [${widthList.join(" ")}]]`;
  const toUnicode = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 beginbfrange
<0000> <FFFF> <0000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
  return {
    [ids.file]: `<< /Length ${compressedLength} /Filter /FlateDecode /Length1 ${rawLength} >>`,
    [ids.desc]: `<< /Type /FontDescriptor /FontName /NanumPenScript /Flags 4 /FontBBox [-200 -300 1200 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 60 /FontFile2 ${ids.file} 0 R >>`,
    [ids.cid]: `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NanumPenScript /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${ids.desc} 0 R /W ${wArray} /DW 600 >>`,
    [ids.cmap]: `<< /Length ${toUnicode.length} >>\nstream\n${toUnicode}\nendstream`,
    [ids.font]: `<< /Type /Font /Subtype /Type0 /BaseFont /NanumPenScript /Encoding /Identity-H /DescendantFonts [${ids.cid} 0 R] /ToUnicode ${ids.cmap} 0 R >>`,
  };
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]!);
  return out;
}

function concatPdf(parts: Array<string | Uint8Array>): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (const part of parts) {
    const bytes = typeof part === "string" ? new TextEncoder().encode(part) : part;
    chunks.push(bytes);
    total += bytes.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function handGradedPdfBytes(
  pages: string[],
  nanum: { ttf: Uint8Array; meta: NanumMeta },
): Uint8Array {
  const objects = new Map<number | string, string | Uint8Array>();
  objects.set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>");
  const nanumIds = { font: 8, desc: 9, file: 10, cid: 11, cmap: 12 };
  const fontCompressed = zlibSync(nanum.ttf);
  for (const [id, body] of Object.entries(
    buildNanumFontObjects(nanum.meta, nanumIds, fontCompressed.length, nanum.ttf.length),
  )) {
    objects.set(Number(id), body);
  }
  objects.set(`stream-${nanumIds.file}`, fontCompressed);
  const kids: string[] = [];
  let next = 13;
  for (const stream of pages) {
    const contentId = next++;
    const pageId = next++;
    kids.push(`${pageId} 0 R`);
    objects.set(contentId, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R /F2 ${nanumIds.font} 0 R >> >> >>`,
    );
  }
  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objects.set(2, `<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(" ")}] >>`);
  const ids = [...objects.keys()].filter((key): key is number => typeof key === "number").sort((a, b) => a - b);
  const pieces: Array<string | Uint8Array> = ["%PDF-1.4\n"];
  const offsets: number[] = [];
  let length = new TextEncoder().encode("%PDF-1.4\n").length;
  for (const id of ids) {
    offsets[id] = length;
    const head = `${id} 0 obj\n`;
    pieces.push(head);
    length += new TextEncoder().encode(head).length;
    const body = objects.get(id)!;
    if (id === nanumIds.file) {
      const header = `${body}\nstream\n`;
      pieces.push(header);
      const streamBytes = objects.get(`stream-${nanumIds.file}`) as Uint8Array;
      pieces.push(bytesToLatin1(streamBytes));
      const suffix = "\nendstream";
      pieces.push(suffix);
      length += new TextEncoder().encode(header + suffix).length + streamBytes.length;
    } else {
      pieces.push(body);
      length += typeof body === "string" ? new TextEncoder().encode(body).length : body.length;
    }
    const tail = "\nendobj\n";
    pieces.push(tail);
    length += new TextEncoder().encode(tail).length;
  }
  const xrefAt = length;
  let xref = `xref\n0 ${ids.length + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= ids.length; id += 1) {
    xref += `${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  pieces.push(xref);
  pieces.push(`trailer\n<< /Size ${ids.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`);
  return concatPdf(pieces);
}

export function pageStream(parts: string[]): string {
  return parts.join("\n");
}

export function drawInkText(text: string, x: number, y: number, size = 14, meta?: NanumMeta): string[] {
  const m = meta ?? loadNanumPenFont().meta;
  return ["BT", `/F2 ${size} Tf`, `1 0 0 1 ${x} ${y} Tm`, `${nanumHex(text, m)} Tj`, "ET"];
}

export function drawBodyText(text: string, x: number, y: number, size = 12): string[] {
  return ["BT", `/F1 ${size} Tf`, `1 0 0 1 ${x} ${y} Tm`, `(${pdfEscape(pdfBodyText(text))}) Tj`, "ET"];
}

export function drawYellowHighlight(x: number, y: number, width: number, height: number): string[] {
  return [
    "q",
    "1 1 0 rg",
    `${x} ${y} ${width} ${height} re`,
    "f",
    "Q",
  ];
}

export function drawMarks(marks: HandGradedMark[], ink: PauGradeInkChoice): string[] {
  const out: string[] = [];
  for (const mark of marks) out.push(...markCommands(mark, ink));
  return out;
}