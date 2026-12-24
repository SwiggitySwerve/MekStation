/**
 * "Aim At": one location of the focused target for all the weapons that may
 * aim, and each assigned weapon's own choice. The numbers beside them already
 * include what aiming costs.
 */
import React from 'react';

import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';

import { assignmentAim } from '@/lib/battle-session/planning/attackIntent';
import { useGameplaySelector } from '@/stores/useGameplayStore';

import type { IAimControl, IWeaponPaletteRow } from './composer.types';

/** One choice of location; `onAim` gets `null` for "No Aim". */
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
      <option value="">No Aim</option>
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
