import "server-only";
import ExcelJS from "exceljs";
import { cellValue } from "../pcf/factor-import";
import { MAX_IMPORT_ROWS, parseCsv, type Cell } from "./item-import";

export class ImportFileError extends Error {}

const toCell = (v: unknown): Cell => {
  const raw = cellValue(v);
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (typeof raw === "object") return null; // fx fejlværdier (#DIV/0!)
  const s = String(raw).trim();
  return s === "" ? null : s;
};

/** Første ark med indhold i en .xlsx-fil, eller en .csv-fil, som rækker af celler (tomme rækker fjernet) */
export async function readImportFile(file: File): Promise<Cell[][]> {
  const name = file.name.toLowerCase();
  let rows: Cell[][];
  if (name.endsWith(".csv") || name.endsWith(".txt") || file.type === "text/csv") {
    const buf = Buffer.from(await file.arrayBuffer());
    const utf8 = buf.toString("utf8");
    // Excel gemmer ofte CSV i Windows-1252; ugyldig UTF-8 giver erstatningstegn
    rows = parseCsv(utf8.includes("�") ? new TextDecoder("windows-1252").decode(buf) : utf8);
  } else if (name.endsWith(".xls")) {
    throw new ImportFileError("Det gamle .xls-format understøttes ikke. Gem filen som .xlsx eller .csv i Excel.");
  } else {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load((await file.arrayBuffer()) as ArrayBuffer);
    } catch {
      throw new ImportFileError("Filen kunne ikke læses. Upload en .xlsx- eller .csv-fil.");
    }
    const ws = wb.worksheets.find((w) => w.actualRowCount > 0);
    if (!ws) throw new ImportFileError("Regnearket er tomt.");
    rows = [];
    for (let r = 1; r <= ws.rowCount; r++) {
      const values = ws.getRow(r).values as unknown[];
      const row = Array.from({ length: Math.max(0, values.length - 1) }, (_, i) => toCell(values[i + 1]));
      if (row.some((c) => c !== null)) rows.push(row);
    }
  }
  if (rows.length === 0) throw new ImportFileError("Filen indeholder ingen rækker.");
  if (rows.length > MAX_IMPORT_ROWS + 1) throw new ImportFileError(`Filen har ${rows.length.toLocaleString("da-DK")} rækker. Der kan højst importeres ${MAX_IMPORT_ROWS.toLocaleString("da-DK")} ad gangen.`);
  return rows;
}
