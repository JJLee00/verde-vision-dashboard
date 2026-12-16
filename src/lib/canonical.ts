/**
 * A value as one string, object keys sorted at every level: two values are
 * the same JSON exactly when these are equal.
 *
 * Not JSON.stringify: a design read back out of jsonb has its keys in
 * Postgres's order, not the order Swift encoded them, so a plain stringify
 * calls every stored design different from the one that was sent.
 *
 * A key that's undefined isn't in the JSON, so it isn't here either.
 */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(",")}}`;
}
