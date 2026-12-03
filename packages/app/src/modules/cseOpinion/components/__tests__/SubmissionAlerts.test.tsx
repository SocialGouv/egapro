import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import {
	type SubmissionAlertSnapshot,
	SubmissionAlerts,
} from "../SubmissionAlerts";

const SNAPSHOT: SubmissionAlertSnapshot = {
	attempt: 1,
	noFile: false,
	missing: [
		{ id: "a", message: "Avis A manquant" },
		{ id: "b", message: "Avis B manquant" },
	],
	unassociated: true,
};

function renderAlerts(
	overrides: Partial<React.ComponentProps<typeof SubmissionAlerts>> = {},
) {
	return render(
		<SubmissionAlerts
			returnFocusRef={createRef<HTMLElement>()}
			snapshot={SNAPSHOT}
			stillMissingIds={new Set(["a", "b"])}
			stillNoFile={false}
			stillUnassociated
			{...overrides}
		/>,
	);
}

function alertTexts() {
	return screen.queryAllByRole("alert").map((alert) => alert.textContent);
}

describe("SubmissionAlerts", () => {
	it("announces each frozen error in its own dismissible alert, focused as a group", () => {
		renderAlerts();

		const alerts = screen.getAllByRole("alert");
		expect(alerts).toHaveLength(3);
		expect(alerts[0]).toHaveTextContent("Un avis CSE est manquant");
		expect(alerts[0]).toHaveTextContent("Avis A manquant");
		expect(alerts[1]).toHaveTextContent("Un avis CSE est manquant");
		expect(alerts[1]).toHaveTextContent("Avis B manquant");
		expect(alerts[2]).toHaveTextContent("Type d'avis non renseigné");
		for (const alert of alerts) {
			expect(
				within(alert).getByRole("button", { name: "Masquer le message" }),
			).toBeInTheDocument();
			expect(document.activeElement).toContainElement(alert);
		}
	});

	it("announces the no-file error with its description", () => {
		renderAlerts({
			snapshot: { attempt: 1, noFile: true, missing: [], unassociated: false },
			stillNoFile: true,
		});

		const alert = screen.getByRole("alert");
		expect(alert).toHaveTextContent("Aucun avis déposé");
		expect(alert).toHaveTextContent(
			"Vous devez déposer le ou les avis de votre CSE au format PDF avant de transmettre.",
		);
	});

	it("drops the entries that are no longer outstanding", () => {
		renderAlerts({
			stillMissingIds: new Set(["b"]),
			stillUnassociated: false,
		});

		const texts = alertTexts();
		expect(texts).toHaveLength(1);
		expect(texts[0]).toContain("Avis B manquant");
	});

	it("never adds an entry that was not part of the snapshot", () => {
		renderAlerts({
			stillMissingIds: new Set(["a", "b", "c"]),
			stillNoFile: true,
		});

		const texts = alertTexts().join(" ");
		expect(texts).not.toContain("Aucun avis déposé");
		expect(texts).not.toContain("Avis C");
	});

	it("renders nothing once every frozen error is resolved", () => {
		renderAlerts({
			stillMissingIds: new Set(),
			stillUnassociated: false,
		});

		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("hides only the dismissed alert and returns focus to the given element", async () => {
		const user = userEvent.setup();
		const returnFocusRef = createRef<HTMLButtonElement>();
		render(
			<>
				<SubmissionAlerts
					returnFocusRef={returnFocusRef}
					snapshot={SNAPSHOT}
					stillMissingIds={new Set(["a", "b"])}
					stillNoFile={false}
					stillUnassociated
				/>
				<button ref={returnFocusRef} type="submit">
					Transmettre
				</button>
			</>,
		);

		const [firstAlert] = screen.getAllByRole("alert");
		await user.click(
			within(firstAlert as HTMLElement).getByRole("button", {
				name: "Masquer le message",
			}),
		);

		const texts = alertTexts();
		expect(texts).toHaveLength(2);
		expect(texts.join(" ")).not.toContain("Avis A manquant");
		expect(screen.getByRole("button", { name: "Transmettre" })).toHaveFocus();
	});

	it("renders nothing once every outstanding alert is dismissed", async () => {
		const user = userEvent.setup();
		renderAlerts({
			snapshot: { attempt: 1, noFile: true, missing: [], unassociated: false },
			stillNoFile: true,
		});

		await user.click(
			screen.getByRole("button", { name: "Masquer le message" }),
		);

		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});
});
