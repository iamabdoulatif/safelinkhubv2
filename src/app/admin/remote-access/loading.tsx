export default function RemoteAccessLoading() {
  return (
    <div role="status" aria-label="Chargement des accès distants" className="animate-pulse">
      <div className="h-8 w-44 rounded-lg bg-clay" />
      <div className="mt-2 h-5 w-64 max-w-full rounded-lg bg-clay" />
      <div className="mt-6 h-11 rounded-xl bg-clay" />
      <div className="mt-6 divide-y divide-line-soft overflow-hidden rounded-xl border border-line bg-paper">
        {[0, 1, 2, 3, 4, 5].map((item) => (
          <div key={item} className="flex h-[4.5rem] items-center px-4">
            <div className="h-4 w-40 rounded bg-clay" />
          </div>
        ))}
      </div>
    </div>
  );
}
