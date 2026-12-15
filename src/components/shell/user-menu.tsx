// Current-user area in the header: the user's name and Sign out (kickoff §8.5).
import { LogOut } from "lucide-react";

import { signOut } from "@/lib/auth/actions";

export function UserMenu({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="hidden max-w-48 truncate sm:inline" title={name}>
        {name}
      </span>
      <form action={signOut}>
        <button
          type="submit"
          className="flex items-center gap-1 rounded px-2 py-1 text-sm hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <LogOut className="size-4" aria-hidden="true" />
          Sign out
        </button>
      </form>
    </div>
  );
}
