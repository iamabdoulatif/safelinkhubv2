import { getLocale } from "@/lib/i18n/server";
import SettingsTabs from "./SettingsTabs";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <div>
      <SettingsTabs locale={locale} />
      {children}
      </div>
  );
}