/** The two controls of a seat whose unit is being chosen: unit and pilot. */
import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { pilotSkills } from './SeatPilotDialog';

/** Names the chosen unit and opens the picker. */
export function UnitButton({
  label,
  name,
  invalid = false,
  primary = false,
  onClick,
}: {
  readonly label: string;
  readonly name: string;
  readonly invalid?: boolean;
  /** The seat has no unit yet, so this is its next step. */
  readonly primary?: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <Button
      variant={primary ? 'primary' : 'secondary'}
      aria-haspopup="dialog"
      aria-label={`${label}: ${name}`}
      className={`w-full !justify-between !px-2 ${invalid ? '!border-red-500' : ''}`}
      onClick={onClick}
    >
      <span className="line-clamp-2 min-w-0 text-left leading-tight">
        {name}
      </span>
      <AppIcon
        name="chevron-down"
        size="inline"
        aria-hidden="true"
        className="shrink-0"
      />
    </Button>
  );
}

/** Names the pilot with the skills and opens the pilot dialog. */
export function PilotButton({
  seat,
  pilotName,
  gunnery,
  piloting,
  onClick,
}: {
  /** "Alpha 1". */
  readonly seat: string;
  readonly pilotName: string;
  readonly gunnery: number;
  readonly piloting: number;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <Button
      variant="ghost"
      className="min-w-0 flex-[5] basis-0 !justify-start !px-2 max-sm:!py-0 max-sm:!pr-0 max-sm:!pl-1"
      aria-label={`${seat} Pilot: ${pilotName}, Gunnery ${gunnery}, Piloting ${piloting}`}
      onClick={onClick}
    >
      <span className="flex min-w-0 flex-col items-start text-left leading-[18px] sm:block">
        <span className="max-w-full [overflow-wrap:anywhere]">{pilotName}</span>{' '}
        <span className="whitespace-nowrap tabular-nums">
          <span className="max-sm:hidden">· </span>
          {pilotSkills(gunnery, piloting)}
        </span>
      </span>
      <AppIcon
        name="edit"
        size="inline"
        aria-hidden="true"
        className="ml-auto shrink-0"
      />
    </Button>
  );
}
