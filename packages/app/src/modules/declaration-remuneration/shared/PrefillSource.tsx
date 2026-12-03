import { getReferencePeriod } from "~/modules/domain";

type Props = {
	year: number;
};

export function PrefillSource({ year }: Props) {
	return (
		<p className="fr-text--sm fr-text-mention--grey fr-mb-0">
			Source&nbsp;: DSN (Déclarations Sociales Nominatives), période de
			référence&nbsp;: {getReferencePeriod(year)}.
		</p>
	);
}
