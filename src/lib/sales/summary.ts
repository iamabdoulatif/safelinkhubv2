/** Export CSV (séparateur « ; » : Excel en français l'ouvre sans assistant). */
export function salesCsv(
  sales: {
    createdAt: Date;
    username: string;
    phone: string;
    customerName: string | null;
    customerEmail: string | null;
    paymentReference: string | null;
    gateway?: string;
    routerName: string | null;
    packageName: string;
    priceCents: number;
    commissionCents: number;
  }[],
): string {
  const cell = (v: string | number) => {
    const s = String(v ?? "");
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ["Date", "Passerelle", "Référence", "Ticket", "Nom", "Email", "Téléphone", "Zone", "Forfait", "Montant XOF", "Commission XOF"].join(";"),
  ];
  for (const s of sales) {
    lines.push(
      [
        s.createdAt.toISOString(),
        s.gateway ?? "",
        s.paymentReference ?? "",
        s.username,
        s.customerName ?? "",
        s.customerEmail ?? "",
        s.phone,
        s.routerName ?? "",
        s.packageName,
        s.priceCents,
        s.commissionCents,
      ]
        .map(cell)
        .join(";"),
    );
  }
  return lines.join("\n");
}
