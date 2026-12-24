import assert from "node:assert/strict";
import { it } from "node:test";
import { DEVICE_MODE_UNLOCK_COMMAND, phoneInstallScript, terminalInstallCommand } from "./provisioning-commands";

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
});

it("la ligne New Terminal range le script du téléphone tel quel, puis le lance", () => {
  const inner = ':local x "A"; :log info ("SLH $x ?"); /interface/ethernet/set [find name=ether1] name=E1-WAN-FAI';
  const line = terminalInstallCommand(inner);
  // Une seule ligne : le terminal exécute chaque retour à la ligne.
  assert.ok(!line.includes("\n"));
  const m = /source="((?:\\.|[^"\\])*)"; \/system\/script\/run /.exec(line);
  assert.ok(m, "source entre guillemets, suivie du lancement");
  // Le `?` nu ouvrirait l'aide du terminal.
  assert.ok(!/(^|[^\\])\?/.test(m[1]));
  const unescaped = m[1].replace(/\\r\\n/g, "\n").replace(/\\(.)/g, "$1");
  assert.equal(unescaped, phoneInstallScript(inner));
});
