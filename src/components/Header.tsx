"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { Split } from "lucide-react";

const WalletButton = dynamic(() => import("./WalletButton"), { ssr: false });

export default function Header() {
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold text-slate-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Split size={18} />
          </span>
          SplitChain
        </Link>
        <WalletButton />
      </div>
    </header>
  );
}
