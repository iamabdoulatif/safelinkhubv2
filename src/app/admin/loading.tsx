/**
 * Squelette commun à tout /admin. Seuls 4 écrans sur 53 avaient le leur : sur
 * les autres, un clic dans le menu ne montrait rien tant que le serveur
 * n'avait pas fini ses requêtes — l'exploitant recliquait. La barre latérale
 * reste interactive pendant ce temps (elle vit dans le layout).
 */
export default function AdminLoading() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse">
      <span className="sr-only">Chargement…</span>
      <div className="h-7 w-52 rounded-lg bg-line-soft" />
      <div className="mt-2 h-4 w-full max-w-md rounded bg-line-soft" />
      <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((cell) => (
          <div key={cell} className="h-24 rounded-xl border border-line bg-paper" />
        ))}
      </div>
      <div className="mt-5 h-80 rounded-xl border border-line bg-paper" />
    </div>
  );
}
