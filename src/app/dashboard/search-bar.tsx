"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

export function SearchBar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function handleChange(value: string, immediate = false) {
    window.clearTimeout(timer.current);
    if (value && !immediate) {
      timer.current = window.setTimeout(() => handleChange(value, true), 250);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (value) {
      params.set("q", value);
    } else {
      params.delete("q");
    }
    startTransition(() => {
      router.replace(`/dashboard${params.size ? `?${params}` : ""}`, {
        scroll: false,
      });
    });
  }

  return (
    <div className="relative">
      <svg
        className={`pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 ${
          isPending ? "text-accent" : "text-faint"
        }`}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        defaultValue={searchParams.get("q") ?? ""}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) handleChange(e.currentTarget.value, true);
        }}
        placeholder="Search projects…"
        aria-label="Search projects"
        className="w-full rounded-lg border border-edge bg-card py-2.5 pl-10 pr-3.5 text-sm text-body placeholder:text-faint outline-none transition focus:border-accent focus:ring-2 focus:ring-accent-soft"
      />
    </div>
  );
}
