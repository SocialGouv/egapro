import { z } from "zod";
import {
	CATEGORY_PAY_BASES,
	COMPLIANCE_PATHS,
	GAP_JUSTIFICATIONS,
	hasWorkforce,
	isCategoryPayBasisApplicable,
	isReferencePeriodOrdered,
	isSexRemunerationComplete,
} from "~/modules/domain";

export const CATEGORY_NAME_MAX_LENGTH = 250;
const CATEGORY_NAME_LEGACY_MAX_LENGTH = 255;
export const CATEGORY_NAME_MAX_LENGTH_MESSAGE = `${CATEGORY_NAME_MAX_LENGTH} caractères maximum`;

export const updateStep1Schema = z
	.object({
		totalWomen: z.number().int().min(0),
		totalMen: z.number().int().min(0),
		hourlyWomen: z.number().int().min(0),
		hourlyMen: z.number().int().min(0),
	})
	.refine((data) => hasWorkforce(data.totalWomen, data.totalMen), {
		path: ["totalWomen"],
		message:
			"Le total des effectifs pour la rémunération annuelle doit être supérieur à 0.",
	})
	.refine((data) => hasWorkforce(data.hourlyWomen, data.hourlyMen), {
		path: ["hourlyWomen"],
		message:
			"Le total des effectifs pour la rémunération horaire doit être supérieur à 0.",
	});

export const updateStep2Schema = z.object({
	indicatorAAnnualWomen: z.string().optional(),
	indicatorAAnnualMen: z.string().optional(),
	indicatorAHourlyWomen: z.string().optional(),
	indicatorAHourlyMen: z.string().optional(),
	indicatorCAnnualWomen: z.string().optional(),
	indicatorCAnnualMen: z.string().optional(),
	indicatorCHourlyWomen: z.string().optional(),
	indicatorCHourlyMen: z.string().optional(),
});

export const updateStep3Schema = z.object({
	indicatorBAnnualWomen: z.string().optional(),
	indicatorBAnnualMen: z.string().optional(),
	indicatorBHourlyWomen: z.string().optional(),
	indicatorBHourlyMen: z.string().optional(),
	indicatorDAnnualWomen: z.string().optional(),
	indicatorDAnnualMen: z.string().optional(),
	indicatorDHourlyWomen: z.string().optional(),
	indicatorDHourlyMen: z.string().optional(),
	indicatorEWomen: z.string().optional(),
	indicatorEMen: z.string().optional(),
});

const isValidNumericThreshold = (v: string | undefined): v is string =>
	v !== undefined && v !== "" && !Number.isNaN(Number(v));

const quartileWithThresholdSchema = z
	.object({
		threshold: z.string().optional(),
		women: z.number().int().min(0).optional(),
		men: z.number().int().min(0).optional(),
	})
	.refine((q) => isValidNumericThreshold(q.threshold), {
		message: "Le seuil est obligatoire",
	});

const quartileLastSchema = z
	.object({
		threshold: z.string().optional(),
		women: z.number().int().min(0).optional(),
		men: z.number().int().min(0).optional(),
	})
	.refine((q) => !q.threshold, {
		message: "Le 4ème quartile ne doit pas avoir de seuil",
	});

const tableSchema = z
	.tuple([
		quartileWithThresholdSchema,
		quartileWithThresholdSchema,
		quartileWithThresholdSchema,
		quartileLastSchema,
	])
	.refine(
		(q) => {
			const t1 = parseFloat(q[0].threshold as string);
			const t2 = parseFloat(q[1].threshold as string);
			const t3 = parseFloat(q[2].threshold as string);
			return t1 < t2 && t2 < t3;
		},
		{ message: "Les seuils doivent être strictement croissants" },
	);

export const updateStep4Schema = z.object({
	annual: tableSchema,
	hourly: tableSchema,
});

/**
 * Each pay basis carries its own headcount and its own pay fields (#4254).
 * Each basis is disabled when either sex has no employees in that row.
 */
