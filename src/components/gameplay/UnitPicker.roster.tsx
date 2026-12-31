import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { AppearanceSelect } from './miniatureAssets/AppearanceSelect';
import { modelBody, stockModel } from './miniatureAssets/catalog';
import { ModelThumbnail } from './miniatureAssets/ModelThumbnail';
import { useMiniatureChoices } from './miniatureAssets/preferences';
import { SmallUnitLine } from './smallUnitLine';

export function SelectedUnitsList({
  side,
  selectedUnits,
  onRemove,
  needsPilots = true,
}: {
  readonly needsPilots?: boolean;
  readonly side: 'player' | 'opponent';
  readonly selectedUnits: readonly ISkirmishUnitSelection[];
  readonly onRemove: (unitId: string) => void;
}): React.ReactElement {
  if (selectedUnits.length === 0) {
    return (
      <p
        className="text-text-theme-muted text-sm italic"
        data-testid={`${side}-empty-roster-msg`}
      >
        No units selected. Pick from the catalog below.
      </p>
    );
  }

  return (
    <ul className="mb-4 space-y-2" data-testid={`${side}-selected-units`}>
      {selectedUnits.map((unit) => (
        <SelectedUnitRow
          key={unit.unitId}
          side={side}
          unit={unit}
          onRemove={onRemove}
          needsPilots={needsPilots}
        />
      ))}
    </ul>
  );
}

function SelectedUnitRow({
  side,
  unit,
  onRemove,
  needsPilots,
}: {
  readonly needsPilots: boolean;
  readonly side: 'player' | 'opponent';
  readonly unit: ISkirmishUnitSelection;
  readonly onRemove: (unitId: string) => void;
}): React.ReactElement {
  const choice = useMiniatureChoices().get(unit.unitId);
  const body = modelBody(unit.unitId, unit.tonnage);
  const asset = body && stockModel(unit.unitId, choice);
  return (
    <li
      className="flex flex-wrap items-center justify-between gap-2"
      data-testid={`${side}-selected-unit-${unit.unitId}`}
    >
      {asset && <ModelThumbnail asset={asset} className="size-14 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="text-text-theme-primary text-sm font-normal">
          {unit.designation}
        </p>
        <p className="text-text-theme-muted text-xs">
          <SmallUnitLine
            reference={unit.unitId}
            fallback={`${unit.tonnage}T`}
          />{' '}
          {/* The unit index gives no Battle Value; zero is not one. */}
          {unit.bv > 0 && (
            <>
              {' · '}
              <span className="whitespace-nowrap">
                {unit.bv.toLocaleString()} BV
              </span>
            </>
          )}
          {unit.pilot ? (
            <PilotSummary unit={unit} />
          ) : (
            needsPilots && <PilotNeeded />
          )}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onRemove(unit.unitId)}
        className="text-text-theme-muted text-xs hover:text-red-400"
        data-testid={`${side}-remove-${unit.unitId}`}
        aria-label={`Remove ${unit.designation}`}
      >
        Remove
      </button>
      {body && (
        <div className="min-w-0 basis-full">
          <AppearanceSelect designId={unit.unitId} unit={unit.designation} />
          <p className="text-text-theme-muted mt-1 text-xs">
            Applies to this design on this device.
          </p>
        </div>
      )}
    </li>
  );
}

function PilotSummary({
  unit,
}: {
  readonly unit: ISkirmishUnitSelection;
}): React.ReactElement | null {
  if (!unit.pilot) return null;

  return (
    <span className="ml-2 text-emerald-400">
      · {unit.pilot.callsign} {unit.pilot.gunnery}/{unit.pilot.piloting}
    </span>
  );
}

function PilotNeeded(): React.ReactElement {
  return <span className="ml-2 text-amber-400">· pilot needed</span>;
}
