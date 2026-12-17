// Small helpers for settings, safe in browser and server code.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a value has the shape of a database id. */
export function isId(value: string): boolean {
  return UUID.test(value);
}

/** "8 hours", "1 hour", or the bare number when the setting has no unit. */
export function formatSettingValue(value: number, unit: string | null): string {
  if (!unit) return String(value);
  return `${value} ${value === 1 && unit.endsWith("s") ? unit.slice(0, -1) : unit}`;
}
