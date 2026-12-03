import type { Inventory, Item } from "./store.ts";

export type ImportEntry = Omit<Item, "id">;
export interface Change {
  action: "ADD" | "UPDATE" | "UNCHANGED";
  item: Item;
  before?: Item;
}
export interface ImportPlan {
  data: Inventory;
  changes: Change[];
  added: number;
  updated: number;
  unchanged: number;
}

// Build a new inventory in memory. Preview and commit use the same validated plan.
export function planImport(current: Inventory, entries: ImportEntry[]): ImportPlan {
  const data = { ...current, items: current.items.map(item => ({ ...item })) };
  const bySku = new Map<string, number>();
  data.items.forEach((item, index) => { if (item.sku !== undefined) bySku.set(item.sku, index); });
  const added = entries.filter(entry => entry.sku === undefined || !bySku.has(entry.sku)).length;
  if (added > Number.MAX_SAFE_INTEGER - data.nextId) {
    throw new Error("Not enough item IDs are available to import all rows.");
  }
  const changes: Change[] = [];
  for (const entry of entries) {
    const index = entry.sku === undefined ? undefined : bySku.get(entry.sku);
    if (index === undefined) {
      const item = { id: data.nextId++, ...entry };
      data.items.push(item);
      changes.push({ action: "ADD", item });
    } else {
      const before = data.items[index];
      const item = { ...before, ...entry };
      const action = before.name === item.name && before.quantity === item.quantity ? "UNCHANGED" : "UPDATE";
      data.items[index] = item;
      changes.push({ action, item, before });
    }
  }
  return {
    data, changes, added,
    updated: changes.filter(change => change.action === "UPDATE").length,
    unchanged: changes.filter(change => change.action === "UNCHANGED").length,
  };
}

export function importReport(plan: ImportPlan, dryRun: boolean): string {
  const heading = `${dryRun ? "Dry run" : "Imported"}: ${plan.added} added, ${plan.updated} updated, ${plan.unchanged} unchanged.`;
  const lines = plan.changes.map(({ action, item, before }) => {
    const identity = `SKU=${item.sku === undefined ? "(none)" : JSON.stringify(item.sku)} ID=${item.id}`;
    if (action === "UPDATE" && before) {
      return `${action} ${identity} name=${JSON.stringify(before.name)} -> ${JSON.stringify(item.name)} quantity=${before.quantity} -> ${item.quantity}`;
    }
    return `${action} ${identity} name=${JSON.stringify(item.name)} quantity=${item.quantity}`;
  });
  return [heading, ...lines].join("\n");
}
