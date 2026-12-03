"use client";

import { type RefObject, useEffect, useRef, useState } from "react";

import { UploadAlert, type UploadError } from "~/modules/shared";

import {
	MISSING_OPINION_ALERT_TITLE,
	NO_FILE_ALERT,
	UNASSOCIATED_FILE_ALERT,
} from "../contentTypeColumns";
import layoutStyles from "../shared/stepLayout.module.scss";

export type SubmissionAlertSnapshot = {
	attempt: number;
	noFile: boolean;
	missing: Array<{ id: string; message: string }>;
	unassociated: boolean;
};

type Props = {
	snapshot: SubmissionAlertSnapshot;
	stillNoFile: boolean;
	stillMissingIds: ReadonlySet<string>;
	stillUnassociated: boolean;
	returnFocusRef: RefObject<HTMLElement | null>;
};

type OutstandingAlert = { key: string; error: UploadError };

export function SubmissionAlerts({
	snapshot,
	stillNoFile,
	stillMissingIds,
	stillUnassociated,
	returnFocusRef,
}: Props) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(
		() => new Set(),
	);

	useEffect(() => {
		containerRef.current?.focus();
	}, []);

	const outstandingAlerts: OutstandingAlert[] = [
		...(snapshot.noFile && stillNoFile
			? [{ key: "no-file", error: NO_FILE_ALERT }]
			: []),
		...snapshot.missing
			.filter(({ id }) => stillMissingIds.has(id))
			.map(({ id, message }) => ({
				key: `missing-${id}`,
				error: { title: MISSING_OPINION_ALERT_TITLE, message },
			})),
		...(snapshot.unassociated && stillUnassociated
			? [{ key: "unassociated", error: UNASSOCIATED_FILE_ALERT }]
			: []),
	];
	const visibleAlerts = outstandingAlerts.filter(
		({ key }) => !dismissedKeys.has(key),
	);

	if (visibleAlerts.length === 0) return null;

	function dismiss(key: string) {
		setDismissedKeys((previous) => new Set([...previous, key]));
		returnFocusRef.current?.focus();
	}

	return (
		<div className={layoutStyles.alerts} ref={containerRef} tabIndex={-1}>
			{visibleAlerts.map(({ key, error }) => (
				<UploadAlert error={error} key={key} onClose={() => dismiss(key)} />
			))}
		</div>
	);
}
