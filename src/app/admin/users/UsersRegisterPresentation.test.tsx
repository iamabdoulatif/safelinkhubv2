import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import UsersControlCenter from "./UsersControlCenter";
import { UsersDirectoryIndex } from "./UsersDirectoryIndex";
import type { OrganizationFocus } from "./organization-focus";
import type { UserControlRow } from "./users-control-center";

const focus: OrganizationFocus = {
  id: "org-1",
  name: "Atelier Réseau Abidjan",
  routerTableHref: "/admin/router?scope=clients&org=org-1",
  memberCount: 12,
  routerCounts: { total: 4, online: 3, offline: 1, configuring: 0 },
  routers: [],
};

const filters = [
  { value: "all" as const, label: "Tous" },
  { value: "paid" as const, label: "VPN payant" },
];

const filterCounts = { all: 32, admins: 4, superadmins: 1, free: 18, paid: 14, expiring: 3 };

const controlCenterRows: UserControlRow[] = [
  {
    id: "user-awa",
    name: "Awa Traoré",
    email: "awa@example.com",
    orgId: "org-1",
    orgName: "Atelier Réseau Abidjan",
    role: "admin",
    quotaCategory: "paid",
    quotaLabel: "VPN payant",
    quotaExpiresAt: null,
    createdAt: "2026-07-01T00:00:00.000Z",
  },
];

const appRouter = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
} as unknown as AppRouterInstance;

function openingTagsWithClassTokens(markup: string, tagName: "div" | "span", requiredTokens: string[]) {
  return Array.from(markup.matchAll(new RegExp(`<${tagName}\\b[^>]*>`, "g"))).flatMap((match) => {
    const className = match[0].match(/\bclass="([^"]*)"/)?.[1];
    if (!className || match.index === undefined) return [];
    const classTokens = new Set(className.split(/\s+/).filter(Boolean));
    if (!requiredTokens.every((token) => classTokens.has(token))) return [];
    return [{ tag: match[0], index: match.index }];
  });
}

describe("users register presentation", () => {
  it("places the filters and the directory before temporary access", () => {
    const markup = renderToStaticMarkup(
      <UsersControlCenter
        rows={controlCenterRows}
        superadmin
        routersByOrg={{}}
        temporaryAccess={{
          organizations: [{ id: "org-1", name: "Atelier Réseau Abidjan", slug: "atelier-reseau" }],
          routers: [],
          grants: [],
        }}
        organizationFocus={null}
      />,
    );

    const filtersPosition = markup.indexOf('aria-label="Filtres utilisateurs"');
    // Ancré sur l'annuaire lui-même : l'en-tête « Personne » appartenait à la
    // table, remplacée par une liste. L'ordre des sections, lui, n'a pas changé.
    const personPosition = markup.indexOf('aria-label="Utilisateurs correspondant aux filtres actifs"');
    const temporaryAccessPosition = markup.indexOf(">Passes d’accès temporaire<");

    assert.notEqual(filtersPosition, -1);
    assert.notEqual(personPosition, -1);
    assert.notEqual(temporaryAccessPosition, -1);
    assert.ok(filtersPosition < personPosition);
    assert.ok(personPosition < temporaryAccessPosition);

    /* L'identité n'est plus rendue DEUX fois (une carte mobile + une ligne de
       table) : la liste est unique à toutes les tailles. C'est une garantie
       plus forte que l'ancienne — plus de duplication à maintenir en phase,
       et un lecteur d'écran n'entend plus chaque personne deux fois. */
    const monogrammes = openingTagsWithClassTokens(markup, "span", ["h-9", "w-9", "rounded-full"]).filter(
      ({ tag, index }) => markup.slice(index + tag.length).startsWith("AT</span>"),
    );
    assert.equal(monogrammes.length, 1, "l'identité est rendue une seule fois");
    monogrammes.forEach(({ tag }) => assert.match(tag, /\saria-hidden="true"(?:\s|>)/));

    // La liste porte l'intitulé de portée (ex-<caption> de la table).
    assert.match(markup, /aria-label="Utilisateurs correspondant aux filtres actifs"/);
  });

  it("does not render global temporary access details in an organization focus", () => {
    const markup = renderToStaticMarkup(
      <AppRouterContext.Provider value={appRouter}>
        <UsersControlCenter
          rows={controlCenterRows}
          superadmin
          routersByOrg={{}}
          temporaryAccess={{
            organizations: [{ id: "foreign-org", name: "Organisation étrangère", slug: "organisation-etrangere" }],
            routers: [{ id: "foreign-router", name: "Routeur étranger", orgId: "foreign-org" }],
            grants: [
              {
                id: "foreign-grant",
                orgId: "foreign-org",
                orgName: "Organisation étrangère",
                orgSlug: "organisation-etrangere",
                routerId: "foreign-router",
                routerName: "Routeur étranger",
                services: [],
                durationKey: "hour_1",
                startsAt: new Date("2026-08-04T09:00:00.000Z"),
                expiresAt: new Date("2026-08-04T10:00:00.000Z"),
                status: "active",
                reason: "support",
                note: "Donnée hors périmètre",
                createdAt: new Date("2026-08-04T09:00:00.000Z"),
                revokedAt: null,
                revokeReason: null,
              },
            ],
          }}
          organizationFocus={focus}
        />
      </AppRouterContext.Provider>,
    );

    assert.equal(markup.includes(">Passes d’accès temporaire<"), false);
    assert.equal(markup.includes("Organisation étrangère"), false);
  });

  it("masque les filtres d'accès VPN à un simple membre", () => {
    const markup = renderToStaticMarkup(
      <UsersControlCenter
        rows={controlCenterRows}
        superadmin={false}
        routersByOrg={{}}
        temporaryAccess={null}
        organizationFocus={null}
      />,
    );

    assert.doesNotMatch(markup, /Filtres utilisateurs|VPN payant/);
    assert.match(markup, /Rechercher un utilisateur/);
  });

  it("renders the controlled directory index controls and their states", () => {
    const controls = {
      filterCounts,
      filters,
      onQueryChange: () => undefined,
      onFilterChange: () => undefined,
      onReset: () => undefined,
      roleFilter: "all",
      roleOptions: [
        { value: "admin", label: "Administrateur" },
        { value: "editor", label: "Éditeur" },
      ],
      onRoleChange: () => undefined,
    };
    const markup = renderToStaticMarkup(
      <UsersDirectoryIndex {...controls} query="amine" activeFilter="paid" resultCount={14} />,
    );

    assert.match(markup, /aria-label="Rechercher un utilisateur"/);
    assert.match(markup, /aria-label="Filtrer par rôle"/);
    assert.match(markup, /aria-live="polite"[^>]*><span>14 résultats</);
    assert.match(markup, /Effacer les filtres/);
    assert.match(markup, /aria-pressed="false"[^>]*>Tous<span class="seg-count">32</);
    assert.match(markup, /aria-pressed="true"[^>]*>VPN payant<span class="seg-count">14</);

    // Sans filtre, rien à effacer : ni compte redondant, ni bouton éteint.
    const idle = renderToStaticMarkup(
      <UsersDirectoryIndex {...controls} query="" activeFilter="all" resultCount={32} />,
    );
    assert.doesNotMatch(idle, /Effacer les filtres|résultat/);
  });
});
