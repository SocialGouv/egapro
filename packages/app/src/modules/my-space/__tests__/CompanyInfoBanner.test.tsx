import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
	GIP_WORKFORCE_VOLUNTARY_DISPLAY,
	getWorkforceYear,
} from "~/modules/domain";
import { CompanyInfoBanner } from "../CompanyInfoBanner";
import type { CompanyDetail } from "../types";

// gipWorkforce is >= 100 by default so the CSE row is visible in tests
// exercising the historical CSE badge/value behavior.
const baseCompany: CompanyDetail = {
	siren: "532847196",
	name: "Alpha Solutions",
	address: null,
	nafCode: null,
	nafLabel: null,
	countryCode: null,
	countryLabel: "FRANCE",
	departmentLabel: null,
	gipWorkforce: 250,
	hasCse: null,
	identityUnavailable: false,
};

describe("CompanyInfoBanner", () => {
	it("renders the company name as the page h1 heading", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.getByRole("heading", { level: 1, name: "Alpha Solutions" }),
		).toBeInTheDocument();
	});

	it("structures company data as a description list", () => {
		const { container } = render(
			<CompanyInfoBanner
				company={{ ...baseCompany, address: "12 RUE DE PARIS, 75001 PARIS" }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		const terms = Array.from(container.querySelectorAll("dl dt")).map(
			(dt) => dt.textContent,
		);
		expect(terms).toContain("SIREN :");
		expect(terms).toContain("Adresse :");
		expect(terms).toContain("Existence d'un CSE :");
	});

	it("renders the formatted SIREN", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("532 847 196")).toBeInTheDocument();
	});

	it("does not render a breadcrumb", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.queryByRole("navigation", { name: "vous êtes ici :" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("link", { name: "Mon espace" }),
		).not.toBeInTheDocument();
	});

	it("renders the address when provided", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, address: "12 RUE DE PARIS, 75001 PARIS" }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.getByText("12 Rue de Paris, 75001 Paris"),
		).toBeInTheDocument();
	});

	it("renders the NAF code when provided", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, nafCode: "62.01Z" }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("62.01Z")).toBeInTheDocument();
	});

	it("renders the NAF code with its activity label when provided", () => {
		render(
			<CompanyInfoBanner
				company={{
					...baseCompany,
					nafCode: "62.01Z",
					nafLabel: "Programmation informatique",
				}}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.getByText("62.01Z — Programmation informatique"),
		).toBeInTheDocument();
	});

	it("renders the workforce when provided", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: 150 }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("150")).toBeInTheDocument();
	});

	it("labels the workforce with the N-1 reference year, not the current campaign year", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.getByText(`Effectif annuel moyen en ${getWorkforceYear()} :`),
		).toBeInTheDocument();
	});

	it("renders 'À compléter' badge while the year's answer is unknown", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("À compléter")).toBeInTheDocument();
	});

	it("renders 'Oui' when the year's answer is true", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={true}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("Oui")).toBeInTheDocument();
	});

	it("renders 'Non' when the year's answer is false", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={false}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("Non")).toBeInTheDocument();
	});

	it("renders the year's answer, not the live company column", () => {
		// #4228: the banner used `company.hasCse`, so a correction on the live
		// column could contradict the answer frozen with the year.
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, hasCse: true }}
				cseAnswer={false}
				cseLocked
			/>,
		);
		expect(screen.getByText("Non")).toBeInTheDocument();
		expect(screen.queryByText("Oui")).not.toBeInTheDocument();
	});

	it("renders 'Non renseigné' for a completed year that was never answered", () => {
		// The question cannot be asked any more, so 'À compléter' would promise
		// an edit the user has no way to perform.
		render(
			<CompanyInfoBanner company={baseCompany} cseAnswer={null} cseLocked />,
		);
		expect(screen.getByText("Non renseigné")).toBeInTheDocument();
		expect(screen.queryByText("À compléter")).not.toBeInTheDocument();
	});

	it("does not render address when null", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.queryByText(/rue|avenue|boulevard/i)).not.toBeInTheDocument();
	});

	it("does not render NAF code section when nafCode is null", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.queryByText("Code NAF :")).not.toBeInTheDocument();
	});

	it("renders 'moins de 50' and hides the CSE row when gipWorkforce is null", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: null }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.getByText(GIP_WORKFORCE_VOLUNTARY_DISPLAY),
		).toBeInTheDocument();
		expect(screen.queryByText("Existence d'un CSE :")).not.toBeInTheDocument();
	});

	it("shows 'moins de 50' instead of the exact headcount of a company present in the GIP file below the threshold", () => {
		// Issue 3914: the bracket was keyed on "absent from the GIP file", so a
		// company present with 37 employees rendered "37".
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: 37 }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.getByText(GIP_WORKFORCE_VOLUNTARY_DISPLAY),
		).toBeInTheDocument();
		expect(screen.queryByText("37")).not.toBeInTheDocument();
	});

	it("floors the workforce display and hides the CSE row below the 100 threshold", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: 99.97 }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("99")).toBeInTheDocument();
		expect(screen.queryByText("Existence d'un CSE :")).not.toBeInTheDocument();
	});

	it("shows the workforce and the CSE row at or above the 100 threshold", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: 250 }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(screen.getByText("250")).toBeInTheDocument();
		expect(screen.getByText("Existence d'un CSE :")).toBeInTheDocument();
	});

	it("renders the 'Modifier' button at or above the 100 threshold", () => {
		render(
			<CompanyInfoBanner
				company={baseCompany}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.getByRole("button", { name: "Modifier" }),
		).toBeInTheDocument();
	});

	it("hides the 'Modifier' button between 50 and 99 (nothing is editable)", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: 70 }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.queryByRole("button", { name: "Modifier" }),
		).not.toBeInTheDocument();
	});

	it("hides the 'Modifier' button just below the 100 threshold", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: 99.97 }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.queryByRole("button", { name: "Modifier" }),
		).not.toBeInTheDocument();
	});

	it("hides the 'Modifier' button below 50", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: 42 }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.queryByRole("button", { name: "Modifier" }),
		).not.toBeInTheDocument();
	});

	it("hides the 'Modifier' button when the company is absent from the GIP file", () => {
		render(
			<CompanyInfoBanner
				company={{ ...baseCompany, gipWorkforce: null }}
				cseAnswer={null}
				cseLocked={false}
			/>,
		);
		expect(
			screen.queryByRole("button", { name: "Modifier" }),
		).not.toBeInTheDocument();
	});

	it("hides the 'Modifier' button once the year's démarche is completed", () => {
		render(
			<CompanyInfoBanner company={baseCompany} cseAnswer={null} cseLocked />,
		);
		expect(
			screen.queryByRole("button", { name: "Modifier" }),
		).not.toBeInTheDocument();
		// The answer itself stays readable: it is history, not a hidden field.
		expect(screen.getByText("Existence d'un CSE :")).toBeInTheDocument();
	});

	describe("info source tooltip", () => {
		it("shows an info button describing the INSEE + DSN source between 50 and 99 employees", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: 70 }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.getByRole("button", {
					description:
						"Source : INSEE et DSN (Déclarations Sociales Nominatives) pour l'effectif annuel moyen.",
					name: "Information sur la source des données",
				}),
			).toBeInTheDocument();
		});

		it("shows an info button describing the INSEE-only source below 50 employees", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: 37 }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.getByRole("button", {
					description: "Source : INSEE.",
					name: "Information sur la source des données",
				}),
			).toBeInTheDocument();
		});

		it("shows an info button describing the INSEE-only source when absent from the GIP file", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: null }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.getByRole("button", {
					description: "Source : INSEE.",
					name: "Information sur la source des données",
				}),
			).toBeInTheDocument();
		});

		it("describes the INSEE + DSN source just below the 100 threshold", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: 99.97 }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.getByRole("button", {
					description:
						"Source : INSEE et DSN (Déclarations Sociales Nominatives) pour l'effectif annuel moyen.",
					name: "Information sur la source des données",
				}),
			).toBeInTheDocument();
		});

		it("describes the INSEE-only source just below the 50 threshold", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: 49.99 }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.getByRole("button", {
					description: "Source : INSEE.",
					name: "Information sur la source des données",
				}),
			).toBeInTheDocument();
		});

		it("hides the info button at or above the 100 threshold, leaving 'Modifier' in place", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: 100 }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.queryByRole("button", {
					name: "Information sur la source des données",
				}),
			).not.toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Modifier" }),
			).toBeInTheDocument();
		});

		it("hides the info button well above the 100 threshold", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: 250 }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.queryByRole("button", {
					name: "Information sur la source des données",
				}),
			).not.toBeInTheDocument();
		});

		it("keeps the h1 accessible name as the exact company name when the info button is shown", () => {
			render(
				<CompanyInfoBanner
					company={{ ...baseCompany, gipWorkforce: 70 }}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(
				screen.getByRole("heading", { level: 1, name: "Alpha Solutions" }),
			).toBeInTheDocument();
		});
	});

	describe("country row (#4279)", () => {
		it("shows 'Pays : <libellé>' and no 'Adresse :' for a known foreign country, even with an address stored", () => {
			render(
				<CompanyInfoBanner
					company={{
						...baseCompany,
						countryCode: "99248",
						countryLabel: "QATAR",
						address: "58 AV SOME STREET",
					}}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.getByText("Pays :")).toBeInTheDocument();
			expect(screen.getByText("Qatar")).toBeInTheDocument();
			expect(screen.queryByText("Adresse :")).not.toBeInTheDocument();
		});

		it("shows 'Adresse :' and no 'Pays :' for a French company with an address", () => {
			render(
				<CompanyInfoBanner
					company={{
						...baseCompany,
						countryCode: null,
						countryLabel: "FRANCE",
						address: "12 RUE DE PARIS, 75001 PARIS",
					}}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.getByText("Adresse :")).toBeInTheDocument();
			expect(screen.queryByText("Pays :")).not.toBeInTheDocument();
		});

		it("shows 'Pays : inconnu' and no 'Adresse :' when the country is unknown, even with an address stored", () => {
			render(
				<CompanyInfoBanner
					company={{
						...baseCompany,
						countryCode: null,
						countryLabel: null,
						address: "58 AV SOME STREET",
					}}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.getByText("Pays :")).toBeInTheDocument();
			expect(screen.getByText("inconnu")).toBeInTheDocument();
			expect(screen.queryByText("Adresse :")).not.toBeInTheDocument();
			expect(screen.getByText("SIREN :")).toBeInTheDocument();
		});

		it("shows 'Pays : inconnu' when the country code is set but the label is missing (defensive)", () => {
			render(
				<CompanyInfoBanner
					company={{
						...baseCompany,
						countryCode: "99248",
						countryLabel: null,
					}}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.getByText("Pays :")).toBeInTheDocument();
			expect(screen.getByText("inconnu")).toBeInTheDocument();
		});

		it("shows 'Pays : Belgique' for a Belgian company whose address is reduced to the street", () => {
			render(
				<CompanyInfoBanner
					company={{
						...baseCompany,
						countryCode: "99131",
						countryLabel: "BELGIQUE",
						address: "12 RUE DE LA DEMO",
					}}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.getByText("Pays :")).toBeInTheDocument();
			expect(screen.getByText("Belgique")).toBeInTheDocument();
			expect(screen.queryByText("12 Rue de la Demo")).not.toBeInTheDocument();
		});

		it("shows 'Adresse :' and no 'Pays :' when the country is blank but the French département is known", () => {
			render(
				<CompanyInfoBanner
					company={{
						...baseCompany,
						countryCode: null,
						countryLabel: null,
						departmentLabel: "Nord",
						address: "1 RUE DU NORD, 59000 LILLE",
					}}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.getByText("Adresse :")).toBeInTheDocument();
			expect(
				screen.getByText("1 Rue du Nord, 59000 Lille"),
			).toBeInTheDocument();
			expect(screen.queryByText("Pays :")).not.toBeInTheDocument();
		});

		it("renders a composed country label in title case", () => {
			render(
				<CompanyInfoBanner
					company={{
						...baseCompany,
						countryCode: "99123",
						countryLabel: "AFRIQUE DU SUD",
					}}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.getByText("Afrique du Sud")).toBeInTheDocument();
		});

		it("does not render the country row for a French company without an address", () => {
			render(
				<CompanyInfoBanner
					company={baseCompany}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);
			expect(screen.queryByText("Pays :")).not.toBeInTheDocument();
			expect(screen.queryByText("Adresse :")).not.toBeInTheDocument();
		});
	});

	describe("unresolved identity", () => {
		const unresolvedCompany: CompanyDetail = {
			...baseCompany,
			name: "Entreprise 532847196",
			countryLabel: null,
			identityUnavailable: true,
		};

		it("explains why the identity is missing and keeps the dependable data", () => {
			render(
				<CompanyInfoBanner
					company={unresolvedCompany}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);

			expect(
				screen.getByText(
					/Les informations d'identification de l'entreprise sont temporairement indisponibles\./,
				),
			).toBeInTheDocument();
			expect(
				screen.getByRole("heading", {
					level: 1,
					name: "Entreprise 532 847 196",
				}),
			).toBeInTheDocument();
			expect(screen.getByText("532 847 196")).toBeInTheDocument();
			expect(screen.getByText("250")).toBeInTheDocument();
			expect(screen.getByText("Existence d'un CSE :")).toBeInTheDocument();
		});

		it("never prints the raw placeholder SIREN in the heading", () => {
			render(
				<CompanyInfoBanner
					company={unresolvedCompany}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);

			expect(
				screen.queryByRole("heading", {
					level: 1,
					name: "Entreprise 532847196",
				}),
			).not.toBeInTheDocument();
		});

		it("shows no location row rather than an unknown country", () => {
			render(
				<CompanyInfoBanner
					company={unresolvedCompany}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);

			expect(screen.queryByText("Pays :")).not.toBeInTheDocument();
			expect(screen.queryByText("Adresse :")).not.toBeInTheDocument();
			expect(screen.queryByText("inconnu")).not.toBeInTheDocument();
		});

		it("leaves a resolved identity without the notice", () => {
			render(
				<CompanyInfoBanner
					company={baseCompany}
					cseAnswer={null}
					cseLocked={false}
				/>,
			);

			expect(
				screen.queryByText(/informations d'identification de l'entreprise/i),
			).not.toBeInTheDocument();
		});
	});
});
