import { TooltipButton } from "~/modules/shared/TooltipButton";

type Props = {
	label: string;
	help: string;
	tooltipId: string;
};

export function ColumnHeader({ label, help, tooltipId }: Props) {
	return (
		<th scope="col">
			<span>{label}</span>
			<TooltipButton
				id={tooltipId}
				label={`Aide sur la colonne « ${label} »`}
				text={help}
			/>
		</th>
	);
}
