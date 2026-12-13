import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

export function fixture(t: TestContext): { directory: string; file: string } {
  const directory = mkdtempSync(join(tmpdir(), "inventory-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, file: join(directory, "inventory.json") };
}
