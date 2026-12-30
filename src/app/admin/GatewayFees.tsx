import { Table, Td, Th, Tr } from "@/components/ui/Table";
import { formatFee, formatRange, GENIUS_PRICING, getOrgFees, type CountryFees, type Fee, type ProviderFees } from "@/lib/payment-gateways/fees";
import { PROVIDER_LABELS } from "@/lib/payment-gateways/providers";
import { HTML_LANG, type Locale } from "@/lib/i18n/config";
import type { AdminDictionary } from "@/lib/i18n/admin";

type T = AdminDictionary["dashboard"]["fees"];

function Fees({ fees, currency, t, locale }: { fees: Fee[]; currency: string; t: T; locale: Locale }) {
  if (!fees.length) return <span className="text-ink-soft">—</span>;
  const allByCustomer = fees.every((f) => f.byCustomer);
  return (
    <>
      {fees.map((f, i) => (
        <span key={i} className="mt-1.5 block first:mt-0">
          {formatFee(f, currency, HTML_LANG[locale], t.to)}
          <span className="block text-xs text-ink-soft">{formatRange(f, currency, HTML_LANG[locale], t)}</span>
          {f.byCustomer && !allByCustomer && <span className="block text-xs text-ink-soft">{t.byCustomer}</span>}
        </span>
      ))}
      {allByCustomer && <span className="mt-1.5 block text-xs text-ink-soft">{t.byCustomer}</span>}
    </>
  );
}

function CountryTable({ provider, country, t, locale }: { provider: string; country: CountryFees; t: T; locale: Locale }) {
  return (
    <Table caption={`${provider}, ${country.name}`} className="mt-3">
      <thead>
        <tr>
          <Th>{country.name}</Th>
          <Th numeric>{t.payin}</Th>
          <Th numeric>{t.payout}</Th>
        </tr>
      </thead>
      <tbody>
        {country.rows.map((r) => (
          <Tr key={r.method}>
            <Td>{r.method}</Td>
            <Td numeric><Fees fees={r.payin} currency={country.currency} t={t} locale={locale} /></Td>
            <Td numeric><Fees fees={r.payout} currency={country.currency} t={t} locale={locale} /></Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

/** Rendu pur, séparé de la lecture pour rester testable sans base. */
export function GatewayFeesView({ all, t, locale }: { all: ProviderFees[]; t: T; locale: Locale }) {
  if (!all.length) return null;
  const readOn = new Intl.DateTimeFormat(HTML_LANG[locale], { dateStyle: "long", timeZone: "UTC" }).format(new Date(GENIUS_PRICING.readOn));
  return (
    <section>
      <h2 className="text-base font-semibold text-ink">{t.title}</h2>
      <div className="mt-3 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {all.map(({ provider, countries, payoutUnknown }) => {
          const name = PROVIDER_LABELS[provider];
          // Le portail encaisse en Côte d'Ivoire : ce pays d'abord, les autres repliés.
          const main = countries.find((c) => c.iso2 === "CI") ?? countries[0];
          const others = countries.filter((c) => c !== main);
          return (
            <div key={provider} className="min-w-0">
              <h3 className="text-sm font-semibold text-ink">{name}</h3>
              {main && <CountryTable provider={name} country={main} t={t} locale={locale} />}
              {payoutUnknown && <p className="mt-2 text-xs text-warn">{provider === "genius_pay" ? t.geniusUnknown : t.unknown}</p>}
              {provider === "genius_pay" && (
                <p className="mt-2 text-xs text-ink-soft">
                  {t.geniusSource.replace("{date}", readOn)}{" "}
                  <a href={GENIUS_PRICING.url} target="_blank" rel="noopener noreferrer" className="underline">geniuspay.ci/pricing</a>
                </p>
              )}
              {others.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[13px] font-semibold text-brand-deep">{t.others} ({others.length})</summary>
                  {others.map((c) => <CountryTable key={c.iso2} provider={name} country={c} t={t} locale={locale} />)}
                </details>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Frais des passerelles activées ; lus chez le fournisseur, donc à placer sous Suspense. */
export default async function GatewayFees({ orgId, t, locale }: { orgId: string; t: T; locale: Locale }) {
  return <GatewayFeesView all={await getOrgFees(orgId)} t={t} locale={locale} />;
}
