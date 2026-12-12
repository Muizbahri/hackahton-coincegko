export default function CoinGeckoBadge({ className = "", inline = false }: { className?: string; inline?: boolean }) {
  return (
    <a
      href="https://www.coingecko.com"
      target="_blank"
      rel="noopener noreferrer"
      className={`${inline ? "hover:underline" : "inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"} ${className}`}
    >
      {!inline && <span className="h-2 w-2 rounded-full bg-emerald-500" />}
      Data by CoinGecko
    </a>
  );
}
