import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { usbToErase } from "./device-catalog";
import {
  DEVICE_MODE_UNLOCK_COMMAND,
  diskLabelFor,
  phoneInstallScript,
  removableMediaNotice,
  terminalInstallCommand,
} from "./provisioning-commands";

// Essayé sur RouterOS 7.25.1 (device-mode home → coupure → installé seul).
it("le script du téléphone arme la reprise AVANT de demander le déblocage, puis installe", () => {
  const script = phoneInstallScript(':put "INSTALL"');
  // Le client DHCP retrouve le script par son en-tête.
  assert.ok(script.startsWith("# SafeLinkHub\n"));
  assert.ok(script.includes('where source~\\"^# SafeLinkHub\\"'));
  // Variables échappées : elles ne valent rien au moment de poser le script DHCP.
  assert.ok(script.includes(":if (\\$bound=1 && "));

  const at = (part: string) => {
    assert.equal(script.split(part).length, 2, `une seule fois : ${part}`);
    return script.indexOf(part);
  };
  assert.ok(at("set [find] script=\":if") < at(DEVICE_MODE_UNLOCK_COMMAND));
  // La reprise est retirée avant d'installer, sinon chaque bail DHCP réinstalle.
  assert.ok(at(":if (!$locked)") < at('set [find] script=""'));
  assert.ok(at('set [find] script=""') < at(':put "INSTALL"'));
  // Pas d'internet : un DNS de secours, puis un message, jamais l'installation à l'aveugle.
  assert.ok(at("/ip/dns/set servers=") < at(":if ($ok) do={"));
  assert.ok(at(":if ($ok) do={") < at(':put "INSTALL"'));
  assert.ok(at(':put "INSTALL"') < at("pas d'internet sur ce routeur"));
  // Sans client DHCP (routeur sans config d'usine), on en pose un sur ether1 AVANT d'armer la reprise.
  assert.ok(at('/ip/dhcp-client/add interface=') < at("set [find] script=\":if"));
  assert.ok(script.includes('default-name="ether1"'));
});

it("New Terminal : des lignes courtes qui rangent le script du téléphone tel quel, puis le lancent", () => {
  const inner = ':local x "A"; :log info ("SLH $x ?"); /interface/ethernet/set [find name=ether1] name=E1-WAN-FAI';
  const lines = terminalInstallCommand(inner).split("\n");
  assert.equal(lines.pop(), "", "retour final : la dernière ligne part toute seule");
  const last = lines.pop()!;
  assert.equal(lines.shift(), ':global slh ""');
  const source = lines
    .map((line) => {
      // WinBox 3 coupe les longues lignes.
      assert.ok(line.length < 300, `ligne de ${line.length} caractères`);
      const m = /^:set slh \(\$slh \. "((?:\\.|[^"\\])*)"\)$/.exec(line);
      assert.ok(m, line);
      // Le `?` nu ouvrirait l'aide du terminal.
      assert.ok(!/(^|[^\\])\?/.test(m[1]));
      return m[1].replace(/\\(.)/g, (_, c) => (c === "r" ? "\r" : c === "n" ? "\n" : c));
    })
    .join("");
  assert.equal(source.replace(/\r\n/g, "\n"), phoneInstallScript(inner));
  // Collage incomplet : rien n'est lancé.
  assert.ok(last.startsWith(`:if ([:len $slh] = ${source.length}) do={`));
  assert.ok(last.indexOf("/system/script/run") < last.indexOf("} else={"));
});

it("clé USB / microSD : la commande d'installation n'efface jamais rien", async () => {
  assert.doesNotMatch(phoneInstallScript(':put "INSTALL"'), /\/disk\b/);
  // Le script importé ensuite tourne sans écran : personne pour donner l'accord.
  const vpn = await readFile("src/app/api/router/v1/[slug]/scripts/install-vpn/route.ts", "utf8");
  assert.doesNotMatch(vpn, /disk\s*\/?\s*format/);
});

it("clé à effacer : tout sauf ext4, format illisible compris", () => {
  assert.equal(usbToErase([{ slot: "usb1", fs: "ext4" }]), null); // 7.19
  assert.equal(usbToErase([{ slot: "usb1", "file-system": "ext4" }]), null);
  assert.equal(usbToErase([{ slot: "disk1", fs: "vfat" }, { slot: "tmp", type: "tmpfs" }]), null);
  assert.deepEqual(usbToErase([{ slot: "usb2", "file-system": "", fs: "exfat" }]), { slot: "usb2", fs: "exfat" });
  assert.deepEqual(usbToErase([{ slot: "usb1" }]), { slot: "usb1", fs: "" });
  assert.deepEqual(usbToErase([{ slot: "usb1", fs: "-" }]), { slot: "usb1", fs: "" }); // clé vierge, 7.25.2
});

it("nom de volume : 16 caractères, sans accent ni espace, repli sans nom", () => {
  assert.equal(diskLabelFor("Zone Médina Wifi"), "Zone-Medina-Wifi");
  assert.equal(diskLabelFor("HSPT-QUARTIER-DU-PORT-2"), "HSPT-QUARTIER-DU");
  assert.equal(diskLabelFor("  «  »  "), "SAFELINKHUB");
  assert.equal(diskLabelFor(undefined), "SAFELINKHUB");
});

it("avertissement écrit selon le modèle détecté", () => {
  assert.match(removableMediaNotice("hAP ax3"), /^hAP ax³ : une clé USB .* nécessaire/);
  assert.match(removableMediaNotice("RB4011iGS+"), /aucune clé nécessaire/);
  for (const m of ["hAP ax lite", "hAP ax²", "cAP ax", "cAP ac"]) assert.match(removableMediaNotice(m), /pas de port USB, aucune clé/);
  for (const m of ["hAP ax3", "hAP ac3", "L009UiGS-2HaxD-IN"]) assert.doesNotMatch(removableMediaNotice(m), /pas de port USB/);
  assert.match(removableMediaNotice(null), /^Cette commande n'efface rien/);
  for (const m of ["hAP ax3", "RB4011iGS+", null]) assert.match(removableMediaNotice(m), /demandera votre accord avant de l'effacer/);
});
