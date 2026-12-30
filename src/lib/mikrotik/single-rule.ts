import type { RouterOSClient } from "./client";

type Sentence = Record<string, string>;

/** Ce qui fait que deux règles de même commentaire sont la même règle. L'adresse
 * du conteneur n'en fait pas partie : une copie peut viser une ancienne adresse. */
const SAME_RULE = ["chain", "action", "protocol", "dst-port", "in-interface", "src-address", "src-address-list"];

/** Règle orpheline : RouterOS remplace par « *C » le nom d'une interface
 * supprimée. Elle ne filtre plus rien (relevé sur BROUNON-HSPT et HSPT-KANI). */
const isOrphan = (row: Sentence) => (row["in-interface"] ?? "").startsWith("*");

/**
 * Notre règle de pare-feu, en UN exemplaire : lit, retire les copies, rend celle
 * qui reste. `null` = elle manque, à ajouter. `"unreadable"` = le routeur a refusé
 * la lecture, ne RIEN ajouter : la synchro suivante réessaie. Ce refus passait
 * pour « aucune règle » et en faisait ajouter une ; rien ne retirait ensuite les
 * copies (51 règles au lieu de 2 sur BROUNON-HSPT, 30/12/2026).
 */
export async function keepSingleRule(
  client: RouterOSClient,
  findExisting: string[],
  log?: string[],
): Promise<Sentence | null | "unreadable"> {
  let rows: Sentence[];
  try {
    rows = (await client.talk(findExisting)).filter((row) => row[".id"] && row.dynamic !== "true");
  } catch (err) {
    log?.push(`SKIP: règles illisibles, rien ajouté (${findExisting.at(-1)}): ${err instanceof Error ? err.message : "error"}`);
    return "unreadable";
  }
  const live = rows.filter((row) => !isOrphan(row));
  const kept = live.find((row) => row.disabled !== "true") ?? live[0] ?? null;

  const copies = rows.filter(
    (row) => isOrphan(row) || (row !== kept && SAME_RULE.every((key) => row[key] === kept?.[key])),
  );
  if (copies.length > 0) {
    const ids = copies.map((row) => row[".id"]).join(",");
    try {
      await client.talk([findExisting[0].replace(/print$/, "remove"), `=numbers=${ids}`]);
      log?.push(`OK: ${copies.length} copie(s) retirée(s) — ${copies[0].comment}`);
    } catch (err) {
      // Sans gravité : on réessaie à la prochaine synchro.
      log?.push(`SKIP: copies non retirées (${copies[0].comment}): ${err instanceof Error ? err.message : "error"}`);
    }
  }
  return kept;
}
