// Layout for the sign-in pages: a single centred card under a green band with the product name.
import { APP_FULL_NAME, APP_NAME } from "@/config/app";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-brand-primary px-4 py-3 text-white">
        <p className="font-semibold tracking-wide">
          {APP_NAME} <span className="font-normal text-white/80">· {APP_FULL_NAME}</span>
        </p>
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">
        <div className="w-full max-w-md rounded-lg border border-line bg-card p-6 shadow-sm sm:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
