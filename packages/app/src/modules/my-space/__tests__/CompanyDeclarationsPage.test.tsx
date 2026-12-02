import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/trpc/react", () => ({
	api: {
		company: {
			updateHasCse: {
				useMutation: vi.fn().mockReturnValue({
					mutate: vi.fn(),
					mutateAsync: vi.fn(),
					isPending: false,
				}),
			},
		},
		profile: {
			updatePhone: {
				useMutation: vi.fn().mockReturnValue({
					mutate: vi.fn(),
					mutateAsync: vi.fn(),
					isPending: false,
				}),
			},
		},
	},
}));

import {
	getCurrentYear,
	getDefaultCampaignDeadlines,
	getDefaultRepresentationCampaign,
} from "~/modules/domain";
import { DECLARATION_REMUNERATION_RECAP } from "~/modules/routes";
import { CompanyDeclarationsPage } from "../CompanyDeclarationsPage";
import type { CompanyDetail, DeclarationItem } from "../types";

const company: CompanyDetail = {
	siren: "532847196",
	name: "Alpha Solutions",
	address: null,
	nafCode: null,
	nafLabel: null,
	countryCode: null,
	countryLabel: "FRANCE",
	departmentLabel: null,
	gipWorkforce: null,
	hasCse: null,
	identityUnavailable: false,
};

const currentYear = getCurrentYear();
const campaignDeadlines = getDefaultCampaignDeadlines(currentYear);

function makeDeclaration(
	type: DeclarationItem["type"],
	overrides: Partial<DeclarationItem> = {},
): DeclarationItem {
	return {
		type,
		siren: "532847196",
		year: currentYear,
		status: "to_complete",
		fsmStatus: null,
		currentStep: 0,
		updatedAt: null,
		firstDeclarationPathChoice: null,
		secondDeclarationPathChoice: null,
		hasSubmittedSecondDeclaration: false,
		secondDeclarationStep: null,
		lastTransmission: null,
		hasSubmittedJointEvaluation: false,
		hasSubmittedCseOpinion: false,
		hasCse: null,
		cseRequired: false,
		hasJointEvaluationFile: false,
		formalNoticeAvailable: false,
		hasSubmittedFormalNoticeJointEvaluation: false,
		hasPrefillData: false,
		deadline: null,
		notSubject: false,
		...overrides,
	};
}

const declarations: DeclarationItem[] = [
	makeDeclaration("remuneration"),
	makeDeclaration("representation"),
];

type LockHolder = {
	firstName: string | null;
	lastName: string | null;
	email: string | null;
	lockTimeoutMinutes: number;
};

const BASE_PROPS = {
	campaignDeadlines,
	company,
	declarations,
	isImpersonating: false,
	lockedByOther: false,
	lockHolder: null as LockHolder | null,
	representationCampaign: getDefaultRepresentationCampaign(currentYear),
	representationCampaignYear: currentYear,
	userPhone: "0122334455" as string | null,
};

function renderPage(overrides: Partial<typeof BASE_PROPS> = {}) {
	return render(<CompanyDeclarationsPage {...BASE_PROPS} {...overrides} />);
}

