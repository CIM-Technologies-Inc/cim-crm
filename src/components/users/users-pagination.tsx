// The Users list's page controls. Pages live in the URL.
import { Pager } from "@/components/ui/pager";
import { userListHref, type UserListQuery } from "@/lib/users/list";

export function UsersPagination({ query, total }: { query: UserListQuery; total: number }) {
  return (
    <Pager
      label="Users pages"
      noun={["user", "users"]}
      page={query.page}
      pageSize={query.size}
      total={total}
      hrefFor={(page) => userListHref(query, { page })}
      sizeHrefFor={(size) => userListHref(query, { size, page: 1 })}
    />
  );
}
