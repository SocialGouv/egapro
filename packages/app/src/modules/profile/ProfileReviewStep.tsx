import { ChangesTable } from "~/modules/shared";

import type { ProfileChange } from "./profileChanges";

type Props = {
	changes: ProfileChange[];
	hasSaveFailed: boolean;
};

export function ProfileReviewStep({ changes, hasSaveFailed }: Props) {
	return (
		<div>
			<ChangesTable changes={changes} />
			{hasSaveFailed && (
				<div className="fr-alert fr-alert--error fr-alert--sm" role="alert">
					<p>
						L’enregistrement de vos informations a échoué. Vos modifications
						sont conservées : vous pouvez réessayer.
					</p>
				</div>
			)}
		</div>
	);
}
