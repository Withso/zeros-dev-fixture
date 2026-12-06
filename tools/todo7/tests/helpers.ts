import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

export function tempFile(name = "todos.json"): string {
  const dir = mkdtempSync(join(tmpdir(), "todo7-test-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, name);
}
