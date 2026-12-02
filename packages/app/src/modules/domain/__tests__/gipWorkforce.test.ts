import { describe, expect, it } from "vitest";

import { COMPANY_SIZE_VOLUNTARY_MAX } from "../shared/constants";
import { MISSING_VALUE } from "../shared/format";
import {
	floorWorkforce,
	formatWorkforceEma,
	formatWorkforceForUser,
	GIP_WORKFORCE_VOLUNTARY_DISPLAY,
	getCompanySizeRangeForGip,
	getObligationWorkforce,
	parseGipWorkforce,
} from "../shared/gipWorkforce";

describe("parseGipWorkforce", () => {
	it("parses the numeric(9,2) string returned by the postgres driver", () => {
		expect(parseGipWorkforce("70.00")).toBe(70);
		expect(parseGipWorkforce("99.97")).toBe(99.97);
		expect(parseGipWorkforce("0.00")).toBe(0);
	});

	it("passes a number through unchanged", () => {
		expect(parseGipWorkforce(250)).toBe(250);
		expect(parseGipWorkforce(99.97)).toBe(99.97);
		expect(parseGipWorkforce(0)).toBe(0);
	});

	it("returns null when the company is absent from the GIP file", () => {
		expect(parseGipWorkforce(null)).toBeNull();
		expect(parseGipWorkforce(undefined)).toBeNull();
	});

	it("returns null for a non-numeric value", () => {
		expect(parseGipWorkforce("")).toBeNull();
		expect(parseGipWorkforce("n/a")).toBeNull();
		expect(parseGipWorkforce(Number.NaN)).toBeNull();
		expect(parseGipWorkforce(Number.POSITIVE_INFINITY)).toBeNull();
	});

	it("rejects a partially numeric string instead of reading its numeric prefix", () => {
		expect(parseGipWorkforce("120abc")).toBeNull();
		expect(parseGipWorkforce("99,97")).toBeNull();
		expect(parseGipWorkforce("Infinity")).toBeNull();
	});

	it("keeps a negative value rather than silently coercing it", () => {
		expect(parseGipWorkforce("-1.00")).toBe(-1);
	});
});

describe("getObligationWorkforce", () => {
	it("returns the exact GIP value when the company is known", () => {
		expect(getObligationWorkforce(70)).toBe(70);
		expect(getObligationWorkforce(99.97)).toBe(99.97);
		expect(getObligationWorkforce(0)).toBe(0);
	});

	it("treats a company absent from the GIP file as a sub-50 headcount", () => {
		expect(getObligationWorkforce(null)).toBe(0);
	});

	// Downstream obligation consequences (absent company → no obligation;
	// exact-value comparison for decimal workforces like 99.97) live in the
	// GIP-workforce describes of demarcheDecisionTable.test.ts (#3975).
});

describe("GIP_WORKFORCE_VOLUNTARY_DISPLAY", () => {
	it("spells the voluntary tier out in words, as the mock-up does", () => {
		expect(GIP_WORKFORCE_VOLUNTARY_DISPLAY).toBe(
			`moins de ${COMPANY_SIZE_VOLUNTARY_MAX}`,
		);
	});
});

describe("formatWorkforceForUser", () => {
	it("hides the exact headcount of a voluntary-tier company", () => {
		// The bug: only an absent company got the bracket, so a company present
		// in the GIP file with 37 employees read "37" (issue 3914).
		expect(formatWorkforceForUser(37)).toBe(GIP_WORKFORCE_VOLUNTARY_DISPLAY);
		expect(formatWorkforceForUser(0)).toBe(GIP_WORKFORCE_VOLUNTARY_DISPLAY);
	});

	it("keeps a company absent from the GIP file on the same label", () => {
		expect(formatWorkforceForUser(null)).toBe(GIP_WORKFORCE_VOLUNTARY_DISPLAY);
	});

	it("decides the tier on the exact value, not the floored one", () => {
		// Flooring first would surface "49" for a company the rule places in the
		// voluntary tier.
		expect(formatWorkforceForUser(49.8)).toBe(GIP_WORKFORCE_VOLUNTARY_DISPLAY);
	});

	it("shows the headcount from the threshold upwards, bound excluded", () => {
		expect(formatWorkforceForUser(COMPANY_SIZE_VOLUNTARY_MAX)).toBe("50");
		expect(formatWorkforceForUser(99.97)).toBe("99");
		expect(formatWorkforceForUser(250)).toBe("250");
	});

	it("brackets a negative headcount instead of surfacing it", () => {
		// parseGipWorkforce deliberately keeps a negative rather than coercing it,
		// so a corrupt GIP row reaches this formatter. It belongs to the voluntary
		// tier and must never read "-1" on a user-facing screen.
		expect(formatWorkforceForUser(-1)).toBe(GIP_WORKFORCE_VOLUNTARY_DISPLAY);
	});

	it("groups thousands with a narrow no-break space, the French way", () => {
		// Spelled out rather than compared to formatCount(12345), which would be
		// the implementation checked against itself. The narrow no-break space is
		// escaped, not pasted: U+202F is invisible in a diff and a plain space
		// would silently pass for it.
		expect(formatWorkforceForUser(12345)).toBe("12\u202f345");
	});
});

