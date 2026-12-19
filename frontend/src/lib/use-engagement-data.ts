"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";

const channelName = "engagement-updates";

export function notifyEngagementUpdate() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage("refresh");
  channel.close();
}

export function useEngagementData<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const pending = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    return apiFetch<T>(path, { cache: "no-store", signal: request.signal })
      .then((result) => {
        if (request.signal.aborted) return;
        setData(result);
        setError(false);
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true);
      });
  }, [path]);

  useEffect(() => {
    void load();
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
    channel?.addEventListener("message", load);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void load();
    };
    window.addEventListener("pageshow", restore);
    if (!channel) window.addEventListener("focus", load);
    return () => {
      pending.current?.abort();
      channel?.close();
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", load);
    };
  }, [load]);

  return { data, error, load };
}
