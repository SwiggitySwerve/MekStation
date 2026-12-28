import React, { useMemo } from 'react';

import type {
  IAttackPlan,
  IPlannedMovement,
} from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { Facing, MovementHeatProfile } from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { AppIcon } from '@/components/ui/AppIcon';
import { Disclosure } from '@/components/ui/Disclosure';
import { MovementType } from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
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
  readonly attackPlan: IAttackPlan;
  readonly className: string;
  readonly onIntentChange?: (intent: PhysicalAttackIntent | null) => void;
  readonly selected: ISelectedUnitProjection;
  readonly weapons: readonly IWeapon[];
}

export function PhysicalAttackPlanningSection({
  attackPlan,
  className,
  onIntentChange,
  selected,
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
      <PhysicalAttackPanel onIntentChange={onIntentChange} />
      {weapons.length > 0 && (
        <Disclosure
          title={
            <span className="flex items-center gap-2" title="Weapons (Locked)">
              <AppIcon name="lock" size="inline" />
              <AppIcon name="weapon" size="inline" />
              <span className="sr-only">Weapons (Locked)</span>
            </span>
          }
          className="border-border-theme-subtle border-t"
        >
          <div aria-disabled="true" inert data-testid="weapon-list-locked">
            <WeaponSelector
              weapons={weapons}
              selectedWeaponIds={attackPlan.selectedWeapons}
              ammo={ammoMap}
              onToggle={() => undefined}
            />
          </div>
        </Disclosure>
      )}
    </section>
  );
}

function useAmmoMap(
  weapons: readonly IWeapon[],
  selected: ISelectedUnitProjection,
): Record<string, number> {
  const { ammo } = selected.state;
  const ammoState = usableAmmo(selected.state);
  return useMemo(
    () =>
      ammoState === undefined ? ammo : ammoFromWeapons(weapons, ammoState),
    [weapons, ammo, ammoState],
  );
}
