// Search and filters for the Users list. A plain GET form: the options live in the URL, so
// links, the Back button and refresh keep them, and it works before JavaScript loads.
import Form from "next/form";
import Link from "next/link";
import { Search } from "lucide-react";

import type { RoleOption, UserListQuery } from "@/lib/users/list";

const controlClass =
  "block w-full rounded-lg border border-line-strong bg-card px-3 py-2 text-sm text-ink " +
  "focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand";

export function UsersToolbar({ query, roles }: { query: UserListQuery; roles: RoleOption[] }) {
  const filtered = Boolean(query.search || query.roleId || query.status);
  return (
    <Form
      action="/admin/users"
      role="search"
      aria-label="Search and filter users"
      className="flex flex-wrap items-end gap-3"
    >
      <div className="min-w-56 flex-1 space-y-1">
        <label htmlFor="users-q" className="block text-sm font-medium text-ink">
          Search
        </label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
          />
          <input
            id="users-q"
            name="q"
            type="search"
            defaultValue={query.search}
            maxLength={100}
            placeholder="Name or email"
            className={`${controlClass} pl-9`}
          />
        </div>
      </div>
      <div className="w-48 space-y-1">
        <label htmlFor="users-role" className="block text-sm font-medium text-ink">
          Role
        </label>
        <select
          id="users-role"
          name="role"
          defaultValue={query.roleId ?? ""}
          className={controlClass}
        >
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className="w-40 space-y-1">
        <label htmlFor="users-status" className="block text-sm font-medium text-ink">
          Status
        </label>
        <select
          id="users-status"
          name="status"
          defaultValue={query.status ?? ""}
          className={controlClass}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
        </select>
      </div>
      {/* Keep the current sort; a new search starts again at page 1. */}
      {query.sort !== "name" && <input type="hidden" name="sort" value={query.sort} />}
      {query.desc && <input type="hidden" name="dir" value="desc" />}
      <button
        type="submit"
        className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        Apply
      </button>
      {filtered && (
        <Link
          href="/admin/users"
          className="py-2 text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
        >
          Clear filters
        </Link>
      )}
    </Form>
  );
}
