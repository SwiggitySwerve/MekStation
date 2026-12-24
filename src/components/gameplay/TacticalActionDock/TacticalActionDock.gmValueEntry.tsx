import React, { useState } from 'react';

import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { Facing } from '@/types/gameplay';

import type { IGmTacticalCommandPreviewRequest } from './TacticalActionDock.gmIntervention';

import { FACING_LABELS, FACING_ORDER } from '../FacingPicker.model';

const FIELD =
  'border-border-theme bg-surface-deep text-text-theme-primary w-20 rounded border px-2 py-1';

interface GmValueEntryProps {
  readonly request: IGmTacticalCommandPreviewRequest;
  readonly session: IGameSession;
  readonly onChange: (correction: GmCombatInterventionCorrection) => void;
}

/**
 * The fields of a GM correction, filled with the unit's present values. Each
 * edit asks for a new preview. Commands without a value draw nothing.
 */
export function GmValueEntry({
  request,
  session,
  onChange,
}: GmValueEntryProps): React.ReactElement | null {
  const { commandId, ctx } = request;
  const unitId = ctx.selectedUnitId ?? ctx.activeUnitId;
  const unit = unitId ? session.currentState.units[unitId] : undefined;
  const [fields, setFields] = useState(() => ({
    heat: String(unit?.heat ?? 0),
    q: String(unit?.position.q ?? 0),
    r: String(unit?.position.r ?? 0),
    facing: unit?.facing ?? Facing.North,
  }));
  if (
    !unit ||
    (commandId !== 'gm.set-heat-ammo' && commandId !== 'gm.set-position-facing')
  )
    return null;

  const whole = (text: string): number =>
    text.trim() === '' ? Number.NaN : Number(text);
  const edit = (change: Partial<typeof fields>): void => {
    const next = { ...fields, ...change };
    setFields(next);
    if (commandId === 'gm.set-heat-ammo') {
      onChange({
        family: 'heat-ammo',
        unitId: unit.id,
        heat: whole(next.heat),
      });
      return;
    }
    // A unit whose facing is unchanged keeps the way its torso is turned.
    const secondaryFacing =
      next.facing === unit.facing
        ? (unit.secondaryFacing ?? unit.facing)
        : next.facing;
    onChange({
      family: 'reposition-facing',
      unitId: unit.id,
      position: { q: whole(next.q), r: whole(next.r) },
      facing: next.facing,
      secondaryFacing,
    });
  };
  const numberField = (
    key: 'heat' | 'q' | 'r',
    label: string,
  ): React.ReactElement => (
    <label className="flex items-center gap-1">
      {label}
      <input
        type="number"
        step={1}
        min={key === 'heat' ? 0 : undefined}
        className={FIELD}
        value={fields[key]}
        onChange={(event) => edit({ [key]: event.target.value })}
        data-testid={`gm-value-${key}`}
      />
    </label>
  );

  return (
    <div
      className="text-text-theme-secondary flex flex-wrap gap-2 text-xs"
      data-testid="gm-value-entry"
    >
      {commandId === 'gm.set-heat-ammo' ? (
        numberField('heat', 'Heat')
      ) : (
        <>
          {numberField('q', 'Hex q')}
          {numberField('r', 'Hex r')}
          <label className="flex items-center gap-1">
            Facing
            <select
              className={FIELD}
              value={fields.facing}
              onChange={(event) =>
                edit({ facing: Number(event.target.value) as Facing })
              }
              data-testid="gm-value-facing"
            >
              {FACING_ORDER.map((facing) => (
                <option key={facing} value={facing}>
                  {FACING_LABELS[facing]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}
