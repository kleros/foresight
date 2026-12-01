"use client";

import { Button, Tabs } from "@kleros/ui-components-library";
import type { Address } from "viem";
import { useAccount } from "wagmi";

import { useGroupTrades } from "@/features/sessions/api/getGroupTrades";
import type { SessionDetail } from "@/features/sessions/types";

import { SectionCard } from "@/components/ui/SectionCard";

import { executorAddress } from "@/lib/trade-executor/executor";

import { tradeExecutorFactoryAddress } from "@/config/contracts";

import { TradeListSkeleton } from "@/app/market/[parentMarket]/_components/TradeList";

import { GroupTradeList } from "./GroupTradeList";

interface Props {
  groupId: string;
  /** Every member session's id. */
  sessions: string[];
  /** The members read so far; amounts of an unread member show "-". */
  details: readonly SessionDetail[];
}

function Trades({ executor, ...props }: Props & { executor?: Address }) {
  const trades = useGroupTrades(props.groupId, props.sessions, executor);

  return (
    <div className="flex flex-col gap-3">
      {trades.isPending ? (
        <TradeListSkeleton />
      ) : trades.isError ? (
        <p className="text-fs-text-secondary text-sm">Could not load the trades. Reload in a moment.</p>
      ) : trades.data.length === 0 ? (
        <p className="text-fs-text-secondary text-sm">No trades yet.</p>
      ) : (
        <GroupTradeList trades={trades.data} details={props.details} />
      )}
      {trades.hasNextPage ? (
        <Button
          small
          variant="secondary"
          text="Load more"
          isLoading={trades.isFetchingNextPage}
          isDisabled={trades.isFetchingNextPage}
          onPress={() => void trades.fetchNextPage()}
          className="self-center"
        />
      ) : null}
    </div>
  );
}

function MyTrades(props: Props) {
  const { address } = useAccount();
  const factory = tradeExecutorFactoryAddress();

  if (!address) return <p className="text-fs-text-secondary text-sm">Connect a wallet to see your trades.</p>;
  if (!factory) return <p className="text-fs-text-secondary text-sm">No trades yet.</p>;
  return <Trades {...props} executor={executorAddress(factory, address)} />;
}

/** The group's trades in two tabs, everyone's and the connected trade wallet's, one row per group prediction. */
export function GroupTradeHistory(props: Props) {
  return (
    <section aria-label="Trades">
      <SectionCard className="flex flex-col gap-3 p-4 md:px-8">
        <Tabs
          className="w-full"
          panelClassName="pt-3"
          items={[
            { id: "all", value: "all", text: "All trades", content: <Trades {...props} /> },
            { id: "mine", value: "mine", text: "My trades", content: <MyTrades {...props} /> },
          ]}
        />
      </SectionCard>
    </section>
  );
}
