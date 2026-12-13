/**
 * TEMPORARY curation of the homepage listing until test sessions stop landing on the
 * production indexer: hidden sessions, and legacy sessions this indexer never saw.
 */
import type { Address } from "viem";

import type { SessionSummary } from "../types";
import type { SessionFilters } from "./listing";

/** Indexed sessions the homepage leaves out, lowercase as the indexer stores them. */
export const HIDDEN_PARENT_MARKETS: Address[] = [
  "0x8c56c7f9e95162661842c272c7acaf1693062ec3",
  "0xbaccc4e1819673eb0d24fc08db6d874c91b65a6d",
  "0xc46396cbd6ff7518eb9acf3e46aa46085ab96a9a",
  "0x14d223616afb357ded86b76b290f75681354ef10",
  "0x187dd0d53a8d1408e24d2f6ef6f2e3c106cf7207",
  "0x34a9221d5762d2989b3897b1fb026e58cab1384e",
  "0x1d18bc5565cdd3e91e1cfc032a425e0dcc839f50",
  "0xfecac5e743fff8768a70226c9a62e0057d3ae7dc",
  "0x261f3736aef85d3644bcb1f2309e5d706bcf5ab5",
  "0x5bc3e2a586f1dc5372c148d191a94b792553571c",
  "0x5d18ae05fd459e5044b485e8352bbaa37770d29d",
  "0x3085fa779b2cf38bce354a2555072740fc906ef6",
  "0x8aee198e259d39710d5c32ee4aaed3aab515937a",
  "0x4f083011fea09312251ffd1af409a8ddfefe471c",
  "0x2cdfa731f07d49c75ed6875d67f718beb87ea32a",
  "0xaac2218770d499138e8192c6db64ffbd4f6bb27a",
  "0x22689c485a1e1fdc14df9c78e238448c342030e1",
  "0xa2e96fd8de04e54eb7e0a1f9eea2e0006ad28259",
  "0x5957d01cf21a8c388ec82968514a005badbbdd8c",
  "0x6d3649a51ba547c883fe5e843c7ac621179d0c51",
  "0x4a083c1ec87c4c372bf4f3be259cbcbc92836c24",
  "0x7737402229ac2de2f211b2067c56c6a5002e21f7",
  "0xc76d5df417da9878d834057138cb6eeeff8c3989",
  "0x4ea2a9d4aa984cf1256da6f6c180a6732e01d888",
  "0x9bf89ef7e21db5be8c1dd00d9b6ada1361b7058b",
  "0x79feb32fdd8eff0fb8f18c121e462f1d2e4314d2",
  "0x997be22ac810cea6cfbab65aaefd3b8d5d2bf9c4",
  "0xa7c0f15c9325d99f9cf1f922a8d04cad0670ee1a",
  "0x2bb7b842bb6d678730a6d63910cad47f01af98a4",
  "0xe6060b9444dd8c8aaecd98a02819939d1e4d0c60",
  "0x6e0fbfb95796290e6a5a9e2bbb16954723076d91",
  "0x5da11ec40715c808c6328a0f3d5c3e026b4ac958",
  "0x54b2176e1243686c6b2e91902ec097878f7f79ee",
  "0x41e3a69ac00a2bf631f5dc88aadb385d6803b507",
  "0xbcbf280e6afcb0737003268cca811670ebc064e4",
  "0xb7695430c66444e371e33fba175f31867f9078e0",
  "0xb75500f67a6c74bf957b9f82b01c369b65269a60",
  "0xee911f6acbe0557a8d11c1604c65f203284cb9c0",
];

/** Indexed sessions first traded on the legacy futarchy-ui, whose trade wallets this app cannot read. */
const LEGACY_APP_HREFS: Record<string, string> = {
  "0xf094a219f85fc9880362fe096bd489bccb9b5359": "https://devcon-satisfaction.foresight.kleros.io",
  "0xd1d81ec6c50cac45c9930f31f837b62eedfaefc4": "https://devcon-attendance.foresight.kleros.io",
};

export const legacyAppHref = (parentMarket: string): string | undefined => LEGACY_APP_HREFS[parentMarket.toLowerCase()];

const MOVIES_QUESTION = "If watched, what percentile score would Clément give to the movie?";

interface LegacySession extends SessionSummary {
  /** Unix seconds; the end of trading on the legacy deployment. */
  endTime: number;
}

/** Movies sessions deployed before this indexer; their cards open the legacy futarchy-ui. */
const LEGACY_SESSIONS: LegacySession[] = [
  {
    id: "legacy-movies-s3",
    parentMarket: "0xacc15cfa0f4ae4932b12ab14595941285098436a",
    name: "Movies Experiment - Session 3",
    branchCount: 20,
    heroUri: "/legacy/movies-r3-banner.webp",
    href: "https://movies-r3.foresight.kleros.io",
    endTime: 1790812740,
  },
  {
    id: "legacy-movies-s2",
    parentMarket: "0x6b182ffe23a9df5f5bfb2e9b6b4ce5716e84ab1f",
    name: "Movies Experiment - Session 2",
    branchCount: 20,
    heroUri: "/legacy/movies-r2-banner.webp",
    href: "https://movies-r2.foresight.kleros.io",
    endTime: 1783209600,
  },
  {
    id: "legacy-movies-s1",
    parentMarket: "0x6f7ae2815e7e13c14a6560f4b382ae78e7b1493e",
    name: "Movies Experiment",
    branchCount: 16,
    heroUri: "/legacy/movies-banner.webp",
    href: "https://movies.foresight.kleros.io",
    endTime: 1775239200,
  },
].map((session) => ({
  ...session,
  parentMarket: session.parentMarket as Address,
  deployer: "0x0000000000000000000000000000000000000000",
  description: MOVIES_QUESTION,
  iconUri: "/legacy/movie-icon.png",
  closesAt: null,
  branchNoun: "Movies",
  keyword: `${session.name} ${MOVIES_QUESTION}`.toLowerCase(),
}));

/** @param boundary seconds since the epoch, from `boundarySeconds`. */
export function legacySessions({ query, state }: SessionFilters, boundary: number): SessionSummary[] {
  const term = query.trim().toLowerCase();

  return LEGACY_SESSIONS.filter(
    ({ keyword, endTime }) => keyword.includes(term) && (state === "all" || (state === "open") === endTime > boundary),
  ).map(({ endTime, ...session }) => ({ ...session, tradingEndsAt: new Date(endTime * 1000) }));
}
