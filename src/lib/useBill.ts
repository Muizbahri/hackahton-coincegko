"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Bill } from "@/types/bill";

export function useBill(id: string, pollMs = 0) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [ataCheckUnavailable, setAtaCheckUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await api.getBill(id);
      setBill(res.bill);
      setAtaCheckUnavailable(Boolean(res.ataCheckUnavailable));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load bill");
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const res = await api.getBill(id);
        if (!active) return;
        setBill(res.bill);
        setAtaCheckUnavailable(Boolean(res.ataCheckUnavailable));
        setError(null);
      } catch (e) {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Could not load bill");
      }
    };

    void run();
    if (!pollMs) return () => { active = false; };
    const timer = setInterval(() => void run(), pollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id, pollMs]);

  return { bill, ataCheckUnavailable, error, refresh, setBill };
}
