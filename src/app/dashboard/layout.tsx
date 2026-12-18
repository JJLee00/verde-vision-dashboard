import { canUseTerra } from "@/lib/terra-admin";
import Link from "next/link";
import { DashboardNav } from "./nav";
import { SignOutButton } from "./sign-out-button";
import { DashboardChrome } from "./chrome";

function Brand({ stacked = false }: { stacked?: boolean }) {
  if (stacked) {
    return (
      <Link
        href="/dashboard"
        aria-label="Verde Vision"
        className="block text-center"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/verde-vision-mark.png"
          alt="Verde Vision"
          className="mx-auto w-[88px] object-contain"
        />
      </Link>
    );
  }
  return (
    <Link
      href="/dashboard"
      aria-label="Verde Vision"
      className="flex items-center gap-2.5"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/verde-vision-mark.png"
        alt=""
        className="h-9 w-9 object-contain"
      />
      <span className="text-[0.8rem] font-bold uppercase tracking-[0.2em] text-ink">
        Verde Vision
      </span>
    </Link>
  );
}

function InternalTools({ horizontal = false }: { horizontal?: boolean }) {
  return (
    <nav aria-label="Internal tools" className={horizontal
      ? "ml-3 flex items-center gap-1 border-l border-rule pl-4 pr-5"
      : "border-t border-rule py-4"}>
      <h2 className={`text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted ${horizontal ? "" : "mb-2 px-3.5"}`}>
        Internal tools
      </h2>
      <Link href="/dashboard/terra" prefetch={false}
        className="flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-muted transition hover:bg-card-hover hover:text-ink">
        <svg aria-hidden="true" className="h-[18px] w-[18px] text-accent" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 21v-8M12 16C5 16 3 12 3 7c6 0 9 4 9 9Zm0-4c0-6 3-9 9-9 0 6-3 9-9 9ZM6 21h12" />
        </svg>
        Terra
      </Link>
      <Link href="/dashboard/terra/queue" prefetch={false}
        className="flex items-center gap-3 whitespace-nowrap rounded-lg px-3.5 py-2.5 text-sm font-medium text-muted hover:bg-card-hover hover:text-ink">
        <svg aria-hidden="true" className="h-[18px] w-[18px] text-accent" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 21V9l9-6 9 6v12H3ZM8 21V9l4-6 4 6v12M3 10h18" />
        </svg>
        Greenhouse queue
      </Link>
    </nav>
  );
}

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const terra = await canUseTerra();
  return (
    <div className="min-h-screen lg:flex">
      <DashboardChrome>
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col overflow-y-auto border-r border-rule bg-card/50 px-4 py-6 lg:flex">
          <div className="flex-1 pb-4 pt-3">
            <p className="mb-3 px-3.5 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-faint">
              Menu
            </p>
            <DashboardNav />
          </div>
          {terra && <InternalTools />}
          <div className="border-t border-rule pt-3">
            <SignOutButton />
          </div>
        </aside>

        <header className="sticky top-0 z-20 border-b border-rule bg-paper/95 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between px-4 pt-4">
            <Brand />
          </div>
          <div className="relative">
            <div className="overflow-x-auto px-3 py-2">
              <div className="flex w-max items-center">
                <DashboardNav horizontal />
                {terra && <InternalTools horizontal />}
              </div>
            </div>
            <div className="pointer-events-none absolute right-0 top-0 h-full w-8 bg-gradient-to-l from-paper to-transparent" />
          </div>
        </header>
      </DashboardChrome>

      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
