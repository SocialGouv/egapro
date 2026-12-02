/**
 * Generate a realistic mock GIP MDS CSV file from real company data.
 *
 * Prerequisites:
 *   npx tsx scripts/fetch-companies.ts   # generates data/companies.json
 *
 * Usage:
 *   npx tsx scripts/generate-mock-gip-data.ts
 *
 * Reads real SIRENs from data/companies.json (fetched from API Recherche
 * d'Entreprises) and data/dedicated-test-sirens.json, then generates mock
 * GIP-MDS indicator data for companies with at least 50 employees.
 * Profile selection is deterministic based on bucket, not random.
 *
 * The generated CSV follows the exact GIP MDS format:
 * - Line 1: metadata headers
 * - Line 2: metadata values
 * - Line 3: column headers (82 columns)
 * - Lines 4+: data rows (one per SIREN)
 */

import {
	distributeByLargestRemainder,
	fmt2,
	fmt4,
	gapFromRounded,
	proportionMen,
	proportionWomen,
} from "./gipMockShared";

// ── Types ──────────────────────────────────────────────────────────

type CompanyProfile =
	| "balanced"
	| "women_disfavored_low"
	| "women_disfavored_high"
	| "men_disfavored"
	| "tech_high_pay"
	| "industry_moderate"
	| "services_low_pay"
	| "finance_high_gap";

type Bucket =
	| "medium-50"
	| "medium-100"
	| "medium-150"
	| "large-250"
	| "large-1000"
	| "large-5000";

type CompanyData = {
	siren: string;
	workforce: number;
	profile: CompanyProfile;
	bucket: Bucket;
	sameWorkforceByPayBasis: boolean;
};

const BUCKET_PROFILES: Record<Bucket, [CompanyProfile, CompanyProfile]> = {
	"medium-50": ["balanced", "industry_moderate"],
	"medium-100": ["balanced", "services_low_pay"],
	"medium-150": ["men_disfavored", "industry_moderate"],
	"large-250": ["women_disfavored_low", "balanced"],
	"large-1000": ["women_disfavored_high", "tech_high_pay"],
	"large-5000": ["finance_high_gap", "women_disfavored_low"],
};

// ── Deterministic PRNG (Mulberry32) ────────────────────────────────

