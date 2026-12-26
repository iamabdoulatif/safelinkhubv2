"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export default function CopyCommand({ command }: { command: string }) {
	const [copied, setCopied] = useState(false);
	const [copyError, setCopyError] = useState(false);

	async function copyCommand() {
		try {
			await navigator.clipboard.writeText(command);
			setCopyError(false);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			setCopied(false);
			setCopyError(true);
		}
	}

	return (
		<div className="mt-2">
			<pre className="code-block whitespace-pre-wrap break-all select-all p-4">
				{command}
			</pre>
			<button
				type="button"
				onClick={copyCommand}
				className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg bg-slate-deep px-4 py-2 text-sm font-semibold text-white hover:bg-slate-deep-line"
			>
				{copied ? (
					<Check className="h-4 w-4" aria-hidden="true" />
				) : (
					<Copy className="h-4 w-4" aria-hidden="true" />
				)}
				<span>{copied ? "Copié" : "Copier la commande"}</span>
			</button>
			<p role="status" className="mt-2 text-sm text-ink-soft">
				{copyError
					? "Copie impossible. Sélectionnez la commande et copiez-la manuellement."
					: copied
						? "Commande copiée."
						: ""}
			</p>
		</div>
	);
}
