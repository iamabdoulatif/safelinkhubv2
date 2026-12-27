import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import PhoneSetup from "./PhoneSetup";
import { getTr } from "@/lib/i18n/phrases/server";

export const generateMetadata = async () => ({ title: (await getTr())("Installer depuis le téléphone") });

export default async function PhoneSetupPage() {
  const tr = await getTr();
  return (
    <div className="avec-noura mx-auto max-w-lg pb-12">
      <Link
        href="/admin/settings/router-setup?new=1"
        className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {tr("Autres méthodes")}
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink">
        {tr("Installer un MikroTik depuis le téléphone")}
      </h1>
      <PhoneSetup />
    </div>
  );
}
