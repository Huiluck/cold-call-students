import { unzipSync } from "fflate";
import type { ColumnMapping } from "./types";

export interface SheetGrid {
  name: string;
  rows: string[][];
}

export interface ParsedRow {
  className: string | null;
  name: string;
  studentNo: string | null;
  gender: string | null;
  groupName: string | null;
}

const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const clean = (value: string) =>
  value.replace(/\uFEFF/g, "").replace(/\u200B/g, "").trim();

export const normalizeClass = (value: string) =>
  clean(value)
    .replace(/\s+/g, "")
    .replace(/（/g, "(")
    .replace(/）/g, ")");

export const normalizeName = (value: string): string | null => {
  const text = clean(value);
  if (!text) return null;
  const name = /[\u4e00-\u9fff]/.test(text)
    ? text.replace(/\s+/g, "")
    : text.split(/\s+/).join(" ");
  if (!name || name.length > 40) return null;
  return name;
};

const hasCjk = (value: string) => /[\u4e00-\u9fff]/.test(value);

const decodeCsv = (bytes: Uint8Array): string => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("gb18030").decode(bytes);
  }
};

const detectDelimiter = (text: string): string => {
  const first = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const comma = (first.match(/,/g) ?? []).length;
  const tab = (first.match(/\t/g) ?? []).length;
  const semi = (first.match(/;/g) ?? []).length;
  if (tab > 0 && tab >= comma && tab >= semi) return "\t";
  if (semi > comma) return ";";
  return ",";
};

const parseCsv = (text: string, delimiter: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((cells) => cells.map((value) => value.trim()));
};

const colIndex = (ref: string): number => {
  const letters = ref.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!letters) return -1;
  let index = 0;
  for (const ch of letters) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index - 1;
};

const xmlText = (node: Element | undefined): string => {
  if (!node) return "";
  let out = "";
  const texts = node.getElementsByTagName("t");
  if (texts.length > 0) {
    for (const t of Array.from(texts)) out += t.textContent ?? "";
  } else {
    out = node.textContent ?? "";
  }
  return out;
};

const readXlsx = (bytes: Uint8Array): SheetGrid[] => {
  const files = unzipSync(bytes);
  const decode = (path: string) => {
    const data = files[path];
    return data ? new TextDecoder("utf-8").decode(data) : null;
  };
  const parse = (path: string) => {
    const text = decode(path);
    if (!text) return null;
    return new DOMParser().parseFromString(text, "application/xml");
  };

  const workbook = parse("xl/workbook.xml");
  if (!workbook) throw new Error("这个工作簿缺少 workbook.xml，无法读取");

  const shared: string[] = [];
  const sharedXml = parse("xl/sharedStrings.xml");
  if (sharedXml) {
    for (const si of Array.from(sharedXml.getElementsByTagName("si"))) {
      shared.push(xmlText(si));
    }
  }

  const rels = new Map<string, string>();
  const relXml = parse("xl/_rels/workbook.xml.rels");
  if (relXml) {
    for (const rel of Array.from(relXml.getElementsByTagName("Relationship"))) {
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target");
      if (id && target) rels.set(id, target);
    }
  }

  const sheets: SheetGrid[] = [];
  for (const sheet of Array.from(workbook.getElementsByTagName("sheet"))) {
    const name = sheet.getAttribute("name") ?? "Sheet";
    const rid = sheet.getAttribute("r:id") ?? sheet.getAttributeNS(REL_NS, "id") ?? "";
    const target = rels.get(rid);
    if (!target) continue;
    let path = target.replace(/\\/g, "/");
    if (path.startsWith("/")) path = path.slice(1);
    else if (!path.startsWith("xl/")) path = `xl/${path}`;
    path = path.replace(/\/\.\//g, "/").replace(/[^/]+\/\.\.\//g, "");

    const sheetXml = parse(path);
    if (!sheetXml) continue;

    const rows: string[][] = [];
    for (const rowNode of Array.from(sheetXml.getElementsByTagName("row"))) {
      const cells: string[] = [];
      for (const cell of Array.from(rowNode.getElementsByTagName("c"))) {
        const index = colIndex(cell.getAttribute("r") ?? "");
        if (index < 0) continue;
        const type = cell.getAttribute("t");
        let value = "";
        if (type === "inlineStr") {
          value = xmlText(cell.getElementsByTagName("is")[0]);
        } else {
          const v = cell.getElementsByTagName("v")[0];
          const raw = v?.textContent ?? "";
          if (type === "s") value = shared[Number(raw)] ?? "";
          else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
          else value = raw;
        }
        cells[index] = value;
      }
      while (cells.length > 0 && !cells[cells.length - 1]) cells.pop();
      rows.push(Array.from(cells, (value) => value ?? ""));
    }
    sheets.push({ name, rows });
  }
  if (sheets.length === 0) throw new Error("这个工作簿没有可读的工作表");
  return sheets;
};

export async function readRoster(fileName: string, bytes: Uint8Array): Promise<SheetGrid[]> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "csv" || ext === "txt") {
    const text = decodeCsv(bytes);
    return [{ name: "Sheet1", rows: parseCsv(text, detectDelimiter(text)) }];
  }
  if (ext === "xlsx") {
    return readXlsx(bytes);
  }
  if (ext === "ods" || ext === "xls") {
    throw new Error("浏览器演示模式只解析 .csv 与 .xlsx；.xls / .ods 请用桌面版");
  }
  throw new Error("请选择 .xlsx / .xls / .csv 名单");
}

