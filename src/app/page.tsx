"use client";

import React from "react";
import { SolanaWalletProvider } from "@/components/SolanaWalletProvider";
import { HopDeskApp } from "@/components/HopDeskApp";
import type { MultiHopperEnv } from "@/lib/multihopper/types";

export default function HomePage() {
  const [env, setEnv] = React.useState<MultiHopperEnv>("devnet");

  return (
    <SolanaWalletProvider env={env}>
      <HopDeskApp env={env} onEnvChange={setEnv} />
    </SolanaWalletProvider>
  );
}
