import { Shuffle } from "lucide-react";

export default function Brand({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.35em] font-bold tracking-[-0.035em] ${className}`}>
      <Shuffle aria-hidden="true" size="1.2em" className="text-[#6244c2]" />
      SplitChain
    </span>
  );
}
