// The Users list's page controls. Pages live in the URL.
import { Pager } from "@/components/ui/pager";
import { USERS_PAGE_SIZE, userListHref, type UserListQuery } from "@/lib/users/list";

export function UsersPagination({ query, total }: { query: UserListQuery; total: number }) {
  return (
    <Pager
      label="Users pages"
      noun={["user", "users"]}
      page={query.page}
      pageSize={USERS_PAGE_SIZE}
      total={total}
      hrefFor={(page) => userListHref(query, { page })}
    />
  );
}