function mulberry32(seed: number) {
	let s = seed;
	return () => {
		s |= 0;
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const rand = mulberry32(42);

function randBetween(min: number, max: number): number {
	return min + rand() * (max - min);
}

function randInt(min: number, max: number): number {
	return Math.round(randBetween(min, max));
}

// The GIP headcount is an annual average (EMA), hence fractional: 120 employees
// read e.g. 120,37. The fraction is drawn from a PRNG seeded by the SIREN, not
// from the shared one, so every other generated value stays byte-identical. It
// stays below 1 so the EMA floors back to the bucketed workforce, and no
// company changes size tier.
function annualAverageWorkforce(siren: string, workforce: number): number {
	const fraction = Math.floor(mulberry32(Number(siren))() * 100) / 100;
	return workforce + fraction;
}

// ── Company loading ────────────────────────────────────────────────

type InputCompany = {
	siren: string;
	name: string;
	workforce: number | null;
	bucket?: Bucket;
	/** Declare the same physical workforce on both pay bases (annual and hourly). */
	sameWorkforceByPayBasis?: boolean;
};

type DedicatedCompany = InputCompany & {
	purpose: "rgaa" | "ui";
	sizeRange: "<50" | "50-99" | "100-149" | "150-249" | "250-999" | "1000+";
};

const BUCKET_WORKFORCE_RANGES: Record<Bucket, [number, number]> = {
	"medium-50": [50, 99],
	"medium-100": [100, 149],
	"medium-150": [150, 249],
	"large-250": [250, 999],
	"large-1000": [1000, 4999],
	"large-5000": [5000, 20000],
};

async function loadCompanies(): Promise<InputCompany[]> {
	const fs = await import("node:fs");
	const path = await import("node:path");
	const filePath = path.join(
		import.meta.dirname,
		"..",
		"data",
		"companies.json",
	);

	if (!fs.existsSync(filePath)) {
		console.error("Error: data/companies.json not found.");
		console.error("Run first: npx tsx scripts/fetch-companies.ts");
		process.exit(1);
	}

	return JSON.parse(fs.readFileSync(filePath, "utf-8")) as InputCompany[];
}

async function loadDedicatedCompanies(): Promise<DedicatedCompany[]> {
	const fs = await import("node:fs");
	const path = await import("node:path");
	const filePath = path.join(
		import.meta.dirname,
		"..",
		"data",
		"dedicated-test-sirens.json",
	);
	return JSON.parse(fs.readFileSync(filePath, "utf-8")) as DedicatedCompany[];
}

function toCompanyData(input: InputCompany, bucketIndex: number): CompanyData {
	const bucket: Bucket = input.bucket ?? "large-250";
	const profiles = BUCKET_PROFILES[bucket];
	const profile = profiles[bucketIndex % 2] as CompanyProfile;

	let workforce = input.workforce;
	if (workforce === null || workforce === undefined) {
		const range = BUCKET_WORKFORCE_RANGES[bucket];
		workforce = randInt(range[0], range[1]);
	}

	return {
		siren: input.siren,
		workforce,
		profile,
		bucket,
		sameWorkforceByPayBasis: input.sameWorkforceByPayBasis === true,
	};
}

// ── Data generation per profile ────────────────────────────────────

function generateRow(company: CompanyData): string[] {
	const { siren, workforce, profile } = company;

	// Gender split ratio (proportion of women in workforce)
	let womenRatio: number;
	let baseSalaryWomen: number;
	let baseSalaryMen: number;
	let variablePayRatio: number; // % of workforce with variable pay
	let variableAmountWomen: number;
	let variableAmountMen: number;

	switch (profile) {
		case "balanced":
			womenRatio = randBetween(0.45, 0.55);
			baseSalaryMen = randBetween(32000, 48000);
			baseSalaryWomen = baseSalaryMen * randBetween(0.97, 1.03);
			variablePayRatio = randBetween(0.3, 0.7);
			variableAmountMen = randBetween(300, 800);
			variableAmountWomen = variableAmountMen * randBetween(0.95, 1.05);
			break;

		case "women_disfavored_low":
			womenRatio = randBetween(0.35, 0.5);
			baseSalaryMen = randBetween(30000, 42000);
			baseSalaryWomen = baseSalaryMen * randBetween(0.88, 0.95);
			variablePayRatio = randBetween(0.2, 0.5);
			variableAmountMen = randBetween(400, 1200);
			variableAmountWomen = variableAmountMen * randBetween(0.7, 0.9);
			break;

		case "women_disfavored_high":
			womenRatio = randBetween(0.25, 0.45);
			baseSalaryMen = randBetween(45000, 80000);
			baseSalaryWomen = baseSalaryMen * randBetween(0.8, 0.92);
			variablePayRatio = randBetween(0.5, 0.9);
			variableAmountMen = randBetween(2000, 8000);
			variableAmountWomen = variableAmountMen * randBetween(0.6, 0.85);
			break;

		case "men_disfavored":
			womenRatio = randBetween(0.5, 0.7);
			baseSalaryWomen = randBetween(35000, 50000);
			baseSalaryMen = baseSalaryWomen * randBetween(0.88, 0.96);
			variablePayRatio = randBetween(0.3, 0.6);
			variableAmountWomen = randBetween(500, 1500);
			variableAmountMen = variableAmountWomen * randBetween(0.75, 0.92);
			break;

		case "tech_high_pay":
			womenRatio = randBetween(0.2, 0.35);
			baseSalaryMen = randBetween(55000, 95000);
			baseSalaryWomen = baseSalaryMen * randBetween(0.85, 0.97);
			variablePayRatio = randBetween(0.6, 0.95);
			variableAmountMen = randBetween(3000, 15000);
			variableAmountWomen = variableAmountMen * randBetween(0.7, 0.95);
			break;

		case "industry_moderate":
			womenRatio = randBetween(0.15, 0.35);
			baseSalaryMen = randBetween(28000, 40000);
			baseSalaryWomen = baseSalaryMen * randBetween(0.9, 1.0);
			variablePayRatio = randBetween(0.1, 0.4);
			variableAmountMen = randBetween(200, 600);
			variableAmountWomen = variableAmountMen * randBetween(0.85, 1.0);
			break;

		case "services_low_pay":
			womenRatio = randBetween(0.55, 0.75);
			baseSalaryMen = randBetween(22000, 32000);
			baseSalaryWomen = baseSalaryMen * randBetween(0.92, 1.02);
			variablePayRatio = randBetween(0.05, 0.25);
			variableAmountMen = randBetween(100, 400);
			variableAmountWomen = variableAmountMen * randBetween(0.8, 1.0);
			break;

		case "finance_high_gap":
			womenRatio = randBetween(0.35, 0.5);
			baseSalaryMen = randBetween(60000, 120000);
			baseSalaryWomen = baseSalaryMen * randBetween(0.72, 0.88);
			variablePayRatio = randBetween(0.7, 0.95);
			variableAmountMen = randBetween(5000, 30000);
			variableAmountWomen = variableAmountMen * randBetween(0.5, 0.8);
			break;
	}

	// Workforce breakdown
	const totalWomen = Math.round(workforce * womenRatio);
	const totalMen = workforce - totalWomen;
	const hourlyWomen = Math.round(totalWomen * randBetween(0.85, 1.0));
	const hourlyMen = Math.round(totalMen * randBetween(0.85, 1.0));
	const hourlyBasisWomen = company.sameWorkforceByPayBasis
		? totalWomen
		: hourlyWomen;
	const hourlyBasisMen = company.sameWorkforceByPayBasis ? totalMen : hourlyMen;
	const variableWomen = Math.round(
		totalWomen * variablePayRatio * randBetween(0.8, 1.0),
	);
	const variableMen = Math.min(
		totalMen,
		Math.round(totalMen * variablePayRatio * randBetween(0.9, 1.1)),
	);

	// Hours model — women work 93-100% of men's hours (part-time more frequent)
	const hoursH = randBetween(1800, 1850);
	const hoursW = hoursH * randBetween(0.93, 1.0);

	const annualWomenFmt = fmt2(baseSalaryWomen);
	const annualMenFmt = fmt2(baseSalaryMen);
	const annualMeanGap = gapFromRounded(annualWomenFmt, annualMenFmt) ?? 0;

	// Global mean — hourly (sex-specific hours give a distinct ratio from annual)
	const hourlyWomenFmt = fmt2(baseSalaryWomen / hoursW);
	const hourlyMenFmt = fmt2(baseSalaryMen / hoursH);
	const hourlyMeanGap = gapFromRounded(hourlyWomenFmt, hourlyMenFmt) ?? 0;

	// Median: slight deviation from mean
	const medianFactor = randBetween(0.92, 1.08);
	const annualMedianWomen = baseSalaryWomen * medianFactor;
	const annualMedianMen =
		baseSalaryMen * medianFactor * randBetween(0.98, 1.02);
	const annualMedianWomenFmt = fmt2(annualMedianWomen);
	const annualMedianMenFmt = fmt2(annualMedianMen);
	const annualMedianGap =
		gapFromRounded(annualMedianWomenFmt, annualMedianMenFmt) ?? 0;

	const hourlyMedianWomenFmt = fmt2(annualMedianWomen / hoursW);
	const hourlyMedianMenFmt = fmt2(annualMedianMen / hoursH);
	const hourlyMedianGap =
		gapFromRounded(hourlyMedianWomenFmt, hourlyMedianMenFmt) ?? 0;

	const variableAnnualWomenFmt = fmt2(variableAmountWomen);
	const variableAnnualMenFmt = fmt2(variableAmountMen);
	const variableAnnualMeanGap =
		gapFromRounded(variableAnnualWomenFmt, variableAnnualMenFmt) ?? 0;

	const variableHourlyWomenFmt = fmt2(variableAmountWomen / hoursW);
	const variableHourlyMenFmt = fmt2(variableAmountMen / hoursH);
	const variableHourlyMeanGap =
		gapFromRounded(variableHourlyWomenFmt, variableHourlyMenFmt) ?? 0;

	const variableMedianWomen = variableAmountWomen * randBetween(0.85, 1.15);
	const variableMedianMen = variableAmountMen * randBetween(0.85, 1.15);
	const variableAnnualMedianWomenFmt = fmt2(variableMedianWomen);
	const variableAnnualMedianMenFmt = fmt2(variableMedianMen);
	const variableAnnualMedianGap =
		gapFromRounded(variableAnnualMedianWomenFmt, variableAnnualMedianMenFmt) ??
		0;

	const variableHourlyMedianWomenFmt = fmt2(variableMedianWomen / hoursW);
	const variableHourlyMedianMenFmt = fmt2(variableMedianMen / hoursH);
	const variableHourlyMedianGap =
		gapFromRounded(variableHourlyMedianWomenFmt, variableHourlyMedianMenFmt) ??
		0;

	// Variable pay proportions
	const proportionVariableWomen =
		totalWomen > 0 ? variableWomen / totalWomen : 0;
	const proportionVariableMen = totalMen > 0 ? variableMen / totalMen : 0;

	// Quartile distribution (annual) — Q1-Q3 thresholds only; Q4 has none in GIP model
	const q1Threshold = baseSalaryMen * randBetween(0.5, 0.7);
	const q2Threshold = baseSalaryMen * randBetween(0.7, 0.9);
	const q3Threshold = baseSalaryMen * randBetween(0.9, 1.1);

	// Women proportion tends to decrease in higher quartiles for disfavored profiles
	const q1WomenProp = Math.min(
		1,
		Math.max(0, womenRatio + randBetween(-0.05, 0.15)),
	);
	const q2WomenProp = Math.min(
		1,
		Math.max(0, womenRatio + randBetween(-0.08, 0.08)),
	);
	const q3WomenProp = Math.min(
		1,
		Math.max(0, womenRatio + randBetween(-0.12, 0.05)),
	);
	const q4WomenProp = Math.min(
		1,
		Math.max(
			0,
			profile.includes("women_disfavored")
				? womenRatio * randBetween(0.4, 0.7)
				: profile === "men_disfavored"
					? womenRatio + randBetween(0.05, 0.2)
					: womenRatio + randBetween(-0.1, 0.05),
		),
	);

	// Hourly quartile thresholds — population-weighted average hours (unbiased)
	const totalHourly = hourlyBasisMen + hourlyBasisWomen;
	const avgHours =
		totalHourly > 0
			? (hoursH * hourlyBasisMen + hoursW * hourlyBasisWomen) / totalHourly
			: (hoursH + hoursW) / 2;
	const hq1 = q1Threshold / avgHours;
	const hq2 = q2Threshold / avgHours;
	const hq3 = q3Threshold / avgHours;

	// Hourly quartile proportions (slight variation from annual)
	const hq1WomenProp = Math.min(
		1,
		Math.max(0, q1WomenProp + randBetween(-0.03, 0.03)),
	);
	const hq2WomenProp = Math.min(
		1,
		Math.max(0, q2WomenProp + randBetween(-0.03, 0.03)),
	);
	const hq3WomenProp = Math.min(
		1,
		Math.max(0, q3WomenProp + randBetween(-0.03, 0.03)),
	);
	const hq4WomenProp = Math.min(
		1,
		Math.max(0, q4WomenProp + randBetween(-0.03, 0.03)),
	);

	// Counts first, proportions derived from them — the reverse cannot guarantee
	// that the quartile cells sum back to the block's reference headcount.
	const annualWomenCounts = distributeByLargestRemainder(totalWomen, [
		q1WomenProp,
		q2WomenProp,
		q3WomenProp,
		q4WomenProp,
	]);
	const annualMenCounts = distributeByLargestRemainder(totalMen, [
		1 - q1WomenProp,
		1 - q2WomenProp,
		1 - q3WomenProp,
		1 - q4WomenProp,
	]);
	const hourlyWomenCounts = distributeByLargestRemainder(hourlyBasisWomen, [
		hq1WomenProp,
		hq2WomenProp,
		hq3WomenProp,
		hq4WomenProp,
	]);
	const hourlyMenCounts = distributeByLargestRemainder(hourlyBasisMen, [
		1 - hq1WomenProp,
		1 - hq2WomenProp,
		1 - hq3WomenProp,
		1 - hq4WomenProp,
	]);
	const nb = (counts: number[], i: number): string => String(counts[i] ?? 0);
	const propF = (w: number[], m: number[], i: number): string =>
		fmt4(proportionWomen(w[i] ?? 0, m[i] ?? 0));
	const propH = (w: number[], m: number[], i: number): string =>
		fmt4(proportionMen(w[i] ?? 0, m[i] ?? 0));

	// Confidence index
	const confidenceIndex = randBetween(0.5, 0.99);
	const confExo = randBetween(0, 0.5);
	const confUnit = randBetween(0, 0.3);
	const confSuspRatio = randBetween(0, 0.3);
	const confSickRatio = randBetween(0, 0.2);
	const confNoSick = randBetween(0, 0.05);
	const confQuota250 = randBetween(0, 0.3);
	const confQuota0 = randBetween(0, 0.2);
	const confExtRem = randBetween(0, 0.95);
	const confExtRate = randBetween(0, 0.05);

	return [
		siren,
		fmt2(annualAverageWorkforce(siren, workforce)),
		String(totalMen),
		String(totalWomen),
		String(hourlyBasisMen),
		String(hourlyBasisWomen),
		String(variableMen),
		String(variableWomen),
		// Indicator A — Global mean
		fmt4(annualMeanGap),
		annualWomenFmt,
		annualMenFmt,
		fmt4(hourlyMeanGap),
		hourlyWomenFmt,
		hourlyMenFmt,
		// Indicator B — Variable mean
		fmt4(variableAnnualMeanGap),
		variableAnnualWomenFmt,
		variableAnnualMenFmt,
		fmt4(variableHourlyMeanGap),
		variableHourlyWomenFmt,
		variableHourlyMenFmt,
		// Indicator C — Global median
		fmt4(annualMedianGap),
		annualMedianWomenFmt,
		annualMedianMenFmt,
		fmt4(hourlyMedianGap),
		hourlyMedianWomenFmt,
		hourlyMedianMenFmt,
		// Indicator D — Variable median
		fmt4(variableAnnualMedianGap),
		variableAnnualMedianWomenFmt,
		variableAnnualMedianMenFmt,
		fmt4(variableHourlyMedianGap),
		variableHourlyMedianWomenFmt,
		variableHourlyMedianMenFmt,
		// Indicator E — Variable pay proportions
		fmt4(proportionVariableWomen),
		fmt4(proportionVariableMen),
		// Indicator F — Annual quartiles: thresholds, nb_F, nb_H, then proportions
		fmt2(q1Threshold),
		fmt2(q2Threshold),
		fmt2(q3Threshold),
		nb(annualWomenCounts, 0),
		nb(annualWomenCounts, 1),
		nb(annualWomenCounts, 2),
		nb(annualWomenCounts, 3),
		nb(annualMenCounts, 0),
		nb(annualMenCounts, 1),
		nb(annualMenCounts, 2),
		nb(annualMenCounts, 3),
		propF(annualWomenCounts, annualMenCounts, 0),
		propF(annualWomenCounts, annualMenCounts, 1),
		propF(annualWomenCounts, annualMenCounts, 2),
		propF(annualWomenCounts, annualMenCounts, 3),
		propH(annualWomenCounts, annualMenCounts, 0),
		propH(annualWomenCounts, annualMenCounts, 1),
		propH(annualWomenCounts, annualMenCounts, 2),
		propH(annualWomenCounts, annualMenCounts, 3),
		// Indicator F — Hourly quartiles: thresholds, nb_F, nb_H, then proportions
		fmt2(hq1),
		fmt2(hq2),
		fmt2(hq3),
		nb(hourlyWomenCounts, 0),
		nb(hourlyWomenCounts, 1),
		nb(hourlyWomenCounts, 2),
		nb(hourlyWomenCounts, 3),
		nb(hourlyMenCounts, 0),
		nb(hourlyMenCounts, 1),
		nb(hourlyMenCounts, 2),
		nb(hourlyMenCounts, 3),
		propF(hourlyWomenCounts, hourlyMenCounts, 0),
		propF(hourlyWomenCounts, hourlyMenCounts, 1),
		propF(hourlyWomenCounts, hourlyMenCounts, 2),
		propF(hourlyWomenCounts, hourlyMenCounts, 3),
		propH(hourlyWomenCounts, hourlyMenCounts, 0),
		propH(hourlyWomenCounts, hourlyMenCounts, 1),
		propH(hourlyWomenCounts, hourlyMenCounts, 2),
		propH(hourlyWomenCounts, hourlyMenCounts, 3),
		// Confidence indices
		fmt4(confidenceIndex),
		fmt4(confExo),
		fmt4(confUnit),
		fmt4(confSuspRatio),
		fmt4(confSickRatio),
		fmt4(confNoSick),
		fmt4(confQuota250),
		fmt4(confQuota0),
		fmt4(confExtRem),
		fmt4(confExtRate),
	];
}

// ── CSV generation ─────────────────────────────────────────────────

const HEADERS = [
	"SIREN",
	"Effectif_RCD",
	"Effectif_H_rem_annuelle_globale",
	"Effectif_F_rem_annuelle_globale",
	"Effectif_H_taux_horaire_global",
	"Effectif_F_taux_horaire_global",
	"Effectif_H_rem_annuelle_variable",
	"Effectif_F_rem_annuelle_variable",
	"Rem_globale_annuelle_moyenne_ecart",
	"Rem_globale_annuelle_moyenne_F",
	"Rem_globale_annuelle_moyenne_H",
	"Taux_horaire_global_moyen_ecart",
	"Taux_horaire_global_moyen_F",
	"Taux_horaire_global_moyen_H",
	"Rem_variable_annuelle_moyenne_ecart",
	"Rem_variable_annuelle_moyenne_F",
	"Rem_variable_annuelle_moyenne_H",
	"Taux_horaire_variable_moyen_ecart",
	"Taux_horaire_variable_moyen_F",
	"Taux_horaire_variable_moyen_H",
	"Rem_globale_annuelle_mediane_ecart",
	"Rem_globale_annuelle_mediane_F",
	"Rem_globale_annuelle_mediane_H",
	"Taux_horaire_global_median_ecart",
	"Taux_globale_annuelle_mediane_F",
	"Taux_globale_annuelle_mediane_H",
	"Rem_variable_annuelle_mediane_ecart",
	"Rem_variable_annuelle_mediane_F",
	"Rem_variable_annuelle_mediane_H",
	"Taux_horaire_variable_median_ecart",
	"Taux_horaire_variable_median_F ",
	"Taux_horaire_variable_median_H",
	"Proportion_variable_F",
	"Proportion_variable_H",
	"Seuil_Q1_Rem_globale",
	"Seuil_Q2_Rem_globale",
	"Seuil_Q3_Rem_globale",
	"Quartile1_Rem_globale_annuelle_nb_F",
	"Quartile2_Rem_globale_annuelle_nb_F",
	"Quartile3_Rem_globale_annuelle_nb_F",
	"Quartile4_Rem_globale_annuelle_nb_F",
	"Quartile1_Rem_globale_annuelle_nb_H",
	"Quartile2_Rem_globale_annuelle_nb_H",
	"Quartile3_Rem_globale_annuelle_nb_H",
	"Quartile4_Rem_globale_annuelle_nb_H",
	"Quartile1_Rem_globale_annuelle_proportion_F",
	"Quartile2_Rem_globale_annuelle_proportion_F",
	"Quartile3_Rem_globale_annuelle_proportion_F",
	"Quartile4_Rem_globale_annuelle_proportion_F",
	"Quartile1_Rem_globale_annuelle_proportion_H",
	"Quartile2_Rem_globale_annuelle_proportion_H",
	"Quartile3_Rem_globale_annuelle_proportion_H",
	"Quartile4_Rem_globale_annuelle_proportion_H",
	"Seuil_Q1_Taux_horaire_global",
	"Seuil_Q2_Taux_horaire_global",
	"Seuil_Q3_Taux_horaire_global",
	"Quartile1_Taux_horaire_global_nb_F",
	"Quartile2_Taux_horaire_global_nb_F",
	"Quartile3_Taux_horaire_global_nb_F",
	"Quartile4_Taux_horaire_global_nb_F",
	"Quartile1_Taux_horaire_global_nb_H",
	"Quartile2_Taux_horaire_global_nb_H",
	"Quartile3_Taux_horaire_global_nb_H",
	"Quartile4_Taux_horaire_global_nb_H",
	"Quartile1_Taux_horaire_global_proportion_F",
	"Quartile2_Taux_horaire_global_proportion_F",
	"Quartile3_Taux_horaire_global_proportion_F",
	"Quartile4_Taux_horaire_global_proportion_F",
	"Quartile1_Taux_horaire_global_proportion_H",
	"Quartile2_Taux_horaire_global_proportion_H",
	"Quartile3_Taux_horaire_global_proportion_H",
	"Quartile4_Taux_horaire_global_proportion_H",
	"indice",
	"indice_nature_exo",
	"indice_unite",
	"indice_ratio_suspensions",
	"indice_ratio_arrets",
	"indice_arrets_0",
	"indice_quotite250",
	"indice_quotite0",
	"indice_rem_extremes",
	"indice_taux_extremes",
];

function generateCsv(companies: CompanyData[]): string {
	const now = new Date().toISOString().slice(0, 19);
	const lines: string[] = [
		"destinataire;projet;horodatage;date_debut;date_fin;nb_lignes",
		`DGT;DTS;${now};2026-01-01;2026-12-31;${companies.length}`,
		HEADERS.join(";"),
	];

	for (const company of companies) {
		const row = generateRow(company);
		lines.push(row.join(";"));
	}

	return lines.join("\n");
}

// ── Main ───────────────────────────────────────────────────────────

const dedicatedCompanies = await loadDedicatedCompanies();
const dedicatedSirens = new Set(dedicatedCompanies.map(({ siren }) => siren));
const inputCompanies = [
	...(await loadCompanies()).filter(({ siren }) => !dedicatedSirens.has(siren)),
	...dedicatedCompanies.filter(({ sizeRange }) => sizeRange !== "<50"),
];
const bucketIndexes = new Map<Bucket, number>();
const companies = inputCompanies.map((input) => {
	const bucket: Bucket = input.bucket ?? "large-250";
	const idx = bucketIndexes.get(bucket) ?? 0;
	bucketIndexes.set(bucket, idx + 1);
	return toCompanyData(input, idx);
});

const csv = generateCsv(companies);

// Write to data/ directory
const fs = await import("node:fs");
const path = await import("node:path");

const dataDir = path.join(import.meta.dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

const outputPath = path.join(dataDir, "mock-gip-mds.csv");
fs.writeFileSync(outputPath, csv, "utf-8");

console.error(
	`Generated ${companies.length} mock companies → ${outputPath} (${(csv.length / 1024).toFixed(1)} KB)`,
);

console.error("\nBucket distribution:");
const buckets: Bucket[] = [
	"medium-50",
	"medium-100",
	"medium-150",
	"large-250",
	"large-1000",
	"large-5000",
];
for (const b of buckets) {
	const n = companies.filter((c) => c.bucket === b).length;
	console.error(`  ${b}: ${n} (${((n / companies.length) * 100).toFixed(0)}%)`);
}

console.error("\nProfile distribution:");
const profileCounts: Record<string, number> = {};
for (const c of companies) {
	profileCounts[c.profile] = (profileCounts[c.profile] ?? 0) + 1;
}
for (const [p, n] of Object.entries(profileCounts).sort(
	(a, b) => b[1] - a[1],
)) {
	console.error(`  ${p}: ${n} (${((n / companies.length) * 100).toFixed(0)}%)`);
}