export function pickSheet(grids: SheetGrid[], sheet: string | null): SheetGrid {
  if (sheet) {
    const found = grids.find((g) => g.name === sheet);
    if (found) return found;
  }
  return grids[0];
}

type Field = "class" | "name" | "no" | "gender" | "group";

const headerKind = (value: string): Field | null => {
  const h = clean(value).replace(/\s+/g, "").toLowerCase();
  if (!h) return null;
  if (["班级", "班别", "班级名称", "班", "class", "clazz"].includes(h)) return "class";
  if (["姓名", "名字", "名称", "学生姓名", "学生", "name"].includes(h)) return "name";
  if (["学号", "学籍号", "考号", "编号", "studentno", "student_no", "id"].includes(h)) return "no";
  if (["性别", "sex", "gender"].includes(h)) return "gender";
  if (["小组", "组别", "分组", "group"].includes(h)) return "group";
  return null;
};

const looksLikeClass = (value: string) => {
  const text = normalizeClass(value);
  return Boolean(text) && (text.includes("班") || text.toLowerCase().includes("class"));
};

const looksLikeName = (value: string) => {
  const name = normalizeName(value);
  if (!name) return false;
  return name.length >= 2 && name.length <= 12 && (hasCjk(name) || name.includes("·"));
};

export function detectHeaderRow(rows: string[][]): number | null {
  for (let index = 0; index < Math.min(rows.length, 5); index += 1) {
    const row = rows[index];
    const hasName = row.some((cell) => headerKind(cell) === "name");
    const hasClass = row.some((cell) => headerKind(cell) === "class");
    if (hasName && (hasClass || row.length <= 8)) return index;
  }
  const first = rows.find((row) => row.some((cell) => clean(cell)));
  if (first && first.length >= 2 && looksLikeClass(first[0]) && looksLikeName(first[1])) return null;
  return null;
}

export function headerFor(headerRow: number | null, rows: string[][]): string[] {
  if (headerRow === null) return ["班级", "姓名"];
  return rows[headerRow] ?? [];
}

export function suggestMapping(header: string[], hasHeader: boolean): ColumnMapping {
  if (!hasHeader) {
    return { className: 0, name: 1, studentNo: null, gender: null, groupName: null };
  }
  const mapping: ColumnMapping = {
    className: null,
    name: null,
    studentNo: null,
    gender: null,
    groupName: null,
  };
  header.forEach((cell, index) => {
    const kind = headerKind(cell);
    if (kind === "class" && mapping.className === null) mapping.className = index;
    if (kind === "name" && mapping.name === null) mapping.name = index;
    if (kind === "no" && mapping.studentNo === null) mapping.studentNo = index;
    if (kind === "gender" && mapping.gender === null) mapping.gender = index;
    if (kind === "group" && mapping.groupName === null) mapping.groupName = index;
  });
  if (mapping.name === null) {
    mapping.name = 1;
    if (mapping.className === null) mapping.className = 0;
  }
  return mapping;
}

export function parseRosterRows(
  rows: string[][],
  headerRow: number | null,
  mapping: ColumnMapping,
  max = 500,
): ParsedRow[] {
  const start = headerRow === null ? 0 : headerRow + 1;
  const out: ParsedRow[] = [];
  for (const row of rows.slice(start)) {
    if (!row.some((cell) => clean(cell))) continue;
    if (out.length >= max) break;
    const get = (index: number | null) => {
      if (index === null) return null;
      const value = row[index];
      return value && value.trim() ? value.trim() : null;
    };
    const name = get(mapping.name);
    const normalized = name ? normalizeName(name) : null;
    if (!normalized) continue;
    const className = mapping.className === null ? null : get(mapping.className);
    out.push({
      className: className ? normalizeClass(className) || null : null,
      name: normalized,
      studentNo: get(mapping.studentNo),
      gender: get(mapping.gender),
      groupName: get(mapping.groupName),
    });
  }
  return out;
}

export function groupRoster(
  students: ParsedRow[],
  fallback: string | null,
): { name: string; rows: ParsedRow[] }[] {
  const groups = new Map<string, ParsedRow[]>();
  const fallbackName = fallback ? normalizeClass(fallback) : "";
  for (const student of students) {
    const name = student.className || fallbackName || "未分班";
    const list = groups.get(name) ?? [];
    list.push(student);
    groups.set(name, list);
  }
  return [...groups.entries()]
    .map(([name, rows]) => ({ name, rows }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh"));
}
