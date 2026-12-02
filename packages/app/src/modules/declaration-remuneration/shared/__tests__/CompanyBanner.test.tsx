import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GIP_WORKFORCE_VOLUNTARY_DISPLAY } from "~/modules/domain";
import { CompanyBanner } from "../CompanyBanner";

const defaultCompany = {
	name: "Alpha Solutions",
	siren: "123456789",
	gipWorkforce: 256,
	hasCse: true,
};

describe("CompanyBanner", () => {
	it("renders breadcrumb with 3 items: Mon espace, company name and current page label", () => {
		render(
			<CompanyBanner company={defaultCompany} currentPageLabel="Déclaration" />,
		);

		const link = screen.getByRole("link", { name: "Mon espace" });
		expect(link).toHaveAttribute("href", "/");

		expect(screen.getByText("Déclaration")).toBeInTheDocument();

		const nav = screen.getByRole("navigation");
		expect(nav).toHaveTextContent("Alpha Solutions");
	});

	it("renders formatted SIREN with label", () => {
		render(
			<CompanyBanner company={defaultCompany} currentPageLabel="Déclaration" />,
		);

		expect(screen.getByText("SIREN :")).toBeInTheDocument();
		expect(screen.getByText(/123 456 789/)).toBeInTheDocument();
	});

	it("renders the company datapoints in the title grey", () => {
		render(
			<CompanyBanner company={defaultCompany} currentPageLabel="Déclaration" />,
		);

		expect(screen.getByText("SIREN :").closest(".fr-text-title--grey")).toBe(
			screen.getByText(/123 456 789/).closest(".fr-text-title--grey"),
		);
		expect(
			screen.getByText("SIREN :").closest(".fr-text-title--grey"),
		).not.toBeNull();
	});

	it("renders company name as bold paragraph", () => {
		render(
			<CompanyBanner company={defaultCompany} currentPageLabel="Déclaration" />,
		);

		const boldName = screen.getByText("Alpha Solutions", {
			selector: "p",
		});
		expect(boldName).toBeInTheDocument();
		expect(boldName).toHaveClass("fr-text--bold");
	});

	it("renders workforce and CSE values", () => {
		render(
			<CompanyBanner company={defaultCompany} currentPageLabel="Déclaration" />,
		);

		expect(screen.getByText("256")).toBeInTheDocument();
		expect(screen.getByText("Oui")).toBeInTheDocument();
	});

	it("keeps the workforce label and shows 'moins de 50' as value when gipWorkforce is null, hiding the CSE datapoint", () => {
		render(
			<CompanyBanner
				company={{ ...defaultCompany, gipWorkforce: null }}
				currentPageLabel="Déclaration"
			/>,
		);

		expect(screen.getByText(/Effectif annuel moyen en/)).toBeInTheDocument();
		expect(
			screen.getByText(GIP_WORKFORCE_VOLUNTARY_DISPLAY),
		).toBeInTheDocument();
		expect(screen.queryByText("Existence d'un CSE :")).not.toBeInTheDocument();
	});

	it("shows 'moins de 50' instead of the exact headcount of a company present in the GIP file below the threshold", () => {
		// Issue 3914: the bracket was keyed on "absent from the GIP file", so a
		// company present with 37 employees rendered "37".
		render(
			<CompanyBanner
				company={{ ...defaultCompany, gipWorkforce: 37 }}
				currentPageLabel="Déclaration"
			/>,
		);

		expect(
			screen.getByText(GIP_WORKFORCE_VOLUNTARY_DISPLAY),
		).toBeInTheDocument();
		expect(screen.queryByText("37")).not.toBeInTheDocument();
	});

	it("floors a decimal gipWorkforce and hides the CSE datapoint below 100", () => {
		render(
			<CompanyBanner
				company={{ ...defaultCompany, gipWorkforce: 99.97 }}
				currentPageLabel="Déclaration"
			/>,
		);

		expect(screen.getByText("99")).toBeInTheDocument();
		expect(screen.queryByText("100")).not.toBeInTheDocument();
		expect(screen.queryByText("Existence d'un CSE :")).not.toBeInTheDocument();
	});

	it("shows the CSE datapoint when gipWorkforce is exactly 250", () => {
		render(
			<CompanyBanner
				company={{ ...defaultCompany, gipWorkforce: 250 }}
				currentPageLabel="Déclaration"
			/>,
		);

		expect(screen.getByText("250")).toBeInTheDocument();
		expect(screen.getByText("Existence d'un CSE :")).toBeInTheDocument();
	});

	it("shows 'Non renseigné' when hasCse is null", () => {
		render(
			<CompanyBanner
				company={{ ...defaultCompany, hasCse: null }}
				currentPageLabel="Déclaration"
			/>,
		);

		expect(screen.getByText("Non renseigné")).toBeInTheDocument();
	});

	it("shows 'Non' when hasCse is false", () => {
		render(
			<CompanyBanner
				company={{ ...defaultCompany, hasCse: false }}
				currentPageLabel="Déclaration"
			/>,
		);

		expect(screen.getByText("Non")).toBeInTheDocument();
	});
});
