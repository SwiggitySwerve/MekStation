import { useState } from 'react';

import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import { AppearanceSelect } from './miniatureAssets/AppearanceSelect';
import { modelBody, stockModel } from './miniatureAssets/catalog';
import { ModelThumbnail } from './miniatureAssets/ModelThumbnail';
import { useMiniatureChoices } from './miniatureAssets/preferences';
import { SmallUnitLine } from './smallUnitLine';

/** The sandbox row's buttons; below a wide screen each is its icon alone. */
const QUIET =
  'border-edge-press text-text-theme-primary rounded-control hover:bg-surface-raised aria-expanded:border-accent aria-expanded:bg-surface-raised inline-flex min-h-11 min-w-11 items-center justify-center gap-1 border p-0 text-xs xl:px-2';

function QuietFace({
  icon,
  words,
}: {
  readonly icon: AppIconName;
  readonly words: string;
}): React.ReactElement {
  return (
    <>
      <AppIcon name={icon} size="inline" />
      <span className="max-xl:sr-only">{words}</span>
    </>
  );
}

export function SelectedUnitsList({
  side,
  selectedUnits,
  onRemove,
  onReplace,
  sandbox = false,
  copies = false,
}: {
  readonly sandbox?: boolean;
  /** Two rows may hold the same design. */
  readonly copies?: boolean;
  readonly onReplace?: (unitId: string) => void;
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
      {selectedUnits.map((unit, index) => (
        <SelectedUnitRow
          key={copies ? `${index} ${unit.unitId}` : unit.unitId}
          side={side}
          unit={unit}
          onRemove={onRemove}
          onReplace={onReplace}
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
  onReplace,
  sandbox,
}: {
  readonly onReplace?: (unitId: string) => void;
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
      {asset && (
        <ModelThumbnail
          asset={asset}
          // A sandbox row on a phone has no room for it beside three buttons.
          className={`size-14 shrink-0 ${sandbox ? 'max-md:hidden' : ''}`}
        />
      )}
      <div className="min-w-0 flex-1">
        <p
          className={`text-text-theme-primary text-sm font-normal ${sandbox ? 'truncate' : ''}`}
          title={sandbox ? unit.designation : undefined}
        >
          {unit.designation}
        </p>
        <p className="text-text-theme-muted text-xs">
          <span className="whitespace-nowrap" data-testid="unit-fact">
            <SmallUnitLine
              reference={unit.unitId}
              fallback={`${unit.tonnage}T`}
            />
          </span>{' '}
          {/* The unit index gives no Battle Value; zero is not one. */}
          {unit.bv > 0 && (
            <>
              {' · '}
              <span className="whitespace-nowrap" data-testid="unit-fact">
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
      {sandbox ? (
        <div className="flex shrink-0 gap-2">
          {body && (
            <button
              type="button"
              className={QUIET}
              title="Battle Miniature"
              aria-expanded={showMiniature}
              onClick={() => setShowMiniature((shown) => !shown)}
            >
              <QuietFace icon="mech" words="Battle Miniature" />
            </button>
          )}
          {onReplace && (
            <button
              type="button"
              className={QUIET}
              title="Replace"
              aria-label={`Replace ${unit.designation}`}
              onClick={() => onReplace(unit.unitId)}
            >
              <QuietFace icon="swap" words="Replace" />
            </button>
          )}
          <button
            type="button"
            className={QUIET}
            title="Remove"
            aria-label={`Remove ${unit.designation}`}
            data-testid={`${side}-remove-${unit.unitId}`}
            onClick={() => onRemove(unit.unitId)}
          >
            <QuietFace icon="trash" words="Remove" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onRemove(unit.unitId)}
          className="text-text-theme-muted text-xs hover:text-red-400"
          data-testid={`${side}-remove-${unit.unitId}`}
          aria-label={`Remove ${unit.designation}`}
        >
          Remove
        </button>
      )}
      {body && (!sandbox || showMiniature) && (
        <div className="min-w-0 basis-full">
          <AppearanceSelect
            designId={unit.unitId}
            unit={unit.designation}
            shortNote={sandbox ? 'Appearance only, on this device.' : undefined}
          />
          {!sandbox && (
            <p className="text-text-theme-muted mt-1 text-xs">
              Applies to this design on this device.
            </p>
          )}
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