describe("CompanyDeclarationsPage", () => {
	it("renders the main landmark with id 'content'", () => {
		renderPage();
		const main = screen.getByRole("main");
		expect(main).toBeInTheDocument();
		expect(main).toHaveAttribute("id", "content");
	});

	it("renders the company name", () => {
		renderPage();
		expect(
			screen.getByRole("heading", { level: 1, name: "Alpha Solutions" }),
		).toBeInTheDocument();
	});

	it("shows no welcome notice above the company information", () => {
		renderPage();
		expect(
			screen.queryByText("Bienvenue sur votre espace Egapro"),
		).not.toBeInTheDocument();
	});

	it("hides the CSE edit entry point once the year's démarche is completed", () => {
		renderPage({
			company: { ...company, gipWorkforce: 250, hasCse: true },
			declarations: [
				makeDeclaration("remuneration", {
					status: "done",
					fsmStatus: "demarche_completed",
					hasCse: true,
				}),
				makeDeclaration("representation"),
			],
		});

		expect(
			screen.queryByRole("button", { name: "Modifier" }),
		).not.toBeInTheDocument();
	});

	it("keeps the CSE edit entry point while the year's démarche is open", () => {
		renderPage({
			company: { ...company, gipWorkforce: 250, hasCse: true },
			declarations: [
				makeDeclaration("remuneration", {
					fsmStatus: "awaiting_cse_opinion",
					hasCse: true,
				}),
				makeDeclaration("representation"),
			],
		});

		expect(
			screen.getByRole("button", { name: "Modifier" }),
		).toBeInTheDocument();
	});

	it("renders the 'Démarche en cours' heading", () => {
		renderPage();
		expect(
			screen.getByRole("heading", { level: 2, name: "Démarche en cours" }),
		).toBeInTheDocument();
	});

	it("shows manual indicators and hides compliance for a voluntary company", () => {
		renderPage();
		expect(
			screen.getByText("Indicateurs pour l'ensemble des salariés à remplir"),
		).toBeInTheDocument();
		expect(
			screen.queryByText(/Parcours de mise en conformité/),
		).not.toBeInTheDocument();
	});

	it("keeps the transmitted recap visible without compliance after voluntary completion", () => {
		renderPage({
			declarations: [
				makeDeclaration("remuneration", {
					status: "done",
					fsmStatus: "demarche_completed",
				}),
				makeDeclaration("representation"),
			],
		});

		expect(
			screen.getByText("Votre déclaration a été transmise"),
		).toBeInTheDocument();
		expect(
			screen.getByTitle("Voir le récapitulatif de la déclaration"),
		).toHaveAttribute("href", DECLARATION_REMUNERATION_RECAP);
		expect(
			screen.queryByText(/Parcours de mise en conformité/),
		).not.toBeInTheDocument();
	});

	describe("process panel CTA on corrective actions with saved corrected data", () => {
		const savedCorrectiveActions = [
			makeDeclaration("remuneration", {
				status: "in_progress",
				fsmStatus: "corrective_actions_chosen",
				secondDeclarationStep: 2,
			}),
			makeDeclaration("representation"),
		];

		function panelCtaHref() {
			return document
				.querySelector(
					'a.fr-btn[aria-describedby="declaration-process-panel-title"]',
				)
				?.getAttribute("href");
		}

		it("resumes on the corrective recap while impersonating", () => {
			renderPage({
				declarations: savedCorrectiveActions,
				isImpersonating: true,
			});
			expect(panelCtaHref()).toBe(
				"/declaration-remuneration/parcours-conformite/etape/3",
			);
		});

		it("keeps the first corrective step outside impersonation", () => {
			renderPage({ declarations: savedCorrectiveActions });
			expect(panelCtaHref()).toBe(
				"/declaration-remuneration/parcours-conformite/etape/1",
			);
		});
	});

	describe("CAS-01 (#4291) — compliance-path step keyed off the declared trajectory, not company size alone", () => {
		const cas01Company = { ...company, gipWorkforce: 250, hasCse: false };

		it("hides the compliance-path step once démarche_completed is reached with no path choice recorded", () => {
			renderPage({
				company: cas01Company,
				declarations: [
					makeDeclaration("remuneration", {
						status: "done",
						fsmStatus: "demarche_completed",
					}),
					makeDeclaration("representation"),
				],
			});

			expect(
				screen.queryAllByText(/Parcours de mise en conformité/),
			).toHaveLength(0);
			expect(
				screen.getByText("Votre déclaration a été transmise"),
			).toBeInTheDocument();
			expect(
				screen.getByTitle("Voir le récapitulatif de la déclaration"),
			).toBeInTheDocument();
		});

		it("keeps the compliance-path step visible on a draft, since whether a ≥5% gap applies is not known yet", () => {
			renderPage({
				company: cas01Company,
				declarations: [
					makeDeclaration("remuneration"),
					makeDeclaration("representation"),
				],
			});

			expect(
				screen.queryAllByText(/Parcours de mise en conformité/),
			).toHaveLength(1);
		});

		it("keeps the compliance-path step visible after completion when a compliance path was actually chosen", () => {
			renderPage({
				company: cas01Company,
				declarations: [
					makeDeclaration("remuneration", {
						status: "done",
						fsmStatus: "demarche_completed",
						firstDeclarationPathChoice: "justify",
					}),
					makeDeclaration("representation"),
				],
			});

			expect(
				screen.queryAllByText(/Parcours de mise en conformité/),
			).toHaveLength(1);
		});
	});

	describe("formal notice joint evaluation action in the démarche panel", () => {
		const FORMAL_NOTICE_LINK_TEXT =
			"Dépôt du rapport de l’évaluation conjointe";

		function closedDeclaration(formalNoticeAvailable: boolean) {
			return makeDeclaration("remuneration", {
				status: "done",
				fsmStatus: "demarche_completed",
				firstDeclarationPathChoice: "justify",
				formalNoticeAvailable,
			});
		}

		it("forwards the formal notice availability of the current declaration to the panel", () => {
			renderPage({ declarations: [closedDeclaration(true)] });

			expect(
				screen.getByText(FORMAL_NOTICE_LINK_TEXT).closest("a"),
			).toHaveAttribute("href", "/declaration-remuneration/mise-en-demeure");
		});

		it("hides the action when the current declaration is not exposed to a formal notice", () => {
			renderPage({ declarations: [closedDeclaration(false)] });

			expect(
				screen.queryByText(FORMAL_NOTICE_LINK_TEXT),
			).not.toBeInTheDocument();
		});

		it("hides the action when the company has no current declaration", () => {
			renderPage({ declarations: [] });

			expect(
				screen.queryByText(FORMAL_NOTICE_LINK_TEXT),
			).not.toBeInTheDocument();
		});
	});

	it("renders the 'Archives' section unconditionally", () => {
		renderPage();
		expect(
			screen.getByRole("heading", { level: 2, name: "Archives" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", {
				name: /Demander une déclaration archivée.*nouvelle fenêtre/,
			}),
		).toBeInTheDocument();
	});

	it("renders the last action date of the current year remuneration declaration", () => {
		renderPage({
			declarations: [
				makeDeclaration("remuneration", { updatedAt: new Date(2026, 2, 12) }),
				makeDeclaration("representation"),
			],
		});
		expect(
			screen.getByText("Dernière action le 12 mars 2026"),
		).toBeInTheDocument();
	});

	it("S3: writes the first of the month with its French ordinal, as the representation panel does", () => {
		renderPage({
			declarations: [
				makeDeclaration("remuneration", { updatedAt: new Date(2026, 5, 1) }),
			],
		});
		expect(
			screen.getByText("Dernière action le 1\u1d49\u02b3 juin 2026"),
		).toBeInTheDocument();
	});

	it("renders without a last action date when there is no declaration", () => {
		renderPage({ declarations: [] });
		expect(
			screen.getByRole("heading", { level: 1, name: "Alpha Solutions" }),
		).toBeInTheDocument();
		expect(screen.queryByText(/Dernière action le/)).not.toBeInTheDocument();
	});

	it("always renders MissingInfoModal so DSFR conceal/disclose chain works", () => {
		const { container } = renderPage({ company: { ...company, hasCse: true } });
		expect(container.querySelector("#missing-info-modal")).toBeInTheDocument();
	});

	it("renders MissingInfoModal when userPhone is null", () => {
		const { container } = renderPage({
			company: { ...company, hasCse: true },
			userPhone: null,
		});
		expect(container.querySelector("#missing-info-modal")).toBeInTheDocument();
	});

	it("renders MissingInfoModal when hasCse is null", () => {
		const { container } = renderPage({ company: { ...company, hasCse: null } });
		expect(container.querySelector("#missing-info-modal")).toBeInTheDocument();
	});

	it("routes a locked year with no CSE answer to the declaration panel, not the empty missing-info form", () => {
		// #4228: the question cannot be asked on a completed démarche, so the row
		// must not open a panel that has nothing to offer.
		renderPage({
			company: { ...company, gipWorkforce: 250, hasCse: null },
			declarations: [
				makeDeclaration("remuneration", { fsmStatus: "demarche_completed" }),
			],
		});
		expect(
			screen.getByRole("button", { name: "Rémunération" }),
		).toHaveAttribute("aria-controls", "declaration-process-panel");
	});

	it("shows the frozen year's answer instead of the live company one in the banner", () => {
		renderPage({
			company: { ...company, gipWorkforce: 250, hasCse: true },
			declarations: [
				makeDeclaration("remuneration", {
					fsmStatus: "demarche_completed",
					hasCse: false,
				}),
			],
		});
		const cseTerm = screen.getByText("Existence d'un CSE :");
		expect(cseTerm.nextElementSibling).toHaveTextContent("Non");
	});

	it("forwards the lock alert when the declaration is locked by another user", () => {
		const { container } = renderPage({
			lockedByOther: true,
			lockHolder: {
				firstName: "Alice",
				lastName: "Martin",
				email: "alice.martin@example.fr",
				lockTimeoutMinutes: 30,
			},
		});
		const alert = container.querySelector('[role="alert"]');
		expect(alert).toBeInTheDocument();
		expect(alert).toHaveTextContent("Déclaration en cours de modification");
		expect(alert).toHaveTextContent("Alice Martin");
	});
});
