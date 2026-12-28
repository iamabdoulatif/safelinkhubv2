/**
 * Méthodes absentes des navigateurs Android qui ne se mettent plus à jour
 * (Chrome 73 à 98), employées par Next, React ou nos pages. Chargé avant
 * l'hydratation. La syntaxe, elle, est traduite selon « browserslist »
 * (package.json) : le portail captif s'ouvre sur ces téléphones.
 */
type Trou = Record<string, unknown>;

function combler(cible: object, nom: string, valeur: unknown) {
  if (!(nom in cible)) Object.defineProperty(cible, nom, { value: valeur, writable: true, configurable: true });
}

function at(this: ArrayLike<unknown>, i: number) {
  const n = Math.trunc(i) || 0;
  return this[n < 0 ? this.length + n : n];
}

for (const proto of [Array.prototype, String.prototype, Object.getPrototypeOf(Uint8Array.prototype) as object]) combler(proto, "at", at);

combler(Array.prototype, "findLast", function (this: unknown[], test: (v: unknown, i: number, l: unknown[]) => unknown) {
  for (let i = this.length - 1; i >= 0; i--) if (test(this[i], i, this)) return this[i];
  return undefined;
});

combler(Object, "hasOwn", (o: Trou, cle: PropertyKey) => Object.prototype.hasOwnProperty.call(o, cle));

combler(String.prototype, "replaceAll", function (this: string, cherche: string | RegExp, par: string) {
  return typeof cherche === "string" ? this.split(cherche).join(par) : this.replace(cherche, par);
});

combler(Promise, "allSettled", (promesses: Iterable<unknown>) =>
  Promise.all(
    Array.from(promesses, (p) =>
      Promise.resolve(p).then(
        (value) => ({ status: "fulfilled", value }),
        (reason) => ({ status: "rejected", reason }),
      ),
    ),
  ),
);
