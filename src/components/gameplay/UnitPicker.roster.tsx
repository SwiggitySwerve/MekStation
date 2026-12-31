import { useState } from 'react';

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
  sandbox = false,
}: {
  readonly sandbox?: boolean;
  readonly side: 'player' | 'opponent';
  readonly selectedUnits: readonly ISkirmishUnitSelection[];
  readonly onRemove: (unitId: string) => void;
}): React.ReactElement {
  if (selectedUnits.length === 0) {
    return (
      <p
        className={`text-text-theme-muted text-sm italic ${sandbox ? 'mb-3' : ''}`}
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
          sandbox={sandbox}
        />
      ))}
    </ul>
  );
}

function SelectedUnitRow({
  side,
  unit,
  onRemove,
  sandbox,
}: {
  readonly sandbox: boolean;
  readonly side: 'player' | 'opponent';
  readonly unit: ISkirmishUnitSelection;
  readonly onRemove: (unitId: string) => void;
}): React.ReactElement {
  const choice = useMiniatureChoices().get(unit.unitId);
  const body = modelBody(unit.unitId, unit.tonnage);
  const asset = body && stockModel(unit.unitId, choice);
  const [showMiniature, setShowMiniature] = useState(false);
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
            !sandbox && <PilotNeeded />
          )}
        </p>
      </div>
      {sandbox && body && (
        <button
          type="button"
          className="text-text-theme-secondary min-h-11 px-1 text-xs underline"
          aria-expanded={showMiniature}
          onClick={() => setShowMiniature((shown) => !shown)}
        >
          Battle Miniature
        </button>
      )}
      <button
        type="button"
        onClick={() => onRemove(unit.unitId)}
        className={`text-xs hover:text-red-400 ${sandbox ? 'text-text-theme-primary min-h-11 px-1' : 'text-text-theme-muted'}`}
        data-testid={`${side}-remove-${unit.unitId}`}
        aria-label={`Remove ${unit.designation}`}
      >
        Remove
      </button>
      {body && (!sandbox || showMiniature) && (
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
