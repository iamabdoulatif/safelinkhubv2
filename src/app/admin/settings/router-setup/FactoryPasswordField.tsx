"use client";

import { useState } from "react";
import { Field, Input } from "@/components/ui/Field";
import type { MikrotikLabel } from "@/lib/mikrotik/label-parse";
import LabelScanButton from "./LabelScanButton";
import { useTr } from "@/lib/i18n/phrases/client";

/**
 * Mot de passe WinBox d'usine (étiquette sous le routeur ou guide), saisi ou
 * scanné, envoyé dans le formulaire sous `factoryPassword` et gardé chiffré.
 * Affiché en clair, en chasse fixe : l'utilisateur le compare à l'étiquette.
 */
export default function FactoryPasswordField({ onLabel }: { onLabel?: (label: MikrotikLabel) => void }) {
  const tr = useTr();
  const [value, setValue] = useState("");
  const [scanned, setScanned] = useState(false);

  return (
    <div className="space-y-2">
      <Field
        id="factory-password"
        label={tr("Mot de passe de l'étiquette (facultatif)")}
        hint={
          scanned
            ? tr("Lu par l'IA : comparez chaque caractère à l'étiquette (0/O, 1/I, 6/G, 5/S) et corrigez si besoin.")
            : tr("Imprimé sous le routeur ou sur son guide, à côté de « User: admin ». Gardé chiffré par SafeLinkHub.")
        }
      >
        <Input
          name="factoryPassword"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setScanned(false);
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={64}
          placeholder={tr("ex. QWERTY2345")}
          className="font-mono tracking-wider"
        />
      </Field>
      <LabelScanButton
        onResult={(label) => {
          if (label.password) {
            setValue(label.password);
            setScanned(true);
          }
          onLabel?.(label);
        }}
      />
    </div>
  );
}
