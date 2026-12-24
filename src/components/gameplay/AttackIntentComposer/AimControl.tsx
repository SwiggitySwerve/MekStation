/**
 * "Aim At": one location of the focused target for all the weapons that may
 * aim, and each assigned weapon's own choice. The numbers beside them already
 * include what aiming costs.
 */
import React from 'react';

import type {
  AimedLocation,
  CalledShot,
} from '@/types/gameplay/CombatLocationTypes';

import { assignmentAim } from '@/lib/battle-session/planning/attackIntent';
import { useGameplaySelector } from '@/stores/useGameplayStore';

import type { IAimControl, IWeaponPaletteRow } from './composer.types';

/** One choice of location; `onAim` gets `null` for none. */
function AimSelect({
  label,
  testId,
  chosen,
  options,
  prefix,
  className,
  onAim,
}: {
  readonly label: string;
  readonly testId: string;
  readonly chosen: AimedLocation | null;
  readonly options: IAimControl['options'];
  readonly prefix: string;
  readonly className?: string;
  readonly onAim: (location: AimedLocation | null) => void;
}): React.ReactElement {
  return (
    <select
      aria-label={label}
      title="A first roll of 6 to 8 hits this location. Any other roll hits a random one."
      data-testid={testId}
      className={className}
      value={chosen ?? ''}
      onChange={({ target: { value } }) =>
        onAim((value || null) as AimedLocation | null)
      }
    >
      <option value="">{prefix}: None</option>
      {options.map(({ location, label: name }) => (
        <option key={location} value={location}>
          {prefix}: {name}
        </option>
      ))}
    </select>
  );
}

export function AimControl({
  aim,
  className,
}: {
  readonly aim: IAimControl;
  readonly className?: string;
}): React.ReactElement {
  const setAimedLocation = useGameplaySelector((s) => s.setAimedLocation);
  return (
    <AimSelect
      label="Aim At"
      testId="aim-at"
      chosen={aim.chosen}
      options={aim.options}
      prefix="Aim"
      className={className}
      onAim={(location) => setAimedLocation(aim.targetId, location)}
    />
  );
}

/** Nothing for a weapon that is not assigned or may not aim. */
export function WeaponAimControl({
  row,
  prefix = 'Aim',
  className,
}: {
  readonly row: IWeaponPaletteRow;
  readonly prefix?: string;
  readonly className?: string;
}): React.ReactElement | null {
  const setWeaponAim = useGameplaySelector((s) => s.setWeaponAim);
  const chosen = useGameplaySelector((s) => {
    const { attackIntent } = s;
    const assignment = attackIntent.assignments.find(
      (each) => each.weaponId === row.weaponId,
    );
    return assignment ? assignmentAim(attackIntent, assignment) : undefined;
  });
  if (!row.assignedTargetId || row.aimOptions.length === 0) return null;
  return (
    <AimSelect
      label={`${row.weaponName} aim`}
      testId={`weapon-aim-${row.weaponId}`}
      chosen={
        row.aimOptions.find(({ location }) => location === chosen)?.location ??
        null
      }
      options={row.aimOptions}
      prefix={prefix}
      className={className}
      onAim={(location) => setWeaponAim(row.weaponId, location)}
    />
  );
}

const CALL_LABELS: Record<CalledShot, string> = {
  high: 'High',
  low: 'Low',
  left: 'Left',
  right: 'Right',
};

/** Nothing for a weapon that is not assigned or whose shot cannot be called. */
export function WeaponCallControl({
  row,
  className,
}: {
  readonly row: IWeaponPaletteRow;
  readonly className?: string;
}): React.ReactElement | null {
  const setWeaponCall = useGameplaySelector((s) => s.setWeaponCall);
  const chosen = useGameplaySelector(
    (s) =>
      s.attackIntent.assignments.find((each) => each.weaponId === row.weaponId)
        ?.call,
  );
  if (!row.assignedTargetId || row.callOptions.length === 0) return null;
  return (
    <select
      aria-label={`${row.weaponName} called shot`}
      title="A called shot costs +3 and is not aimed."
      data-testid={`weapon-call-${row.weaponId}`}
      className={className}
      value={chosen && row.callOptions.includes(chosen) ? chosen : ''}
      onChange={({ target: { value } }) =>
        setWeaponCall(row.weaponId, (value || null) as CalledShot | null)
      }
    >
      <option value="">No Call</option>
      {row.callOptions.map((call) => (
        <option key={call} value={call}>
          Call: {CALL_LABELS[call]}
        </option>
      ))}
    </select>
  );
}
