import type { DisplayBlock, SessionMetadataDocument } from "@foresight/session-metadata";
import { Contract, JsonRpcProvider, parseEther } from "ethers";
import { task, types } from "hardhat/config";
import type { HardhatRuntimeEnvironment } from "hardhat/types";

import { atlasLogin, atlasUpload } from "./atlas";

const DAY_IN_SECONDS = 24 * 60 * 60;
/** Children per deploySessionChildBatch call; a whole 27-event session does not fit one block. */
const CHILD_BATCH = 6;
/** Seer's Reality template for a multi-select question. */
const MULTI_SELECT_TEMPLATE = 3n;

const FACTORY_ABI = [
  "function sessionCount() view returns (uint256)",
  "function getSession(uint256) view returns (tuple(address deployer, address parentMarket, address[] childMarkets, uint64 openedAt, uint64 completedAt, uint256 expectedChildCount, string metadataUri))",
];
const MARKET_ABI = [
  "function marketName() view returns (string)",
  "function outcomes(uint256) view returns (string)",
  "function templateId() view returns (uint256)",
  "function lowerBound() view returns (uint256)",
  "function upperBound() view returns (uint256)",
];

interface CopyGroupArgs {
  parents: string;
  title: string;
  sourceRpc: string;
  gateway: string;
  atlasUrl: string;
  days: number;
  liquidity: boolean;
  key?: string;
  from: number;
}

interface SourceSession {
  question: string;
  multi: boolean;
  outcomes: string[];
  children: { marketName: string; lowerBound: bigint; upperBound: bigint }[];
  document: SessionMetadataDocument;
}

/** Reads each parent's session from the source chain's factory, which shares this network's address. */
async function readSources(args: CopyGroupArgs, factoryAddress: string, parents: string[]): Promise<SourceSession[]> {
  const source = new JsonRpcProvider(args.sourceRpc);
  const factory = new Contract(factoryAddress, FACTORY_ABI, source);
  const count = Number(await factory.getFunction("sessionCount")());
  const byParent = new Map<string, { parentMarket: string; childMarkets: string[]; metadataUri: string }>();
  for (let id = count - 1; id >= 0 && byParent.size < parents.length; id--) {
    const session = await factory.getFunction("getSession")(id);
    const parent = (session.parentMarket as string).toLowerCase();
    if (parents.includes(parent)) byParent.set(parent, session);
  }

  const sources: SourceSession[] = [];
  for (const parent of parents) {
    const session = byParent.get(parent);
    if (!session) throw new Error(`No session on the source factory has parent ${parent}`);
    const market = new Contract(parent, MARKET_ABI, source);
    const childAddresses = session.childMarkets as string[];
    const outcomes: string[] = [];
    for (const index of childAddresses.keys()) outcomes.push(await market.getFunction("outcomes")(index));
    const children = [];
    for (const address of childAddresses) {
      const child = new Contract(address, MARKET_ABI, source);
      children.push({
        marketName: (await child.getFunction("marketName")()) as string,
        lowerBound: (await child.getFunction("lowerBound")()) as bigint,
        upperBound: (await child.getFunction("upperBound")()) as bigint,
      });
    }
    const response = await fetchRetrying(gatewayUrl(args.gateway, session.metadataUri));
    sources.push({
      question: (await market.getFunction("marketName")()) as string,
      multi: ((await market.getFunction("templateId")()) as bigint) === MULTI_SELECT_TEMPLATE,
      outcomes,
      children,
      document: (await response.json()) as SessionMetadataDocument,
    });
  }
  return sources;
}

/** `ipfs://cid/path` and `/ipfs/cid/path` both resolve under the gateway's `/ipfs/`. */
const gatewayUrl = (gateway: string, uri: string) =>
  `${gateway}/ipfs/${uri.replace(/^ipfs:\/\//, "").replace(/^\/ipfs\//, "")}`;

const isIpfs = (uri: string) => uri.startsWith("ipfs://") || uri.startsWith("/ipfs/");

/** Copies every ipfs image the document names to mock-atlas, and points the document at the copies. */
async function rehostImages(
  args: CopyGroupArgs,
  token: string,
  document: SessionMetadataDocument,
): Promise<SessionMetadataDocument> {
  const copied = new Map<string, string>();
  const rehost = async (uri: string | undefined) => {
    if (!uri || !isIpfs(uri)) return uri;
    const known = copied.get(uri);
    if (known) return known;
    const response = await fetchRetrying(gatewayUrl(args.gateway, uri));
    const type = response.headers.get("content-type") ?? "application/octet-stream";
    const copy = await atlasUpload(
      args.atlasUrl,
      token,
      new File([new Uint8Array(await response.arrayBuffer())], uri.split("/").pop()!, { type }),
    );
    copied.set(uri, copy);
    return copy;
  };
  // one image at a time: a public gateway drops connections under a burst
  const blocks = async (list: DisplayBlock[]) => {
    const copies: DisplayBlock[] = [];
    for (const block of list)
      copies.push(block.type === "image" ? { ...block, url: (await rehost(block.url))! } : block);
    return copies;
  };
  const children = [];
  for (const child of document.children) children.push({ ...child, blocks: await blocks(child.blocks) });
  return {
    ...document,
    session: {
      ...document.session,
      heroImage: (await rehost(document.session.heroImage)) ?? "",
      icon: await rehost(document.session.icon),
      blocks: await blocks(document.session.blocks),
    },
    children,
  };
}

