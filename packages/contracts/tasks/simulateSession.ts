import { task, types } from "hardhat/config";
import type { HardhatRuntimeEnvironment } from "hardhat/types";
import type { ContractTransactionReceipt } from "ethers";

import { buildOutcomeSession, OUTCOME_LABELS } from "../test/fixtures/sessionFactory";
import {
  buildGroupDocuments,
  CHILD_QUESTION_PREFIX,
  groupOutcomeLabels,
  memberQuestion,
  parseSizes,
  type GroupMemberDocument,
} from "./sessionGroupSeed";

const DAY_IN_SECONDS = 24 * 60 * 60;

interface SimulateSessionArgs {
  outcomes: number;
  phased: boolean;
  multi: boolean;
  liquidity: boolean;
  metadataUri?: string;
  sizes?: string;
  atlasUrl: string;
}

/** Signs in to mock-atlas as the deployer and stores the document on its IPFS store. */
async function uploadDocument(hre: HardhatRuntimeEnvironment, atlasUrl: string, document: GroupMemberDocument) {
  const signer = await hre.ethers.provider.getSigner();
  const message = "foresight simulate-session";
  const login = await fetch(`${atlasUrl}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operationName: "Login",
      variables: { message, signature: await signer.signMessage(message) },
    }),
  });
  const token = ((await login.json()) as { data: { login: { accessToken: string } } }).data.login.accessToken;
  const form = new FormData();
  form.set("file", new File([JSON.stringify(document)], "metadata.json", { type: "application/json" }));
  const upload = await fetch(`${atlasUrl}/ipfs/file`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  if (!upload.ok) throw new Error(`mock-atlas upload failed: ${upload.status}`);
  return `ipfs://${(await upload.text()).trim()}`;
}

task("simulate-session", "Deploys a sample session through the deployed SessionFactory")
  .addOptionalParam("outcomes", "Number of parent outcomes (2-4)", 2, types.int)
  .addFlag("phased", "Deploy via openPhasedSession + one child batch tx per child instead of the atomic path")
  .addFlag("multi", "Use a multi-categorical parent market")
  .addFlag("liquidity", "Seed Swapr pools for the child markets afterwards (needs a gnosis fork)")
  .addOptionalParam(
    "metadataUri",
    "Metadata URI stored on the session; defaults to the shared example document.",
    undefined,
    types.string,
  )
  .addOptionalParam(
    "sizes",
    "Comma-separated event counts, e.g. 5,10,4: deploys one session per size as one group (metadata uploaded to mock-atlas).",
    undefined,
    types.string,
  )
  .addOptionalParam("atlasUrl", "mock-atlas base URL, used with --sizes", "http://127.0.0.1:4747", types.string)
  .setAction(async (args: SimulateSessionArgs, hre: HardhatRuntimeEnvironment) => {
    if (args.outcomes < 2 || args.outcomes > OUTCOME_LABELS.length) {
      throw new Error(`--outcomes must be between 2 and ${OUTCOME_LABELS.length}`);
    }

    const deployment = await hre.deployments.get("SessionFactory").catch(() => {
      throw new Error(
        `SessionFactory is not deployed on network '${hre.network.name}'. ` +
          "Start the local stack (yarn local-stack) or run 'yarn deploy:local' first.",
      );
    });
    const sessionFactory = await hre.ethers.getContractAt("SessionFactory", deployment.address);

    // a fork's clock stays at its pin block, which would leave the new session closed by wall time
    const wallClock = Math.floor(Date.now() / 1000);
    const pinned = await hre.ethers.provider.getBlock("latest");
    if (pinned && pinned.timestamp < wallClock) {
      await hre.network.provider.send("evm_setNextBlockTimestamp", [wallClock]);
      await hre.network.provider.send("evm_mine");
    }

    const latestBlock = await hre.ethers.provider.getBlock("latest");
    if (!latestBlock) {
      throw new Error("Could not read the latest block");
    }
    const openingTime = latestBlock.timestamp + DAY_IN_SECONDS;

    /** @param member a group member's labels and question, which replace the sample's and its session label. */
    const deploy = async (
      outcomeCount: number,
      metadataUri: string | undefined,
      member?: { labels: string[]; question: string },
    ) => {
      const nextSessionId = await sessionFactory.sessionCount();
      const params = buildOutcomeSession(outcomeCount, {
        sessionLabel: member ? undefined : `session #${nextSessionId}`,
        openingTime,
        metadataUri,
        outcomeLabels: member?.labels,
        parentMarketName: member?.question,
        childQuestionPrefix: member ? CHILD_QUESTION_PREFIX : undefined,
        multiCategoricalParent: args.multi,
      });

      const receipts: ContractTransactionReceipt[] = [];
      const collect = async (txPromise: Promise<{ wait(): Promise<ContractTransactionReceipt | null> }>) => {
        const receipt = await (await txPromise).wait();
        if (!receipt) {
          throw new Error("Transaction receipt missing");
        }
        receipts.push(receipt);
      };

      if (args.phased) {
        console.log(`Opening phased session #${nextSessionId} (${outcomeCount} outcomes)…`);
        await collect(
          sessionFactory.openPhasedSession(params.parent, params.multiCategoricalParent, params.metadataUri),
        );
        for (const child of params.children) {
          console.log(`Deploying child ${child.parentOutcomeIndex}…`);
          await collect(sessionFactory.deploySessionChildBatch(nextSessionId, [child]));
        }
      } else {
        console.log(`Deploying atomic session #${nextSessionId} (${outcomeCount} outcomes)…`);
        await collect(sessionFactory.deploySession(params));
      }

      let parentMarket: string | undefined;
      const childMarkets: string[] = [];
      for (const receipt of receipts) {
        for (const log of receipt.logs) {
          if (log.address !== deployment.address) continue;
          const parsed = sessionFactory.interface.parseLog(log);
          if (parsed?.name === "ParentMarketDeployed") {
            parentMarket = parsed.args.parentMarket as string;
          } else if (parsed?.name === "ChildMarketDeployed") {
            childMarkets.push(parsed.args.childMarket as string);
          }
        }
      }
      if (!parentMarket) {
        throw new Error("ParentMarketDeployed event not found in receipts");
      }

      // read back through the same views the indexer uses, so a broken stub fails loudly here
      const parent = await hre.ethers.getContractAt("MockSeerMarket", parentMarket);
      console.log(`\nSession #${nextSessionId}`);
      console.log(`  parent  ${parentMarket}  "${await parent.marketName()}"`);
      for (const [index, childAddress] of childMarkets.entries()) {
        const child = await hre.ethers.getContractAt("MockSeerMarket", childAddress);
        const [name, lowerBound, upperBound] = await Promise.all([
          child.marketName(),
          child.lowerBound(),
          child.upperBound(),
        ]);
        console.log(`  child ${index}  ${childAddress}  "${name}" [${lowerBound}, ${upperBound}]`);
      }

      if (args.liquidity) {
        await hre.run("simulate-liquidity", { session: Number(nextSessionId) });
      }
    };

    const sizes = parseSizes(args.sizes);
    if (!sizes) {
      await deploy(args.outcomes, args.metadataUri);
      return;
    }
    const documents = buildGroupDocuments(sizes);
    const labels = groupOutcomeLabels(sizes);
    for (const [index, size] of sizes.entries()) {
      const metadataUri = await uploadDocument(hre, args.atlasUrl, documents[index]!);
      await deploy(size, metadataUri, { labels: labels[index]!, question: memberQuestion(index) });
    }
  });
