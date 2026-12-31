import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Minimal, self-contained server bundle (.next/standalone/server.js) for the
  // Docker image used to self-host on the Hostinger VPS. Ignored by Vercel,
  // which uses its own build pipeline — safe to keep enabled everywhere.
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["ssh2"],
  turbopack: {
    root: process.cwd(),
  },
  async headers() {
    const headers = [
      // Keep the baseline CSP directives narrow so existing external assets
      // keep working; the app's portal preview remains embeddable same-origin.
      { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'self'" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
    ];
    if (process.env.NODE_ENV === "production") {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }
    return [
      { source: "/:path*", headers },
      // Film du hero : dossier versionné (-v1, -v2…), donc jamais modifié sur
      // place, comme les hologrammes. Sans cela, chaque visite revérifie une à une
      // les 330 images.
      {
        source: "/landing/:dossier(port-village-v2|port-village-v2-tel|hologrammes-v1)/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  experimental: {
    serverActions: {
      // L'import d'un portail captif personnalisé (dossier HTML/CSS/JS +
      // images encodées base64) transite par une Server Action — la
      // limite par défaut de 1 Mo est trop courte pour un portail avec
      // images. Doit rester ≥ PORTAL_MAX_TOTAL_BYTES (captive-templates/
      // actions.ts) + la marge d'encodage base64 (~33 %).
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
