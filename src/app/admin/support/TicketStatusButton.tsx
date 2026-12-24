"use client";

import { useTransition } from "react";
import Button from "@/components/ui/Button";
import { setSupportTicketStatus } from "@/lib/support/actions";

/** Équipe SafeLinkHub : clôt une demande, ou la rouvre. */
export default function TicketStatusButton({ id, resolved }: { id: string; resolved: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={pending}
      onClick={() => start(async () => void (await setSupportTicketStatus(id, resolved ? "open" : "resolved")))}
    >
      {resolved ? "Rouvrir" : "Marquer résolu"}
    </Button>
  );
}
