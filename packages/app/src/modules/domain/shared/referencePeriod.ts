const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDay(value: string): number | undefined {
	if (!ISO_DAY_PATTERN.test(value)) return undefined;
	const timestamp = Date.parse(`${value}T00:00:00.000Z`);
	if (Number.isNaN(timestamp)) return undefined;
	const roundTrip = new Date(timestamp).toISOString().slice(0, 10);
	return roundTrip === value ? timestamp : undefined;
}

// Malformed bounds read as unordered: a validator fed by a date input or the
// database must fail closed, never let an unknown period through.
export function isReferencePeriodOrdered(start: string, end: string): boolean {
	const startDay = parseIsoDay(start);
	const endDay = parseIsoDay(end);
	if (startDay === undefined || endDay === undefined) return false;
	return startDay <= endDay;
}
