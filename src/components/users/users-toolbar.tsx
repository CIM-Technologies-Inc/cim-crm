// Search and filters for the Users list. A plain GET form: the options live in the URL, so
// links, the Back button and refresh keep them. The dropdowns apply as soon as they change;
// Enter applies the search. The Apply button is for keyboards and browsers without JavaScript.
import Form from "next/form";
import Link from "next/link";
import { Search } from "lucide-react";

import { buttonClass } from "@/components/ui/button";
import { controlClass } from "@/components/ui/select";
import { DEFAULT_PAGE_SIZE } from "@/lib/paging";
import type { RoleOption, UserListQuery } from "@/lib/users/list";

import { AutoSubmitSelect } from "./auto-submit-select";

export function UsersToolbar({ query, roles }: { query: UserListQuery; roles: RoleOption[] }) {
  const filtered = Boolean(query.search || query.roleId || query.status);
  return (
    <Form
      action="/admin/users"
      role="search"
      aria-label="Search and filter users"
      className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
    >
      <div className="relative col-span-2 sm:w-80 sm:flex-none">
        <label htmlFor="users-q" className="sr-only">
          Search users
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        <input
          id="users-q"
          name="q"
          type="search"
          defaultValue={query.search}
          maxLength={100}
          placeholder="Search name, email or position"
          className={`${controlClass} pl-9`}
        />
      </div>
      <div className="sm:w-48">
        <label htmlFor="users-role" className="sr-only">
          Role
        </label>
        <AutoSubmitSelect id="users-role" name="role" defaultValue={query.roleId ?? ""}>
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </AutoSubmitSelect>
      </div>
      <div className="sm:w-44">
        <label htmlFor="users-status" className="sr-only">
          Status
        </label>
        <AutoSubmitSelect id="users-status" name="status" defaultValue={query.status ?? ""}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
        </AutoSubmitSelect>
      </div>
      {/* Keep the current sort; a new search starts again at page 1. */}
      {query.sort !== "name" && <input type="hidden" name="sort" value={query.sort} />}
      {query.desc && <input type="hidden" name="dir" value="desc" />}
      {query.size !== DEFAULT_PAGE_SIZE && <input type="hidden" name="size" value={query.size} />}
      <button type="submit" className={`${buttonClass.secondary} sr-only focus:not-sr-only`}>
        Apply
      </button>
      {filtered && (
        <Link
          href="/admin/users"
          className="col-span-2 py-2 text-sm font-medium text-brand underline-offset-2 hover:underline sm:col-span-1 sm:px-2"
        >
          Clear filters
        </Link>
      )}
    </Form>
  );
}
