"use client";

import React, { useEffect, useState } from "react";

import clsx from "clsx";
import Identicon from "react-jdenticon";
import { useToggle } from "react-use";
import { isAddress, type Address } from "viem";
import { normalize } from "viem/ens";
import { useAccount, useEnsName } from "wagmi";

import { shortenAddress } from "@/utils/address";

import { ENS_CHAIN_ID } from "@/config/chains";

import { useCheckedImage } from "@/hooks/useCheckedImage";

import AccountDetails from "./AccountDetails";

interface IIdenticonOrAvatar {
  size?: number;
  address?: Address;
}

const ensAvatarUrl = (name: string) => {
  try {
    return `https://metadata.ens.domains/mainnet/avatar/${encodeURIComponent(normalize(name))}`;
  } catch {
    return null;
  }
};

export const IdenticonOrAvatar: React.FC<IIdenticonOrAvatar> = ({ size = 16, address: propAddress }) => {
  const { address: defaultAddress } = useAccount();
  const address = propAddress ?? defaultAddress;

  const { data: name } = useEnsName({ address, chainId: ENS_CHAIN_ID });
  const avatar = useCheckedImage(name ? ensAvatarUrl(name) : null);

  // Bytes that pass the header check can still fail to decode; show the identicon then.
  const [broken, setBroken] = useState(false);
  const avatarSrc = avatar.status === "ready" ? avatar.src : null;
  useEffect(() => setBroken(false), [avatarSrc]);

  return (
    <span ref={avatar.ref} className="inline-flex shrink-0">
      {avatarSrc && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- a checked blob: copy, which next/image cannot load
        <img
          className="items-center rounded-full object-cover"
          src={avatarSrc}
          alt="avatar"
          width={size}
          height={size}
          style={{ width: `${size}px`, height: `${size}px` }}
          onError={() => setBroken(true)}
        />
      ) : (
        <div className="items-center" style={{ width: `${size}px`, height: `${size}px` }}>
          <Identicon size={size} value={address} />
        </div>
      )}
    </span>
  );
};

interface IAddressOrName {
  address?: Address;
  className?: string;
}

export const AddressOrName: React.FC<IAddressOrName> = ({ address: propAddress, className }) => {
  const { address: defaultAddress } = useAccount();
  const address = propAddress ?? defaultAddress;

  const { data } = useEnsName({ address, chainId: ENS_CHAIN_ID });

  return (
    <span className={className}>{data ?? (address && isAddress(address) ? shortenAddress(address) : address)}</span>
  );
};

export const ChainDisplay: React.FC = () => {
  const { chain } = useAccount();

  return (
    <small
      className={clsx(
        "text-klerosUIComponentsSuccess relative ml-4 text-base",
        "before:absolute before:top-1/2 before:-left-4 before:-translate-y-1/2",
        "before:bg-klerosUIComponentsSuccess before:size-2 before:rounded-full",
      )}
    >
      {chain?.name}
    </small>
  );
};

const AccountDisplay: React.FC = () => {
  const [isOpen, toggleIsOpen] = useToggle(false);

  return (
    <>
      <div
        className={clsx(
          "bg-klerosUIComponentsLightBackground ease-ease cursor-pointer rounded-[300px] transition",
          "flex content-center items-center justify-between px-3",
        )}
        onClick={toggleIsOpen}
      >
        <div className="flex min-h-8 w-fit items-center gap-3">
          <IdenticonOrAvatar size={24} />
          <AddressOrName
            className={clsx(
              "text-klerosUIComponentsPrimaryText/80 hover:text-klerosUIComponentsPrimaryText text-sm",
              "cursor-pointer transition-colors duration-200",
            )}
          />
        </div>
      </div>
      <AccountDetails isOpen={isOpen} toggleIsOpen={toggleIsOpen} />
    </>
  );
};

export default AccountDisplay;
