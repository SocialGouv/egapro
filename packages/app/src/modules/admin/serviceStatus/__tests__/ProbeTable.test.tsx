import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProbeTable } from "../ProbeTable";
import { NOW, serviceProbe } from "./fixtures";

const tableHeaders = (table: HTMLElement): string[] =>
	within(table)
		.getAllByRole("columnheader")
		.map((header) => header.querySelector("span")?.textContent ?? "");

describe("ProbeTable", () => {
	it("renders a captioned table with column headers", () => {
		render(<ProbeTable probes={[]} referenceTime={NOW} />);

		const table = screen.getByRole("table", {
			name: /Sondes de service/,
		});
		const headers = within(table).getAllByRole("columnheader");

		expect(tableHeaders(table)).toEqual([
			"Service",
			"Criticité",
			"État",
			"Dernière vérification",
			"Latence",
			"Depuis",
			"Dernier message",
		]);
		for (const header of headers) {
			expect(header).toHaveAttribute("scope", "col");
		}
	});

	it("carries every state as a label, never colour alone", () => {
		render(
			<ProbeTable
				probes={[serviceProbe({ status: "unavailable", lastError: "timeout" })]}
				referenceTime={NOW}
			/>,
		);

		const badge = screen.getByText("Indisponible");
		expect(badge).toHaveClass("fr-badge", "fr-badge--error");
		expect(screen.getByText("Critique")).toBeInTheDocument();
		expect(screen.getByText("timeout")).toBeInTheDocument();
	});

	it("shows the unknown status of a stale probe", () => {
		render(
			<ProbeTable
				probes={[serviceProbe({ status: "unknown" })]}
				referenceTime={NOW}
			/>,
		);

		expect(screen.getByText("Inconnu")).toBeInTheDocument();
		expect(screen.queryByText("Opérationnel")).not.toBeInTheDocument();
	});

	it("explains a column with a help tooltip", () => {
		render(<ProbeTable probes={[]} referenceTime={NOW} />);

		expect(
			screen.getByRole("tooltip", { name: /Temps de réponse/ }),
		).toBeInTheDocument();
	});

	it("tells how often the probe is checked", () => {
		render(
			<ProbeTable
				probes={[serviceProbe({ intervalSeconds: 900 })]}
				referenceTime={NOW}
			/>,
		);

		expect(screen.getByText(/Relevé toutes les 15 min/)).toBeInTheDocument();
	});

	it("names an empty inventory instead of rendering an empty table body", () => {
		render(<ProbeTable probes={[]} referenceTime={NOW} />);

		expect(
			screen.getByText("Aucune sonde de service enregistrée."),
		).toBeInTheDocument();
	});
});
