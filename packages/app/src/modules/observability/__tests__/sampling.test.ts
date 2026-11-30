import { describe, expect, it } from "vitest";

import { resolveTracesSampleRate } from "../sampling";

describe("resolveTracesSampleRate", () => {
	it("samples a tenth of the transactions in production", () => {
		expect(resolveTracesSampleRate({ environment: "prod" })).toBe(0.1);
	});

	it("samples everything in development and preprod", () => {
		expect(resolveTracesSampleRate({ environment: "dev" })).toBe(1);
		expect(resolveTracesSampleRate({ environment: "preprod" })).toBe(1);
	});

	it("never reopens full sampling on an unknown or missing environment", () => {
		expect(resolveTracesSampleRate({})).toBe(0.1);
		expect(resolveTracesSampleRate({ environment: undefined })).toBe(0.1);
		expect(resolveTracesSampleRate({ environment: "recette" })).toBe(0.1);
	});

	it("lets an explicit value override the environment default", () => {
		expect(
			resolveTracesSampleRate({ environment: "prod", override: "0.5" }),
		).toBe(0.5);
		expect(resolveTracesSampleRate({ environment: "dev", override: "0" })).toBe(
			0,
		);
		expect(resolveTracesSampleRate({ environment: "dev", override: "1" })).toBe(
			1,
		);
	});

	it("treats an empty value as absent, not as zero", () => {
		expect(resolveTracesSampleRate({ environment: "prod", override: "" })).toBe(
			0.1,
		);
		expect(
			resolveTracesSampleRate({ environment: "prod", override: "  " }),
		).toBe(0.1);
	});

	it.each([
		"not-a-number",
		"-0.1",
		"1.1",
		"NaN",
		"Infinity",
	])("falls back to the default rather than crashing on %s", (override) => {
		expect(resolveTracesSampleRate({ environment: "prod", override })).toBe(
			0.1,
		);
	});
});
