export class UsageError extends Error {}

export function argumentCount(args: string[], minimum: number, maximum: number, usage: string): void {
  if (args.length < minimum || args.length > maximum) throw new UsageError(`Usage: ${usage}`);
}

export function integer(text: string, label: string, minimum = 0): number {
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < minimum) {
    throw new UsageError(`${label} must be a whole number from ${minimum} to ${Number.MAX_SAFE_INTEGER}; received ${JSON.stringify(text)}.`);
  }
  return Number(text);
}

export function nonblankText(text: string, label: string): string {
  if (!text.trim()) throw new UsageError(`${label} cannot be blank or whitespace-only.`);
  if (/[\u0000-\u001f\u007f]/.test(text)) {
    throw new UsageError(`${label} cannot contain control characters (such as tabs or newlines).`);
  }
  return text.trim();
}

export function filePath(text: string, label: string): string {
  if (!text.trim()) throw new UsageError(`${label} must not be blank or whitespace-only.`);
  if (text.includes("\0")) throw new UsageError(`${label} cannot contain a NUL character.`);
  return text;
}