describe("floorWorkforce", () => {
	it("floors the value so 99,97 never displays as 100", () => {
		expect(floorWorkforce(99.97)).toBe(99);
		expect(floorWorkforce(70.5)).toBe(70);
		expect(floorWorkforce(99.999)).toBe(99);
	});

	it("leaves an integer value unchanged", () => {
		expect(floorWorkforce(70)).toBe(70);
		expect(floorWorkforce(0)).toBe(0);
	});

	it("returns null when the company is absent from the GIP file", () => {
		expect(floorWorkforce(null)).toBeNull();
	});

	it("never brackets a voluntary-tier headcount, unlike the user-facing format", () => {
		// Machine consumers (open-data API, SUIT export) and the back-office are
		// typed on the number and need the exact figure — bracketing them would
		// break their contract. Guards against merging the two helpers.
		expect(floorWorkforce(37)).toBe(37);
		expect(formatWorkforceForUser(37)).toBe(GIP_WORKFORCE_VOLUNTARY_DISPLAY);
	});
});

describe("getCompanySizeRangeForGip", () => {
	it("folds a company absent from the GIP file into the smallest bucket", () => {
		expect(getCompanySizeRangeForGip(null)).toBe("<50");
	});

	it("buckets a known headcount under 50 in the smallest bucket", () => {
		expect(getCompanySizeRangeForGip(37)).toBe("<50");
	});

	it("floors a decimal headcount before bucketing it", () => {
		// 99,97 floors to 99: still under the 100-149 lower bound.
		expect(getCompanySizeRangeForGip(99.97)).toBe("50-99");
		// 149,5 floors to 149: still inside 100-149, not 150-249.
		expect(getCompanySizeRangeForGip(149.5)).toBe("100-149");
	});

	it("buckets a headcount above 250 in the open-ended bucket", () => {
		expect(getCompanySizeRangeForGip(250)).toBe("250+");
		expect(getCompanySizeRangeForGip(10000)).toBe("250+");
	});
});

describe("formatWorkforceEma", () => {
	it("keeps two decimals of the GIP average, truncated rather than rounded", () => {
		expect(formatWorkforceEma(49.876)).toBe("49,87");
		expect(formatWorkforceEma(99.999)).toBe("99,99");
	});

	it("never rounds a headcount up across a threshold", () => {
		expect(formatWorkforceEma(COMPANY_SIZE_VOLUNTARY_MAX - 0.001)).toBe(
			"49,99",
		);
	});

	it("writes a whole average without a decimal part", () => {
		expect(formatWorkforceEma(250)).toBe("250");
		expect(formatWorkforceEma(250.004)).toBe("250");
	});

	it("drops a trailing zero, like the other figures of the observatory", () => {
		expect(formatWorkforceEma(49.8)).toBe("49,8");
	});

	it("shows the exact figure even inside the voluntary tier", () => {
		// The public observatory is not Mon espace: it shows the GIP average as is,
		// where formatWorkforceForUser answers with the bracket.
		expect(formatWorkforceEma(37.5)).toBe("37,5");
		expect(formatWorkforceForUser(37.5)).toBe(GIP_WORKFORCE_VOLUNTARY_DISPLAY);
	});

	it("groups thousands like any other count", () => {
		expect(formatWorkforceEma(2256.456)).toBe("2\u202f256,45");
	});

	it("marks a missing headcount rather than printing a zero", () => {
		expect(formatWorkforceEma(null)).toBe(MISSING_VALUE);
	});
});
