import { closeSync, fchmodSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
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

function contextualError(message: string, cause: unknown): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(`${message}: ${(cause as Error).message}`, { cause });
  error.code = (cause as NodeJS.ErrnoException).code;
  return error;
}

function syncDirectory(directory: string): void {
  const descriptor = openSync(directory, "r");
  let failure: unknown;
  try { fsyncSync(descriptor); } catch (error) { failure = error; }
  try { closeSync(descriptor); } catch (error) { failure ??= error; }
  if (failure) throw failure;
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
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { nextId: 1, items: [] };
    throw contextualError(`Could not read inventory ${JSON.stringify(file)}`, error);
  }
  try {
    // Reject damaged bytes instead of silently replacing text before a later save.
    // Keep a BOM in the decoded text so JSON parsing retains its existing behavior.
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const data: unknown = JSON.parse(raw);
    validate(data);
    return data;
  } catch (error) {
    throw new Error(`Invalid inventory file ${file}: ${(error as Error).message}`);
  }
}

export function save(file: string, data: Inventory): void {
  const target = resolve(file);
  const parent = dirname(target);
  const temporary = join(parent, `.inventory-${randomUUID()}.tmp`);
  let descriptor: number | undefined;
  let ownsTemporary = false;
  let replaced = false;
  let stage = "validating and serializing data";
  try {
    validate(data);
    const serialized = JSON.stringify(data, null, 2) + "\n";
    stage = "inspecting the destination";
    let mode = 0o600;
    try {
      const existing = lstatSync(target);
      if (existing.isSymbolicLink()) {
        throw Object.assign(new Error("ELOOP: refusing to replace a symbolic link; use the real data-file path"), { code: "ELOOP" });
      }
      if (!existing.isFile()) {
        const code = existing.isDirectory() ? "EISDIR" : "EINVAL";
        throw Object.assign(new Error(`${code}: destination is not a regular file`), { code });
      }
      mode = existing.mode & 0o777;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    stage = "creating parent directories";
    const firstCreated = mkdirSync(parent, { recursive: true });
    stage = "creating a temporary file";
    descriptor = openSync(temporary, "wx", 0o600);
    ownsTemporary = true;
    stage = "writing the temporary file";
    writeFileSync(descriptor, serialized, "utf8");
    stage = "setting file permissions";
    fchmodSync(descriptor, mode);
    stage = "flushing the temporary file";
    fsyncSync(descriptor);
    stage = "closing the temporary file";
    const completed = descriptor;
    descriptor = undefined;
    closeSync(completed);
    stage = "replacing the inventory file";
    renameSync(temporary, target);
    ownsTemporary = false;
    replaced = true;
    // Flush the rename, plus newly created directory entries up to the first
    // pre-existing ancestor. This also covers a new nested inventory path.
    const lastDirectory = firstCreated ? dirname(firstCreated) : parent;
    for (let directory = parent; ; directory = dirname(directory)) {
      stage = `flushing directory ${JSON.stringify(directory)}`;
      syncDirectory(directory);
      if (directory === lastDirectory) break;
    }
  } catch (cause) {
    const cleanup: string[] = [];
    if (descriptor !== undefined) {
      try { closeSync(descriptor); } catch (error) { cleanup.push(`closing temporary file: ${(error as Error).message}`); }
    }
    if (ownsTemporary) {
      try { rmSync(temporary, { force: true }); }
      catch (error) { cleanup.push(`removing ${JSON.stringify(temporary)}: ${(error as Error).message}`); }
    }
    const error = contextualError(`Could not save inventory ${JSON.stringify(file)} while ${stage}`, cause);
    error.message += replaced
      ? ". Replacement completed, but durability could not be confirmed; inspect the file before retrying."
      : ". Inventory was not replaced.";
    if (cleanup.length) error.message += ` Cleanup also failed: ${cleanup.join("; ")}.`;
    throw error;
  }
}
