import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import PhoneSetup from "./PhoneSetup";

export const metadata = { title: "Installer depuis le téléphone" };

export default function PhoneSetupPage() {
  return (
    <div className="avec-noura mx-auto max-w-lg pb-12">
      <Link
        href="/admin/settings/router-setup?new=1"
        className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Autres méthodes
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink">
        Installer un MikroTik depuis le téléphone
      </h1>
      <PhoneSetup />
    </div>
  );
}
