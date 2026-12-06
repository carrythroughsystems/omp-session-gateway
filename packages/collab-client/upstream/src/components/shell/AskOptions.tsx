import type { CollabUiRequest } from "@oh-my-pi/pi-wire";
import { type ReactNode, useState } from "react";

type SelectRequest = Extract<CollabUiRequest, { kind: "select" }>;

interface AskOptionsProps {
	onPick(label: string): void;
	disabled: boolean;
	embedded: boolean;
	recommendedIndex: number | undefined;
	request: SelectRequest;
	sending: boolean;
}

/** Render host choices, with an explicit confirmation in the embedded composer. */
export function AskOptions({ onPick, disabled, embedded, recommendedIndex, request, sending }: AskOptionsProps): ReactNode {
	const initialIndex = request.initialIndex ?? request.checkedIndices?.[0];
	const [selectedIndex, setSelectedIndex] = useState<number | undefined>(
		initialIndex !== undefined && initialIndex >= 0 && initialIndex < request.options.length
			? initialIndex
			: undefined,
	);
	const selected = selectedIndex === undefined ? undefined : request.options[selectedIndex];
	const selectedLabel =
		selected === undefined ? undefined : typeof selected === "string" ? selected : selected.label;

	return (
		<>
			<div className="sh-ask-options">
				{request.options.map((option, index) => {
					const label = typeof option === "string" ? option : option.label;
					const checked = embedded || sending
						? selectedIndex === index
						: request.checkedIndices?.includes(index) ?? false;
					return (
						<button
							key={`${request.reqId}-${index}-${label}`}
							type="button"
							className={`sh-ask-option${checked ? " sh-ask-option-checked" : ""}`}
							aria-pressed={checked}
							disabled={disabled}
							onClick={() => {
								setSelectedIndex(index);
								if (!embedded) onPick(label);
							}}
						>
							<span
								className={`sh-ask-option-marker sh-ask-option-marker-${request.selectionMarker ?? "radio"}`}
								aria-hidden="true"
							>
								{embedded ? (
									checked && <span className="sh-ask-option-marker-dot" />
								) : request.selectionMarker === "checkbox" ? (
									checked ? "☑" : "☐"
								) : checked ? (
									"◉"
								) : (
									"○"
								)}
							</span>
							<span className="sh-ask-option-copy">
								<span className="sh-ask-option-heading">
									<span className="sh-ask-option-label">
										{embedded ? `${index + 1} · ${label}` : label}
									</span>
									{index === recommendedIndex && (
										<span className="sh-ask-option-recommended">Recommended</span>
									)}
								</span>
								{typeof option !== "string" && option.description && (
									<span className="sh-ask-option-description">{option.description}</span>
								)}
							</span>
						</button>
					);
				})}
			</div>
			{embedded && (
				<button
					type="button"
					className="sh-btn sh-btn-primary sh-ask-send"
					disabled={disabled || selectedLabel === undefined}
					onClick={selectedLabel === undefined ? undefined : () => onPick(selectedLabel)}
				>
					{sending ? "Sending…" : "Send"}
				</button>
			)}
		</>
	);
}
