// Ne mesurer que les lignes de la page courante. Les en-têtes de groupe
// gardent leur nœud au repli, les écritures leur clé lors d'un changement de vue.
export function measureRows(region: HTMLElement) {
  const top = region.getBoundingClientRect().top;
  const rows = new Map<string | HTMLElement, { element: HTMLElement; y: number }>();
  for (const element of region.querySelectorAll<HTMLElement>("tbody:not([hidden]) > tr")) {
    const y = element.getBoundingClientRect().top - top;
    rows.set(element.dataset.gridRow ?? element, { element, y });
  }
  return rows;
}

type Positions = ReturnType<typeof measureRows>;

export function rowMotion(delta: number | undefined, regroup: boolean, height: number) {
  if (delta === undefined || (regroup && Math.abs(delta) >= height)) {
    return { from: -6, opacity: 0, duration: 180 };
  }
  if (Math.abs(delta) < 1) return null;
  // Les longues listes ne doivent pas traverser plusieurs écrans.
  const limit = Math.min(height, regroup ? 96 : 512);
  return { from: Math.sign(delta) * Math.min(Math.abs(delta), limit), opacity: 1, duration: 240 };
}

export function moveRows(region: HTMLElement, before: Positions, regroup: boolean) {
  const height = Math.min(region.clientHeight, window.innerHeight);
  const after = measureRows(region);
  for (const [key, { element, y }] of after) {
    const previous = before.get(key);
    const motion = rowMotion(previous ? previous.y - y : undefined, regroup, height);
    if (!motion || element.contains(document.activeElement)) continue;
    element.animate([
      { transform: `translateY(${motion.from}px)`, opacity: motion.opacity },
      { transform: "translateY(0)", opacity: 1 },
    ], {
      id: "finance-row",
      duration: motion.duration,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
  }
}
