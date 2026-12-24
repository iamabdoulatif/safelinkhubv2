import { redirect } from "next/navigation";

// L'agent local n'existe plus : un MikroTik neuf s'installe depuis la page
// Configuration routeur (une commande, une coupure de courant).
export default function AgentLocalPage() {
  redirect("/admin/settings/router-setup?new=1");
}
