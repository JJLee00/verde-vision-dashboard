"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function CatalogRefresh({version}:{version:string}) {
  const router = useRouter();
  useEffect(() => {
    let checking = false;
    const controller = new AbortController();
    async function check() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch("/api/terra/catalog",{cache:"no-store", signal:controller.signal});
        if (response.ok && (await response.json()).version !== version) router.refresh();
      } catch {
        // Recheck when the dashboard comes back online.
      } finally {
        checking = false;
      }
    }
    const timer = setInterval(check,30000);
    document.addEventListener("visibilitychange",check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange",check);
    };
  },[version,router]);
  return null;
}
