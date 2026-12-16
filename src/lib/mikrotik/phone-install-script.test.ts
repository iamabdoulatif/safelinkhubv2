import assert from "node:assert/strict";
import { it } from "node:test";
import { DEVICE_MODE_UNLOCK_COMMAND, phoneInstallScript } from "./provisioning-commands";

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
