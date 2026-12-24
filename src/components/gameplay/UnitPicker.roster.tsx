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
}: {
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
        />
      ))}
    </ul>
  );
}

function SelectedUnitRow({
  side,
  unit,
  onRemove,
}: {
  readonly side: 'player' | 'opponent';
  readonly unit: ISkirmishUnitSelection;
  readonly onRemove: (unitId: string) => void;
}): React.ReactElement {
  const choice = useMiniatureChoices().get(unit.unitId);
  const body = modelBody(unit.unitId, unit.tonnage);
  const asset = body && stockModel(unit.unitId, choice);
  return (
    <li
      className="bg-surface-raised border-border-theme-subtle flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2"
      data-testid={`${side}-selected-unit-${unit.unitId}`}
    >
      {asset && <ModelThumbnail asset={asset} className="size-14 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="text-text-theme-primary text-sm font-medium">
          {unit.designation}
        </p>
        <p className="text-text-theme-muted text-xs">
          <SmallUnitLine
            reference={unit.unitId}
            fallback={`${unit.tonnage}T`}
          />{' '}
          · {unit.bv.toLocaleString()} BV
          {unit.pilot ? <PilotSummary unit={unit} /> : <PilotNeeded />}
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
          <AppearanceSelect
            designId={unit.unitId}
            label={'Battle miniature for ' + unit.designation}
          />
          <p className="text-text-theme-muted mt-1 text-xs">
            Applies to this design on this device. The model has no effect on
            equipment.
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
