import { readFileSync } from "node:fs";
import { parseCsv } from "../csv.ts";
import { load, save } from "../store.ts";
import { importReport, planImport } from "../import-plan.ts";
import type { ImportEntry } from "../import-plan.ts";
import { argumentCount, filePath, integer, nonblankText, UsageError } from "../validation.ts";

export function importCsv(args: string[], path: string, literalFrom = args.length): string {
  let dryRun = false;
  const positional: string[] = [];
  args.forEach((arg, index) => {
    if (index < literalFrom && arg === "--dry-run") {
      if (dryRun) throw new UsageError("--dry-run may only be specified once.");
      dryRun = true;
    } else if (index < literalFrom && arg.startsWith("--")) {
      throw new UsageError(`Unknown import option ${JSON.stringify(arg)}. Use --dry-run to preview, or -- before a literal filename.`);
    } else positional.push(arg);
  });
  argumentCount(positional, 1, 1, "import <csv-file> [--dry-run] (CSV header: name,quantity or sku,name,quantity)");
  const source = filePath(positional[0], "CSV file path");
  const bytes = readFileSync(source);
  let entries: ImportEntry[];
  let hasSkus = false;
  try {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error("input must be valid UTF-8; no items were imported");
    }
    const [header, ...rows] = parseCsv(text);
    hasSkus = JSON.stringify(header) === JSON.stringify(["sku", "name", "quantity"]);
    if (!hasSkus && JSON.stringify(header) !== JSON.stringify(["name", "quantity"])) {
      throw new Error("row 1: expected header name,quantity or sku,name,quantity");
    }
    const skus = new Set<string>();
    entries = rows.map((row, index) => {
      const location = `row ${index + 2}`;
      const width = hasSkus ? 3 : 2;
      if (row.length !== width) throw new Error(`${location}: expected exactly ${width} fields (${hasSkus ? "sku,name,quantity" : "name,quantity"})`);
      const offset = hasSkus ? 1 : 0;
      // Blank SKU cells represent older, unkeyed entries and always append.
      const sku = hasSkus && row[0] !== "" ? nonblankText(row[0], `${location}: SKU`) : undefined;
      if (sku !== undefined) {
        if (skus.has(sku)) throw new Error(`${location}: duplicate SKU ${JSON.stringify(sku)}`);
        skus.add(sku);
      }
      return {
        ...(sku === undefined ? {} : { sku }),
        name: nonblankText(row[offset], `${location}: Item name`),
        quantity: integer(row[offset + 1], `${location}: Quantity`),
      };
    });
  } catch (error) {
    throw new Error(`Invalid CSV file ${source}: ${(error as Error).message}`);
  }
  const plan = planImport(load(path), entries);
  if (!dryRun && (plan.added || plan.updated)) save(path, plan.data);
  if (dryRun || hasSkus) return importReport(plan, dryRun);
  return `Imported ${entries.length} items.`;
}
