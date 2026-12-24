import Image from "next/image";

export default function LandingPreloader({ locale }: { locale: "fr" | "en" }) {
	return (
		<div
			lang={locale}
			role="status"
			className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-slate-deep px-6 text-paper"
		>
			<div className="flex items-center gap-3">
				<Image
					src="/safelinkhub-mark-dark.svg"
					alt=""
					width={48}
					height={47}
					aria-hidden="true"
				/>
				<span
					translate="no"
					className="font-display text-2xl font-extrabold tracking-tight"
				>
					SafeLinkHub
				</span>
			</div>
			<div
				aria-hidden="true"
				className="h-1 w-32 overflow-hidden rounded-full bg-paper/20"
			>
				<div className="h-full w-1/3 rounded-full bg-brand motion-safe:animate-pulse" />
			</div>
			<span className="text-sm text-paper/70">
				{locale === "fr" ? "Chargement…" : "Loading…"}
			</span>
		</div>
	);
}
