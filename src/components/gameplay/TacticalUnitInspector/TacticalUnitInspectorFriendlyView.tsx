import React from 'react';

import { useElectedSpotters } from '@/components/gameplay/ElectedSpotters';
import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';

import type { FriendlyProjection } from './TacticalUnitInspectorViewPrimitives';

import {
  ExactStatRows,
  InfoRow,
  StatusFlags,
  conditionBadges,
} from './TacticalUnitInspectorViewPrimitives';

function pilotStatusColor(projection: FriendlyProjection): string {
  if (!projection.pilotConscious) return 'text-tactical-danger';
  return projection.pilotWounds >= 3
    ? 'text-amber-600'
    : 'text-text-theme-primary';
}

function FriendlyHeader({
  projection,
}: {
  readonly projection: FriendlyProjection;
}): React.ReactElement {
  const shellSpotters = useElectedSpotters();
  const spotterEntry = shellSpotters.find(
    (spotter) => spotter.spotterId === projection.unitId,
  );

  return (
    <div className="border-tactical-allied/40 border-b pb-2">
      <span className="sr-only">Allied unit:</span>
      <div
        className="text-tactical-allied text-sm font-semibold"
        data-testid="inspector-unit-name"
      >
        {projection.name}
      </div>
      <div
        className="text-text-theme-muted text-xs"
        data-testid="inspector-chassis"
      >
        {projection.chassis}
      </div>
      {spotterEntry && (
        <div
          className="text-tactical-warning mt-1 inline-block text-xs font-normal"
          data-testid="inspector-spotting-badge"
        >
          Spotting for: {spotterEntry.attackerId}
        </div>
      )}
    </div>
  );
}

function PilotWoundsRow({
  projection,
  statusColor,
}: {
  readonly projection: FriendlyProjection;
  readonly statusColor: string;
}): React.ReactElement | null {
  if (projection.pilotWounds <= 0) return null;

  return (
    <InfoRow
      label="Pilot Wounds"
      testId="inspector-pilot-wounds"
      valueClassName={statusColor}
    >
      {projection.pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD
        ? 'KIA'
        : `${projection.pilotWounds}/${PILOT_DEATH_WOUND_THRESHOLD}`}
    </InfoRow>
  );
}

function PilotRows({
  projection,
}: {
  readonly projection: FriendlyProjection;
}): React.ReactElement {
  const statusColor = pilotStatusColor(projection);

  return (
    <>
      <InfoRow
        label="Pilot"
        testId="inspector-pilot-name"
        valueClassName={`font-normal ${statusColor}`}
      >
        {projection.pilotName}
      </InfoRow>
      <InfoRow label="Skills" testId="inspector-pilot-skills">
        G{projection.gunnery} / P{projection.piloting}
      </InfoRow>
      <PilotWoundsRow projection={projection} statusColor={statusColor} />
    </>
  );
}

function FriendlyStatusFlags({
  projection,
}: {
  readonly projection: FriendlyProjection;
}): React.ReactElement {
  return (
    <StatusFlags
      badges={[
        ...conditionBadges(projection),
        {
          show: projection.isWithdrawing,
          label: 'Withdrawing',
          variant: 'orange',
        },
      ]}
    />
  );
}

function CriticalEffects({
  effects,
}: {
  readonly effects: readonly string[];
}): React.ReactElement | null {
  if (effects.length === 0) return null;

  return (
    <div className="border-tactical-danger border-l-2 px-2">
      <div className="text-tactical-danger mb-1 text-xs font-normal">
        Critical Damage
      </div>
      {effects.map((effect, i) => (
        <div
          key={i}
          className="text-tactical-danger text-xs"
          data-testid={`inspector-crit-${i}`}
        >
          {effect}
        </div>
      ))}
    </div>
  );
}

function MovementRow({
  projection,
}: {
  readonly projection: FriendlyProjection;
}): React.ReactElement {
  const suffix = projection.hexesMoved !== 1 ? 'es' : '';

  return (
    <InfoRow label="Movement" testId="inspector-movement">
      {projection.movementThisTurn} ({projection.hexesMoved} hex{suffix})
    </InfoRow>
  );
}

function WeaponList({
  weapons,
}: {
  readonly weapons: FriendlyProjection['weapons'];
}): React.ReactElement | null {
  if (weapons.length === 0) return null;

  return (
    <div>
      <div className="text-text-theme-muted mb-1 text-xs font-normal">
        Weapons
      </div>
      {weapons.map((weapon) => (
        <div
          key={weapon.weaponId}
          className={`flex items-center justify-between text-xs ${weapon.disabled ? 'opacity-50' : ''}`}
          data-testid={`inspector-weapon-${weapon.weaponId}`}
        >
          <span className={weapon.disabled ? 'line-through' : ''}>
            {weapon.displayName}
          </span>
          {weapon.disabledReason && (
            <span className="text-red-500">{weapon.disabledReason}</span>
          )}
          {weapon.hasAmmoWarning && !weapon.disabled && (
            <span className="text-amber-500">Low ammo</span>
          )}
        </div>
      ))}
    </div>
  );
}

export function FriendlyView({
  projection,
  smallUnit,
}: {
  readonly projection: FriendlyProjection;
  /** A platoon's or squad's troopers, shown instead of heat and armor. */
  readonly smallUnit?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-2 p-3" data-testid="inspector-friendly">
      <FriendlyHeader projection={projection} />
      <PilotRows projection={projection} />
      {smallUnit || <ExactStatRows projection={projection} />}
      <FriendlyStatusFlags projection={projection} />
      <CriticalEffects effects={projection.criticalEffects} />
      <MovementRow projection={projection} />
      <WeaponList weapons={projection.weapons} />
    </div>
  );
}
