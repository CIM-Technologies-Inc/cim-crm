// Layout for the sign-in pages: a dark green brand panel and a white card with the CIM
// Technologies logo. On small screens the panel becomes a band above the card.
import Image from "next/image";

import { APP_FULL_NAME, APP_NAME } from "@/config/app";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="flex flex-col justify-between gap-8 bg-brand-dark px-6 py-6 text-white lg:w-[42%] lg:max-w-xl lg:p-14">
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl bg-white">
            <Image src="/brand/cim-mark.png" alt="" width={38} height={22} priority />
          </span>
          <span className="font-heading text-2xl font-semibold">{APP_NAME}</span>
        </div>
        <div className="hidden space-y-4 lg:block">
          <p className="font-heading text-4xl font-semibold leading-tight">{APP_FULL_NAME}</p>
          <p className="text-base leading-relaxed text-white/80">
            Plan campaigns, capture inquiries, follow up on leads and hand them to Sales, in one
            place.
          </p>
        </div>
        <div className="hidden gap-2.5 lg:flex" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-accent" />
          <span className="h-1.5 w-10 rounded-full bg-sage" />
          <span className="h-1.5 w-10 rounded-full bg-accent-warm" />
        </div>
      </aside>
      <main
        id="main"
        className="flex flex-1 items-start justify-center bg-surface px-4 py-10 sm:items-center"
      >
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-line bg-card p-6 sm:p-9">
          <Image
            src="/brand/cim-logo.png"
            alt="CIM Technologies, Inc."
            width={170}
            height={43}
            priority
          />
          {children}
        </div>
      </main>
    </div>
  );
}
