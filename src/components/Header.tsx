"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import Brand from "./Brand";

const WalletButton = dynamic(() => import("./WalletButton"), {
  ssr: false,
  loading: () => <span aria-hidden="true" className="h-8 w-26 rounded-lg bg-[#141414]" />,
});

export default function Header() {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="flex text-[1.1rem]">
          <Brand />
        </Link>
        <WalletButton />
      </div>
    </header>
  );
}
