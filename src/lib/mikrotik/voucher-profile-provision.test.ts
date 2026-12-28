import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ensureVoucherProfileOnRouter } from "./voucher-profile-provision";
import { buildUnlimitedProfile } from "./voucher-profiles";

describe("provisionnement de profil voucher", () => {
  it("écrit la limite de débit du profil sur RouterOS", async () => {
    const calls: string[][] = [];
    const client = {
      talk: async (sentence: string[]) => {
        calls.push(sentence);
        return [] as Record<string, string>[];
      },
    };

    await ensureVoucherProfileOnRouter(client as never, {
      name: "ROAM-A1B2-01-JOUR",
      label: "1 jour",
      durationCode: "1d",
      onLogin: ":put test",
      monitorInterval: "2m20s",
      monitorOnEvent: ":put monitor",
      rateLimit: "2M/5M",
    });

    const profileAdd = calls.find((sentence) => sentence[0] === "/ip/hotspot/user/profile/add");
    assert.ok(profileAdd);
    assert.ok(profileAdd.includes("=rate-limit=2M/5M"));
    assert.ok(profileAdd.includes("=add-mac-cookie=yes"));
  });

  it("ne pose NI on-login NI planificateur pour un profil illimité", async () => {
    const calls: string[][] = [];
    const client = {
      talk: async (sentence: string[]) => {
        calls.push(sentence);
        return [] as Record<string, string>[];
      },
    };

    await ensureVoucherProfileOnRouter(
      client as never,
      buildUnlimitedProfile({ uploadMbps: 20, downloadMbps: 20 }),
    );

    const profileAdd = calls.find((sentence) => sentence[0] === "/ip/hotspot/user/profile/add");
    assert.ok(profileAdd, "le profil doit être créé");
    assert.equal(profileAdd.includes("=name=ILLIMITE"), true);
    assert.ok(profileAdd.includes("=rate-limit=20M/20M"));

    // Ce sont les DEUX mécanismes qui effacent un compte à échéance. Un compte
    // d'administrateur ou de technicien ne doit tomber sous aucun des deux :
    // pas de session coupée en pleine intervention, pas de compte qui
    // disparaît du routeur.
    assert.ok(
      !profileAdd.some((word) => word.startsWith("=on-login=")),
      "un profil illimité ne doit porter aucun on-login",
    );
    assert.ok(
      !calls.some((sentence) => sentence[0] === "/system/scheduler/add"),
      "un profil illimité ne doit créer aucun planificateur de balayage",
    );
  });

  it("garde bien l'expiration pour un profil à durée", async () => {
    const calls: string[][] = [];
    const client = {
      talk: async (sentence: string[]) => {
        calls.push(sentence);
        return [] as Record<string, string>[];
      },
    };

    await ensureVoucherProfileOnRouter(client as never, {
      name: "01-JOUR",
      label: "1 jour",
      durationCode: "1d",
      onLogin: ":put expiry",
      monitorInterval: "2m20s",
      monitorOnEvent: ":put sweep",
    });

    const profileAdd = calls.find((sentence) => sentence[0] === "/ip/hotspot/user/profile/add");
    assert.ok(profileAdd?.includes("=on-login=:put expiry"));
    assert.ok(calls.some((sentence) => sentence[0] === "/system/scheduler/add"));
  });

  it("pose shared-users quand >1, l'omet sinon (anti-partage par défaut)", async () => {
    const add = async (sharedUsers?: number) => {
      const calls: string[][] = [];
      const client = {
        talk: async (sentence: string[]) => {
          calls.push(sentence);
          return [] as Record<string, string>[];
        },
      };
      await ensureVoucherProfileOnRouter(client as never, {
        name: "01-SEMAINE",
        label: "1 semaine",
        durationCode: "7d",
        onLogin: ":put x",
        monitorInterval: "2m20s",
        monitorOnEvent: ":put m",
        sharedUsers,
      });
      return calls.find((s) => s[0] === "/ip/hotspot/user/profile/add")!;
    };
    assert.ok((await add(4)).includes("=shared-users=4"));
    assert.ok(!(await add(1)).some((a) => a.startsWith("=shared-users=")));
    assert.ok(!(await add(undefined)).some((a) => a.startsWith("=shared-users=")));
  });

  it("n'exige pas POOL-HOTSPOT sur un routeur sans auto-setup", async () => {
    const add = async (pool: () => Record<string, string>[]) => {
      let sent: string[] = [];
      const client = {
        talk: async (s: string[]) => {
          if (s[0] === "/ip/hotspot/user/profile/add") sent = s;
          return s[0] === "/ip/pool/print" ? pool() : [];
        },
      };
      await ensureVoucherProfileOnRouter(client as never, {
        name: "04-JOURS", label: "4 jours", durationCode: "4d", onLogin: ":put x", monitorInterval: "2m", monitorOnEvent: ":put m",
      });
      return sent.find((w) => w.startsWith("=address-pool="));
    };
    assert.equal(await add(() => []), undefined);
    assert.equal(await add(() => [{ name: "POOL-HOTSPOT" }]), "=address-pool=POOL-HOTSPOT");
    // Lecture en échec : on garde le comportement habituel.
    assert.equal(await add(() => { throw Error("timeout"); }), "=address-pool=POOL-HOTSPOT");
  });
});
