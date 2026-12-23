// Rows per page for the long lists (Users, Campaigns, Change History). The choice lives in
// the URL as ?size=50; anything else falls back to the default. The database functions
// accept up to 100 rows a page.
export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

export function parsePageSize(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE;
}
