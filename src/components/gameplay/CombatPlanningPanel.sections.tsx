import React, { useMemo } from 'react';

import type {
  IAttackPlan,
  IPlannedMovement,
} from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type {
  Facing,
  MovementHeatProfile,
  WeaponFireMode,
} from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { MovementType } from '@/types/gameplay';
import { ammoFromWeapons } from '@/utils/gameplay/ammoTracking/weapons';

import { CommitMoveButton } from './CommitMoveButton';
import { FacingPicker } from './FacingPicker';
import {
  PhysicalAttackPanel,
  type PhysicalAttackIntent,
} from './PhysicalAttackPanel';
import { WeaponSelector } from './WeaponSelector';

interface MovementPlanningSectionProps {
  readonly className: string;
  readonly movementType: MovementType;
  readonly walkMP: number;
  readonly runMP: number;
  readonly jumpMP: number;
  readonly plannedMovement: IPlannedMovement | null;
  readonly planReady: boolean;
  readonly mpCost: number;
  readonly jumpHexes?: number;
  readonly movementHeatProfile?: MovementHeatProfile;
  readonly onTypeChange: (type: MovementType) => void;
  readonly onFacingSelect: (facing: Facing) => void;
  readonly onCommit: () => void;
}

export function MovementPlanningSection({
  className,
  movementType,
  walkMP,
  runMP,
  jumpMP,
  plannedMovement,
  planReady,
  mpCost,
  jumpHexes,
  movementHeatProfile,
  onFacingSelect,
  onCommit,
}: MovementPlanningSectionProps): React.ReactElement {
  return (
    <section
      className={`bg-surface-base border-border-theme-subtle flex flex-col gap-3 border-t p-3 ${className}`}
      aria-label="Movement planning"
      data-testid="combat-planning-panel-movement"
    >
      <MovementModeReadout
        movementType={movementType}
        walkMP={walkMP}
        runMP={runMP}
        jumpMP={jumpMP}
      />
      <FacingPicker
        selected={plannedMovement?.facing ?? null}
        onSelect={onFacingSelect}
      />
      <CommitMoveButton
        ready={planReady && plannedMovement?.facing !== undefined}
        mpCost={mpCost}
        movementType={movementType}
        heatGenerated={plannedMovement?.heatGenerated}
        movementHeatProfile={movementHeatProfile}
        movementMode={plannedMovement?.movementMode}
        terrainCost={plannedMovement?.terrainCost}
        turningCost={plannedMovement?.turningCost}
        elevationDelta={plannedMovement?.elevationDelta}
        elevationCost={plannedMovement?.elevationCost}
        jumpHexes={jumpHexes}
        onCommit={onCommit}
      />
    </section>
  );
}

function MovementModeReadout({
  movementType,
  walkMP,
  runMP,
  jumpMP,
}: {
  readonly movementType: MovementType;
  readonly walkMP: number;
  readonly runMP: number;
  readonly jumpMP: number;
}): React.ReactElement {
  return (
    <div
      className="border-border-theme-subtle bg-surface-base text-text-theme-primary rounded border px-3 py-2 text-sm"
      data-testid="movement-mode-readout"
    >
      <span className="text-text-theme-primary font-semibold">Mode:</span>{' '}
      <span data-testid="movement-mode-readout-active">
        {formatMovementMode(movementType)}
      </span>
      <span className="text-text-theme-muted ml-3">
        Walk {walkMP} MP / Run {runMP} MP / Jump {jumpMP} MP
      </span>
    </div>
  );
}

function formatMovementMode(movementType: MovementType): string {
  switch (movementType) {
    case MovementType.Walk:
      return 'Walk';
    case MovementType.Run:
      return 'Run';
    case MovementType.Sprint:
      return 'Sprint';
    case MovementType.Evade:
      return 'Evade';
    case MovementType.Jump:
      return 'Jump';
    case MovementType.Stationary:
      return 'Stationary';
    default:
      return movementType;
  }
}

interface PhysicalAttackPlanningSectionProps {
  readonly attackerTonnage?: number;
  readonly attackPlan: IAttackPlan;
  readonly className: string;
  readonly onIntentChange?: (intent: PhysicalAttackIntent | null) => void;
  readonly selected: ISelectedUnitProjection;
  readonly selectedWeaponModes: Readonly<Record<string, WeaponFireMode>>;
  readonly weapons: readonly IWeapon[];
}

export function PhysicalAttackPlanningSection({
  attackerTonnage,
  attackPlan,
  className,
  onIntentChange,
  selected,
  selectedWeaponModes,
  weapons,
}: PhysicalAttackPlanningSectionProps): React.ReactElement {
  const ammoMap = useAmmoMap(weapons, selected);

  return (
    <section
      className={`bg-surface-base border-border-theme-subtle flex flex-col gap-3 border-t p-3 ${className}`}
      aria-label="Physical attack planning"
      data-testid="combat-planning-panel-physical"
    >
      {/* Usable physical actions (targets, Declare, Skip) come first; the
          locked weapon list stays available below for reference. */}
      <PhysicalAttackPanel
        attackerTonnage={attackerTonnage}
        onIntentChange={onIntentChange}
      />
      {weapons.length > 0 && (
        <details className="border-border-theme-subtle border-t">
          <summary className="text-text-theme-secondary focus-visible:outline-accent min-h-11 cursor-pointer py-3 text-xs font-medium focus-visible:outline-2">
            {'Weapons locked \u2014 Physical Attack phase'}
          </summary>
          <div aria-disabled="true" inert data-testid="weapon-list-locked">
            <WeaponSelector
              weapons={weapons}
              rangeToTarget={0}
              selectedWeaponIds={attackPlan.selectedWeapons}
              weaponModesByWeaponId={selectedWeaponModes}
              ammo={ammoMap}
              onToggle={() => undefined}
            />
          </div>
        </details>
      )}
    </section>
  );
}

function useAmmoMap(
  weapons: readonly IWeapon[],
  selected: ISelectedUnitProjection,
): Record<string, number> {
  const { ammo, ammoState } = selected.state;
  return useMemo(
    () =>
      ammoState === undefined ? ammo : ammoFromWeapons(weapons, ammoState),
    [weapons, ammo, ammoState],
  );
}
