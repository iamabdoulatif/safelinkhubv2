"use client";

import { ChevronRight } from "lucide-react";
import { useTr } from "@/lib/i18n/phrases/client";

const STEP_LABELS: Record<number, string> = {
	1: "Connexion",
	2: "Topologie",
	3: "Auto-config",
	4: "Installation",
};

export default function StepIndicator({
	steps,
	currentStep,
	onStepClick,
	clickableSteps,
}: {
	steps: number[];
	currentStep: number;
	// Fourni → l'indicateur devient un moyen de NAVIGATION : cliquer une étape
	// (parmi `clickableSteps`, hors étape courante) y saute. Absent → purement
	// visuel (comportement historique, ex. écran de connexion étape 1).
	onStepClick?: (step: number) => void;
	clickableSteps?: number[];
}) {
  const tr = useTr();
	return (
		<div className="mt-4 flex flex-wrap items-center justify-center gap-1 sm:gap-1.5">
			<p
				aria-live="polite"
				className="w-full text-center text-sm font-medium text-ink sm:hidden"
			>
				{tr("Étape {0} : {1}", [currentStep, tr(STEP_LABELS[currentStep])])}
			</p>
			{steps.map((step, i) => {
				const done = step < currentStep;
				const active = step === currentStep;
				const clickable = Boolean(onStepClick) && (active || !clickableSteps || clickableSteps.includes(step));

				const circleClass = `flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full text-xs sm:text-sm font-bold transition-all duration-300 ${
					active
						? "animate-scale-in bg-brand text-ink ring-2 ring-ink shadow-sm"
						: done
							? "bg-brand text-ink"
							: "bg-clay text-ink-soft"
				} ${clickable ? "hover:ring-2 hover:ring-ink/40" : ""}`;
				const labelClass = `sr-only sm:not-sr-only text-xs font-medium tracking-wide uppercase ${
					active ? "text-ink" : done ? "text-ink-soft" : "text-ink-soft/60"
				} ${clickable ? "group-hover:text-ink" : ""}`;

				return (
					<div
						key={step}
						aria-current={!clickable && active ? "step" : undefined}
						className="flex items-center gap-1 sm:gap-1.5"
					>
						{clickable ? (
							<button
								type="button"
								onClick={() => !active && onStepClick?.(step)}
								title={active ? tr("Étape actuelle : {0}", [tr(STEP_LABELS[step])]) : tr("Aller à l'étape {0} : {1}", [step, tr(STEP_LABELS[step])])} aria-current={active ? "step" : undefined}
								className="group flex min-h-11 min-w-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-md bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
							>
								<div className={circleClass}>{step}</div>
								<span className={labelClass}>{tr(STEP_LABELS[step])}</span>
							</button>
						) : (
							<div className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-1">
								<div
									key={active ? `active-${currentStep}` : undefined}
									className={circleClass}
								>
									{step}
								</div>
								<span className={labelClass}>{tr(STEP_LABELS[step])}</span>
							</div>
						)}
						{i < steps.length - 1 && (
							<ChevronRight
								className={`h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 ${done ? "text-brand-deep" : "text-line-strong"}`}
							/>
						)}
					</div>
				);
			})}
		</div>
	);
}
