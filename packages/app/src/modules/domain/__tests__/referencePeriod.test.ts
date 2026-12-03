import { describe, expect, it } from "vitest";

import { isReferencePeriodOrdered } from "../shared/referencePeriod";

describe("isReferencePeriodOrdered", () => {
	it("accepts a period that ends after it starts", () => {
		expect(isReferencePeriodOrdered("2026-01-01", "2026-06-30")).toBe(true);
	});

	it("accepts a period whose bounds are the same day", () => {
		expect(isReferencePeriodOrdered("2026-01-01", "2026-01-01")).toBe(true);
	});

	it("rejects a period that ends before it starts", () => {
		expect(isReferencePeriodOrdered("2026-09-01", "2026-06-01")).toBe(false);
	});

	it("compares across years and leap days in UTC", () => {
		expect(isReferencePeriodOrdered("2024-02-29", "2025-02-28")).toBe(true);
		expect(isReferencePeriodOrdered("2025-03-01", "2024-02-29")).toBe(false);
	});

	it("fails closed on a non-ISO format", () => {
		expect(isReferencePeriodOrdered("01/09/2026", "2026-06-01")).toBe(false);
		expect(isReferencePeriodOrdered("", "2026-06-01")).toBe(false);
	});

	it("fails closed on a day that does not exist in the calendar", () => {
		expect(isReferencePeriodOrdered("2026-02-31", "2026-06-01")).toBe(false);
		expect(isReferencePeriodOrdered("0000-00-00", "2026-06-01")).toBe(false);
	});
});