const employeeCategoryDataSchema = z
	.object({
		womenCount: z.number().int().min(0).optional(),
		menCount: z.number().int().min(0).optional(),
		hourlyWomenCount: z.number().int().min(0).optional(),
		hourlyMenCount: z.number().int().min(0).optional(),
		annualBaseWomen: z.string().optional(),
		annualBaseMen: z.string().optional(),
		annualVariableWomen: z.string().optional(),
		annualVariableMen: z.string().optional(),
		hourlyBaseWomen: z.string().optional(),
		hourlyBaseMen: z.string().optional(),
		hourlyVariableWomen: z.string().optional(),
		hourlyVariableMen: z.string().optional(),
	})
	.refine(
		(data) =>
			CATEGORY_PAY_BASES.every((base) =>
				isCategoryPayBasisApplicable(data, base.basis)
					? true
					: [...base.womenPayFields, ...base.menPayFields].every(
							(field) => !data[field],
						),
			),
		{
			message:
				"Une base de rémunération sans femmes ou sans hommes ne peut pas être déclarée.",
		},
	)
	.refine(
		(data) =>
			CATEGORY_PAY_BASES.every(
				(base) =>
					!isCategoryPayBasisApplicable(data, base.basis) ||
					(isSexRemunerationComplete(
						data[base.womenCountField],
						base.womenPayFields.map((field) => data[field]),
					) &&
						isSexRemunerationComplete(
							data[base.menCountField],
							base.menPayFields.map((field) => data[field]),
						)),
			),
		{
			message:
				"Veuillez renseigner toutes les données de rémunération avant de passer à l'étape suivante.",
		},
	);

export const employeeCategoryInputSchema = z.object({
	name: z.string().min(1).max(CATEGORY_NAME_LEGACY_MAX_LENGTH),
	data: employeeCategoryDataSchema,
});

export const REFERENCE_PERIOD_ORDER_MESSAGE =
	"La date de fin ne peut pas être antérieure à la date de début.";

export const updateEmployeeCategoriesSchema = z
	.object({
		declarationType: z.enum(["initial", "correction"]),
		source: z.string().min(1),
		categories: z.array(employeeCategoryInputSchema).max(50),
		referencePeriodStart: z.string().optional(),
		referencePeriodEnd: z.string().optional(),
	})
	.superRefine((value, context) => {
		if (
			value.referencePeriodStart !== undefined &&
			value.referencePeriodEnd !== undefined &&
			!isReferencePeriodOrdered(
				value.referencePeriodStart,
				value.referencePeriodEnd,
			)
		) {
			context.addIssue({
				code: "custom",
				message: REFERENCE_PERIOD_ORDER_MESSAGE,
				path: ["referencePeriodEnd"],
			});
		}
		if (value.declarationType !== "initial") return;
		value.categories.forEach((category, index) => {
			if (category.name.length > CATEGORY_NAME_MAX_LENGTH) {
				context.addIssue({
					code: "custom",
					message: CATEGORY_NAME_MAX_LENGTH_MESSAGE,
					path: ["categories", index, "name"],
				});
			}
		});
	});

export const categoryFormEntrySchema = z.object({
	name: z
		.string()
		.max(CATEGORY_NAME_MAX_LENGTH, CATEGORY_NAME_MAX_LENGTH_MESSAGE),
	womenCount: z.string(),
	menCount: z.string(),
	hourlyWomenCount: z.string(),
	hourlyMenCount: z.string(),
	annualBaseWomen: z.string(),
	annualBaseMen: z.string(),
	annualVariableWomen: z.string(),
	annualVariableMen: z.string(),
	hourlyBaseWomen: z.string(),
	hourlyBaseMen: z.string(),
	hourlyVariableWomen: z.string(),
	hourlyVariableMen: z.string(),
});

export const categoryFormSchema = z.object({
	source: z
		.string()
		.min(
			1,
			"Veuillez sélectionner la source utilisée pour déterminer les catégories d'emplois.",
		),
	categories: z.array(categoryFormEntrySchema),
});

export const categoryCorrectionFormSchema = categoryFormSchema.extend({
	categories: z.array(
		categoryFormEntrySchema.extend({
			name: z.string().max(CATEGORY_NAME_LEGACY_MAX_LENGTH),
		}),
	),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

export const compliancePathFormSchema = z.object({
	gapJustification: z.enum(GAP_JUSTIFICATIONS),
	path: z.enum(COMPLIANCE_PATHS).optional(),
});
