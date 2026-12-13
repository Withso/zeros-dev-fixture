import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

export function tempFile(name = "todo.json"): string {
  const dir = mkdtempSync(join(tmpdir(), "todo-test-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, name);
}
