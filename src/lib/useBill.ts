"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Bill } from "@/lib/types";

export function useBill(id: string, pollMs = 0) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try { setBill(await api.getBill(id)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load bill"); }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    if (!pollMs) return;
    const t = setInterval(refresh, pollMs);
    return () => clearInterval(t);
  }, [refresh, pollMs]);

  return { bill, error, refresh, setBill };
}
