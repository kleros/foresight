import { useSyncExternalStore } from "react";

import { useQueryClient } from "@tanstack/react-query";

/** The query `useIndexerBehind` polls. */
export const indexerBehindKey = ["indexer-behind"] as const;

/** Whether the last indexer-lag read failed. Watches the cache rather than observing, so it never starts a read. */
export function useIndexerLagUnread(): boolean {
  const cache = useQueryClient().getQueryCache();
  return useSyncExternalStore(
    (onChange) => cache.subscribe(onChange),
    () => cache.find({ queryKey: indexerBehindKey, exact: true })?.state.status === "error",
    () => false,
  );
}
