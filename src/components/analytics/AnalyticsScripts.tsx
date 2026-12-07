"use client";

// Injection des tags marketing (pixels & analytics) dans le site public.
// Rendu depuis le root layout à partir des réglages superadmin. Chaque tag
// n'est émis que si son identifiant est renseigné ET que le visiteur a donné
// son accord pour sa catégorie (bandeau cookies, components/consent) :
//   mesure d'audience → GA4, GTM ; publicité → Meta, TikTok, AdSense.
// `afterInteractive` charge les scripts après hydratation.

import Script from "next/script";
import { useConsent } from "@/components/consent/consent";
import type { MarketingSettings } from "@/lib/marketing/queries";

function jsString(value: string): string {
  return JSON.stringify(value);
}

export default function AnalyticsScripts({ settings }: { settings: MarketingSettings }) {
  const consent = useConsent();
  const analytics = consent?.analytics === true;
  const marketing = consent?.marketing === true;
  const ga4MeasurementId = analytics ? settings.ga4MeasurementId : null;
  const gtmId = analytics ? settings.gtmId : null;
  const metaPixelId = marketing ? settings.metaPixelId : null;
  const tiktokPixelId = marketing ? settings.tiktokPixelId : null;
  const adsenseClientId = marketing ? settings.adsenseClientId : null;

  return (
    <>
      {/* Google Analytics 4 */}
      {ga4MeasurementId && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4MeasurementId)}`}
            strategy="afterInteractive"
          />
          <Script
            id="ga4-init"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${jsString(ga4MeasurementId)});`,
            }}
          />
        </>
      )}

      {/* Google Tag Manager */}
      {gtmId && (
        <Script
          id="gtm-init"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${jsString(gtmId)});`,
          }}
        />
      )}

      {/* Meta (Facebook) Pixel */}
      {metaPixelId && (
        <Script
          id="meta-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${jsString(metaPixelId)});fbq('track','PageView');`,
          }}
        />
      )}

      {/* TikTok Pixel */}
      {tiktokPixelId && (
        <Script
          id="tiktok-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var i=d.createElement("script");i.type="text/javascript",i.async=!0,i.src=r+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(i,a)};ttq.load(${jsString(tiktokPixelId)});ttq.page();}(window,document,'ttq');`,
          }}
        />
      )}

      {/* Google AdSense (chargeur) — les unités sont rendues via BlogAd. */}
      {adsenseClientId && (
        <Script
          id="adsense-loader"
          async
          src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsenseClientId)}`}
          strategy="afterInteractive"
          crossOrigin="anonymous"
        />
      )}

      {/* Fallbacks sans JavaScript */}
      {gtmId && (
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${encodeURIComponent(gtmId)}`}
            height="0"
            width="0"
            title="gtm"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>
      )}
      {metaPixelId && (
        <noscript>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            alt=""
            src={`https://www.facebook.com/tr?id=${encodeURIComponent(metaPixelId)}&ev=PageView&noscript=1`}
          />
        </noscript>
      )}
    </>
  );
}
