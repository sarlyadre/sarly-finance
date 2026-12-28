"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const AWAY = 10 * 60 * 1000;

/** A home screen app has no reload button and can sit in the background for
 *  days, so fetch fresh figures when it is reopened after a while. */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let left = 0;
    const change = () => {
      if (document.hidden) left = Date.now();
      else if (left && Date.now() - left > AWAY) router.refresh();
    };
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, [router]);
  return null;
}
