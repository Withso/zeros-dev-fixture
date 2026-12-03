import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export interface Item {
  id: number;
  sku?: string;
  name: string;
  quantity: number;
}

export interface Inventory {
  nextId: number;
  items: Item[];
}

function validate(value: unknown): asserts value is Inventory {
  const data = value as Inventory | null;
  if (!data || !Number.isSafeInteger(data.nextId) || data.nextId < 1 || !Array.isArray(data.items)) {
    throw new Error("expected a positive nextId and an items array");
  }
  const ids = new Set<number>();
  const skus = new Set<string>();
  for (const item of data.items) {
    if (!item || !Number.isSafeInteger(item.id) || item.id < 1 || item.id >= data.nextId ||
        ids.has(item.id) || typeof item.name !== "string" || !item.name.trim() ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 0) {
      throw new Error("invalid item fields, duplicate ID, or nextId would reuse an ID");
    }
    ids.add(item.id);
    if (item.sku !== undefined) {
      if (typeof item.sku !== "string" || !item.sku.trim() || item.sku !== item.sku.trim() ||
          /[\u0000-\u001f\u007f]/.test(item.sku) || skus.has(item.sku)) {
        throw new Error("item SKU must be a unique, nonblank, trimmed string without control characters");
      }
      skus.add(item.sku);
    }
  }
}

export function load(file: string): Inventory {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { nextId: 1, items: [] };
    throw error;
  }
  try {
    const data: unknown = JSON.parse(raw);
    validate(data);
    return data;
  } catch (error) {
    throw new Error(`Invalid inventory file ${file}: ${(error as Error).message}`);
  }
}

export function save(file: string, data: Inventory): void {
  validate(data);
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}
