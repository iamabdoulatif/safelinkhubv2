import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import RemoteAccessControlCenter from "./RemoteAccessControlCenter";

const routers = [
  {
    id: "r1",
    name: "SHIA-HSPT",
    status: "online",
    lastSyncAt: "2026-08-13T10:00:00.000Z",
    connectionMethod: "vpn",
    tunnelIp: "10.0.0.2",
    activeForwards: [
      {
        id: "f1",
        service: "webfig",
        publicPort: 20111,
        endpoint: "https://s3.example:20111",
        expiresAt: null,
      },
    ],
    auditEvents: [],
    replacementStatus: null,
  },
  {
    id: "r2",
    name: "HSPT-MUET",
    status: "offline",
    lastSyncAt: "2026-08-13T08:00:00.000Z",
    connectionMethod: "openvpn",
    tunnelIp: "10.0.0.3",
    activeForwards: [],
    auditEvents: [],
    replacementStatus: null,
  },
];

test("liste dense : routeurs muets en tête, accès en un clic", () => {
  const markup = renderToStaticMarkup(
    <RemoteAccessControlCenter
      routers={routers}
      temporaryPassCount={0}
      temporaryPassExpiresAt={null}
    />,
  );

  assert.match(markup, /1 \/ 2<\/span> routeurs en ligne/);
  assert.match(markup, /Rechercher un routeur, un accès ou un endpoint/);
  // WebFig s'ouvre directement depuis la ligne, sans panneau intermédiaire.
  assert.match(markup, /href="https:\/\/s3\.example:20111"/);
  // Le routeur muet passe avant celui en ligne et propose le diagnostic.
  assert.ok(markup.indexOf("HSPT-MUET") < markup.indexOf("SHIA-HSPT"));
  assert.match(markup, /href="\/admin\/router\/r2\?tab=diagnostic"/);
  // Tunnel nommé seulement quand ce n'est pas WireGuard.
  assert.match(markup, /· OpenVPN/);
});

test("affiche le CTA tunnel quand le parc est vide", () => {
  const markup = renderToStaticMarkup(
    <RemoteAccessControlCenter
      routers={[]}
      temporaryPassCount={0}
      temporaryPassExpiresAt={null}
    />,
  );

  assert.match(markup, /Aucun routeur configuré/);
  assert.match(markup, /Installer un tunnel/);
});
