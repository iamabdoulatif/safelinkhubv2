import Image from "next/image";
import { Smartphone, Wallet } from "lucide-react";

const LOGOS: Record<string, string> = {
  wave: "/payment/wave.png",
  orange_money: "/payment/orange.png",
  mtn_money: "/payment/mtn-momo.png",
  moov_money: "/payment/moov.png",
  djamo: "/payment/djamo.png",
};

/** Logo d'un moyen de retrait (id de payout-catalog), décoratif : le nom est toujours écrit à côté. */
export default function OperatorLogo({ method, size = 40 }: { method: string; size?: number }) {
  const src = LOGOS[method];
  if (src) return <Image src={src} alt="" width={size} height={size} className="shrink-0 rounded-lg object-cover" />;
  const Icon = method === "wallet" ? Wallet : Smartphone;
  return (
    <span aria-hidden="true" style={{ width: size, height: size }} className="grid shrink-0 place-items-center rounded-lg bg-clay text-slate-deep">
      <Icon className="h-5 w-5" />
    </span>
  );
}
