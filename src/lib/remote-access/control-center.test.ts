import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildControlCenterRouters,
  filterControlCenterRouters,
  getControlCenterMetrics,
  sortControlCenterRouters,
  timeAgo,
  type RemoteAccessControlRouter,
} from "./control-center";

const routers: RemoteAccessControlRouter[] = [
  {
    id: "online",
    name: "SHIA-HSPT",
    status: "online",
    lastSyncAt: "2026-08-13T10:00:00.000Z",
    connectionMethod: "vpn",
    tunnelIp: "10.0.0.2",
    activeForwards: [
      { id: "f1", service: "webfig", publicPort: 20111, endpoint: "https://s3.example:20111", expiresAt: null },
    ],
    auditEvents: [],
    replacementStatus: null,
  },
  {
    id: "offline",
    name: "HSPT-TOFESSO",
    status: "offline",
    lastSyncAt: "2026-08-13T09:00:00.000Z",
    connectionMethod: "vpn",
    tunnelIp: "10.0.0.3",
    activeForwards: [
      { id: "f2", service: "ssh", publicPort: 39055, endpoint: "s3.example:39055", expiresAt: null },
    ],
    auditEvents: [],
    replacementStatus: null,
  },
  {
    id: "new",
    name: "NOUVEAU-SITE",
    status: "pending",
    lastSyncAt: null,
    connectionMethod: "direct",
    tunnelIp: null,
    activeForwards: [],
    auditEvents: [],
    replacementStatus: null,
  },
];

test("sépare disponibilité, accès, vérifications et actions", () => {
  assert.deepEqual(getControlCenterMetrics(routers), {
    routerCount: 3,
    onlineCount: 1,
    activeAccessCount: 2,
    verificationCount: 1,
    actionRequiredCount: 1,
  });
});

test("ordonne les actions avant les vérifications", () => {
  assert.deepEqual(
    sortControlCenterRouters(routers).map((router) => router.id),
    ["new", "offline", "online"],
  );
});

test("recherche l’endpoint et applique le filtre d’attention", () => {
  assert.deepEqual(
    filterControlCenterRouters(routers, {
      query: "20111",
      status: "all",
      method: "all",
      incidentOnly: false,
    }).map((router) => router.id),
    ["online"],
  );
  assert.deepEqual(
    filterControlCenterRouters(routers, {
      query: "",
      status: "attention",
      method: "all",
      incidentOnly: false,
    }).map((router) => router.id),
    ["new", "offline"],
  );
});

test("construit une projection sans identifiant ni secret et sécurise les URLs web", () => {
  const projection = buildControlCenterRouters({
    routers: [
      {
        id: "r1",
        name: "SHIA-HSPT",
        status: "online",
        lastSyncAt: new Date("2026-08-13T10:00:00.000Z"),
        offlineAlertedAt: null,
        connectionMethod: "vpn",
        tunnelIp: "10.0.0.2",
        relayShard: "s3",
      },
    ],
    forwardsByRouter: {
      r1: [
        { id: "web", service: "webfig", publicPort: 20111, status: "active", expiresAt: null },
        { id: "ssh", service: "ssh", publicPort: 39055, status: "active", expiresAt: new Date("2026-09-01T00:00:00.000Z") },
        { id: "old", service: "winbox", publicPort: 10000, status: "revoked", expiresAt: null },
      ],
    },
    auditsByRouter: { r1: [{ id: "a1", action: "link_copied", createdAt: new Date("2026-08-13T10:01:00.000Z") }] },
    replacementByRouter: { r1: null },
    getRelayHost: (shard) => (shard === "s3" ? "s3.example" : "relay.example"),
  });

  assert.deepEqual(projection, [
    {
      id: "r1",
      name: "SHIA-HSPT",
      status: "online",
      lastSyncAt: "2026-08-13T10:00:00.000Z",
      connectionMethod: "vpn",
      tunnelIp: "10.0.0.2",
      activeForwards: [
        { id: "web", service: "webfig", publicPort: 20111, endpoint: "https://s3.example:20111", expiresAt: null },
        { id: "ssh", service: "ssh", publicPort: 39055, endpoint: "s3.example:39055", expiresAt: "2026-09-01T00:00:00.000Z" },
      ],
      auditEvents: [{ id: "a1", action: "link_copied", createdAt: "2026-08-13T10:01:00.000Z" }],
      replacementStatus: null,
    },
  ]);
});

test("utilise le domaine HTTPS dédié pour MikHmon cloud", () => {
  const [router] = buildControlCenterRouters({
    routers: [{
      id: "rb951",
      name: "RB951 Korhogo",
      status: "online",
      lastSyncAt: null,
      offlineAlertedAt: null,
      connectionMethod: "vpn",
      tunnelIp: "10.66.0.23",
      relayShard: "s1",
    }],
    forwardsByRouter: {
      rb951: [{ id: "cloud", service: "mikhmon", publicPort: 20_000, status: "active", expiresAt: null }],
    },
    cloudDomainsByRouter: { rb951: "rb951-korhogo-14174000.mikhmon.safelinkhub.io" },
    auditsByRouter: {},
    replacementByRouter: { rb951: null },
    getRelayHost: () => "s1.safelinkhub.io",
  });

  assert.equal(
    router.activeForwards[0].endpoint,
    "https://rb951-korhogo-14174000.mikhmon.safelinkhub.io",
  );
});

test("date relative du dernier contact", () => {
  const now = Date.parse("2026-08-13T10:00:00.000Z");
  assert.equal(timeAgo(null, now), "jamais vu");
  assert.equal(timeAgo("2026-08-13T09:59:30.000Z", now), "à l’instant");
  assert.equal(timeAgo("2026-08-13T09:58:00.000Z", now), "il y a 2 min");
  assert.equal(timeAgo("2026-08-13T07:00:00.000Z", now), "il y a 3 h");
  assert.equal(timeAgo("2026-08-10T10:00:00.000Z", now), "il y a 3 j");
});
