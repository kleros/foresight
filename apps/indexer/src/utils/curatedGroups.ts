import type { SessionGroupRef } from "@foresight/session-metadata";

/** Groups for sessions whose metadata has no group field and cannot change, keyed by lowercase parent market. */
export const CURATED_GROUPS: Readonly<Record<string, SessionGroupRef>> = {
  // Devcon 8, sessions 13, 14 and 15 on Gnosis
  "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c": { key: "devcon-8", title: "Devcon 8 events", index: 0, count: 3 },
  "0xad66d2f7df4a6c6f2057c8eee61d620ec4387a44": { key: "devcon-8", title: "Devcon 8 events", index: 1, count: 3 },
  "0x2156d7c5ff280c87f0c9690c0f20a9a8f984a9e9": { key: "devcon-8", title: "Devcon 8 events", index: 2, count: 3 },
};