const RETRIES = 4;

async function fetchRetrying(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (response.ok) return response;
      if (attempt >= RETRIES) throw new Error(`Could not fetch ${url}: ${response.status}`);
    } catch (error) {
      if (attempt >= RETRIES) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
  }
}

/** Token names Seer accepts: the label's letters and digits, upper case. */
const tokenName = (label: string) =>
  label
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 24)
    .toUpperCase();

task("copy-group", "Copies sessions from a source chain into one new group on this network (gnosis fork)")
  .addParam("parents", "Comma-separated parent markets of the sessions to copy, in group order")
  .addParam("title", "The new group's title")
  .addOptionalParam("sourceRpc", "RPC of the chain the sessions live on", "https://rpc.gnosischain.com", types.string)
  .addOptionalParam(
    "gateway",
    "IPFS gateway the source documents and images resolve on",
    "https://cdn.kleros.link",
    types.string,
  )
  .addOptionalParam("atlasUrl", "mock-atlas base URL", "http://127.0.0.1:4747", types.string)
  .addOptionalParam("days", "Days from this chain's time until resolution opens", 14, types.int)
  .addFlag("liquidity", "Seed Swapr pools for every session this run deploys")
  .addOptionalParam("key", "Group key; reuse a stopped run's to finish its group", undefined, types.string)
  .addOptionalParam("from", "First member to deploy; those before it are the stopped run's", 0, types.int)
  .setAction(async (args: CopyGroupArgs, hre: HardhatRuntimeEnvironment) => {
    const deployment = await hre.deployments.get("SessionFactory");
    const parents = args.parents.split(",").map((parent) => parent.trim().toLowerCase());
    console.log(`Reading ${parents.length} sessions from ${args.sourceRpc}…`);
    const sources = await readSources(args, deployment.address, parents);

    const sessionFactory = await hre.ethers.getContractAt("SessionFactory", deployment.address);
    const latest = await hre.ethers.provider.getBlock("latest");
    if (!latest) throw new Error("Could not read the latest block");
    const closesAt = latest.timestamp + args.days * DAY_IN_SECONDS;
    const token = await atlasLogin(hre, args.atlasUrl);
    const key = args.key ?? `copy-${Date.now().toString(36)}`;
    const deployed: bigint[] = [];
    const deployer = await (await hre.ethers.provider.getSigner()).getAddress();

    for (const [index, source] of sources.entries()) {
      if (index < args.from) continue;
      const document = await rehostImages(args, token, {
        ...source.document,
        group: { key, title: args.title, index, count: sources.length },
      });
      const metadataUri = await atlasUpload(
        args.atlasUrl,
        token,
        new File([JSON.stringify(document)], "metadata.json", { type: "application/json" }),
      );
      const sessionId = await sessionFactory.sessionCount();
      console.log(`Opening session #${sessionId}: ${source.question}`);
      await (
        await sessionFactory.openPhasedSession(
          {
            marketName: source.question,
            outcomes: source.outcomes,
            tokenNames: source.outcomes.map(tokenName),
            category: "misc",
            lang: "en_US",
            minBond: parseEther("1"),
            openingTime: closesAt,
          },
          source.multi,
          metadataUri,
        )
      ).wait();
      const children = source.children.map((child, outcomeIndex) => ({
        parentOutcomeIndex: BigInt(outcomeIndex),
        marketName: child.marketName,
        outcomes: ["DOWN", "UP"],
        tokenNames: [
          `${tokenName(source.outcomes[outcomeIndex]!)}_DOWN`,
          `${tokenName(source.outcomes[outcomeIndex]!)}_UP`,
        ],
        lowerBound: child.lowerBound,
        upperBound: child.upperBound,
        minBond: parseEther("1"),
        openingTime: closesAt,
        category: "misc",
        lang: "en_US",
      }));
      for (let start = 0; start < children.length; start += CHILD_BATCH) {
        await (
          await sessionFactory.deploySessionChildBatch(sessionId, children.slice(start, start + CHILD_BATCH))
        ).wait();
        console.log(`  children ${start}–${Math.min(start + CHILD_BATCH, children.length) - 1}`);
      }
      deployed.push(sessionId);
    }
    console.log(`\nGroup ${deployer.toLowerCase()}-${key}`);
    // every member is listed before any pools are seeded, which takes minutes per session on a fork
    if (args.liquidity)
      for (const sessionId of deployed) await hre.run("simulate-liquidity", { session: Number(sessionId) });
  });
