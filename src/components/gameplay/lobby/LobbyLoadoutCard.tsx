import type {
  ILoadout,
  ISelectedPilot,
  ISelectedUnit,
  LobbySide,
} from '@/types/gameplay/GameLobbyInterfaces';
import type { IPilot } from '@/types/pilot';

import { Badge, Select } from '@/components/ui';

interface LoadoutCardProps {
  readonly side: LobbySide;
  readonly title: string;
  readonly loadout: ILoadout;
  readonly ready: boolean;
  readonly editable: boolean;
  readonly availableUnits: readonly ISelectedUnit[];
  readonly pilots: readonly IPilot[];
  readonly assignedPilotIds: ReadonlySet<string>;
  readonly onChange: (loadout: ILoadout) => void;
}

export function LoadoutCard({
  side,
  title,
  loadout,
  ready,
  editable,
  availableUnits,
  pilots,
  assignedPilotIds,
  onChange,
}: LoadoutCardProps): React.ReactElement {
  const selectedUnitIds = new Set(loadout.units.map((unit) => unit.unitId));
  const remainingUnits = availableUnits.filter(
    (unit) => !selectedUnitIds.has(unit.unitId),
  );
  const canAdd = editable && loadout.units.length < 4;

  return (
    <section
      aria-label={`${title} loadout`}
      className="border-border-theme-subtle bg-surface-deep rounded-lg border p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-text-theme-primary text-lg font-semibold">
          {title}
        </h2>
        <ReadyBadge ready={ready} />
      </div>

      {loadout.units.length === 0 ? (
        <p className="border-border-theme-subtle bg-surface-deep text-text-theme-secondary mt-4 rounded-md border p-3 text-sm">
          No mechs selected
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {loadout.units.map((unit) => {
            const selectedPilotId =
              loadout.pilots.find((pilot) => pilot.unitId === unit.unitId)
                ?.pilotId ?? '';
            return (
              <li
                key={unit.unitId}
                className="border-border-theme-subtle bg-surface-deep rounded-md border p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-text-theme-primary font-medium">
                      {unit.designation}
                    </p>
                    <p className="text-text-theme-secondary text-xs">
                      {unit.tonnage}T / {unit.bv.toLocaleString()} BV
                    </p>
                  </div>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => removeUnit(loadout, unit.unitId, onChange)}
                      className="rounded border border-rose-800 px-2 py-1 text-xs text-rose-200 hover:bg-rose-950"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="mt-3">
                  <Select
                    variant="compact"
                    label="Pilot"
                    aria-label={`${title} pilot for ${unit.designation}`}
                    value={selectedPilotId}
                    disabled={!editable}
                    onChange={(event) =>
                      assignPilot(
                        loadout,
                        unit.unitId,
                        pilots,
                        event.target.value,
                        onChange,
                      )
                    }
                    placeholder="No pilot"
                    options={pilots.map((pilot) => {
                      const name =
                        pilot.callsign ?? pilot.name ?? `Pilot ${pilot.id}`;
                      const assignedElsewhere =
                        assignedPilotIds.has(pilot.id) &&
                        pilot.id !== selectedPilotId;
                      return {
                        value: pilot.id,
                        label: `${name} G${pilot.skills.gunnery}/P${pilot.skills.piloting}${assignedElsewhere ? ' (move)' : ''}`,
                      };
                    })}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4">
        <Select
          variant="compact"
          label="Add mech"
          aria-label={`Add unit to ${title} loadout`}
          disabled={!canAdd}
          value=""
          onChange={(event) => {
            const unit = availableUnits.find(
              (candidate) => candidate.unitId === event.target.value,
            );
            if (unit) {
              onChange({
                ...loadout,
                units: [...loadout.units, unit],
              });
            }
          }}
          placeholder={
            editable ? 'Choose a mech' : 'Remote loadout is read only'
          }
          options={remainingUnits.map((unit) => ({
            value: unit.unitId,
            label: `${unit.designation} (${unit.tonnage}T)`,
          }))}
        />
      </div>

      <p className="text-text-theme-muted mt-3 text-xs">
        {side === 'host' ? 'Player side' : 'Opponent side'}
      </p>
    </section>
  );
}

export function ReadyBadge({
  ready,
}: {
  readonly ready: boolean;
}): React.ReactElement {
  return (
    <Badge variant={ready ? 'emerald' : 'muted'}>
      {ready ? 'Ready' : 'Not ready'}
    </Badge>
  );
}

function removeUnit(
  loadout: ILoadout,
  unitId: string,
  onChange: (loadout: ILoadout) => void,
): void {
  onChange({
    units: loadout.units.filter((unit) => unit.unitId !== unitId),
    pilots: loadout.pilots.filter((pilot) => pilot.unitId !== unitId),
  });
}

function assignPilot(
  loadout: ILoadout,
  unitId: string,
  pilots: readonly IPilot[],
  pilotId: string,
  onChange: (loadout: ILoadout) => void,
): void {
  const otherPilots = loadout.pilots.filter((pilot) => {
    return pilot.unitId !== unitId && pilot.pilotId !== pilotId;
  });

  if (!pilotId) {
    onChange({ ...loadout, pilots: otherPilots });
    return;
  }

  const pilot = pilots.find((candidate) => candidate.id === pilotId);
  if (!pilot) return;

  const selectedPilot: ISelectedPilot = {
    pilotId: pilot.id,
    unitId,
    callsign: pilot.callsign ?? pilot.name,
    gunnery: pilot.skills.gunnery,
    piloting: pilot.skills.piloting,
  };

  onChange({
    ...loadout,
    pilots: [...otherPilots, selectedPilot],
  });
}
