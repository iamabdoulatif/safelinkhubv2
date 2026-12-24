import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession, isSuperAdmin } from "@/lib/auth/session";
import UiKit from "./UiKit";

export const metadata: Metadata = { title: "Kit d’interface" };

export default async function UiKitPage() {
  const session = await getSession();
  if (!isSuperAdmin(session?.role)) redirect("/admin");
  return <UiKit />;
}
