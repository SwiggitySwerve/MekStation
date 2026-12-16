import React, { useMemo } from 'react';

import type {
  IAttackPlan,
  IPlannedMovement,
} from '@/stores/useGameplayStore.combatFlowTypes';
import type { ISelectedUnitProjection } from '@/stores/useGameplayStore.selectors';
import type {
  Facing,
  IGameEvent,
  IAttackerState,
  ITargetState,
  MovementHeatProfile,
  RangeBracket,
  WeaponFireMode,
} from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';
import type {
  IForecastInput,
  IToHitForecastOptions,
} from '@/utils/gameplay/toHit/forecast';

import { GameEventType, LockState, MovementType } from '@/types/gameplay';
import { ammoFromWeapons } from '@/utils/gameplay/ammoTracking/weapons';

import {
  AttackerLockedBanner,
  WaitingForOpponentBanner,
  ZeroAmmoBlockMessage,
} from './CombatPlanningPanel.banners';
import { CommitMoveButton } from './CommitMoveButton';
import { FacingPicker } from './FacingPicker';
import {
  PhysicalAttackPanel,
  type PhysicalAttackIntent,
} from './PhysicalAttackPanel';
import { ToHitForecastModal } from './ToHitForecastModal';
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

interface WeaponAttackPlanningSectionProps {
  readonly className: string;
  readonly selected: ISelectedUnitProjection;
  readonly attackPlan: IAttackPlan;
  readonly weapons: readonly IWeapon[];
  readonly selectedWeaponModes: Readonly<Record<string, WeaponFireMode>>;
  readonly rangeToTarget: number;
  readonly combatProjectionRangeBracket?: RangeBracket | null;
  readonly attackerState: IAttackerState | null;
  readonly targetState: ITargetState | null;
  readonly forecastWeapons: readonly IForecastInput[];
  readonly forecastOptions?: IToHitForecastOptions;
  readonly forecastOpen: boolean;
  readonly events: readonly IGameEvent[];
  readonly previewEnabled: boolean;
  readonly onTogglePreview: (enabled: boolean) => void;
  readonly onToggleWeapon: (weaponId: string) => void;
  readonly onModeChange: (weaponId: string, mode: WeaponFireMode) => void;
  readonly onOpenForecast: () => void;
  readonly onConfirmFire: () => void;
  readonly onCloseForecast: () => void;
  readonly weaponModeError?: string | null;
}

export function WeaponAttackPlanningSection({
  className,
  selected,
  attackPlan,
  weapons,
  selectedWeaponModes,
  rangeToTarget,
  combatProjectionRangeBracket,
  attackerState,
  targetState,
  forecastWeapons,
  forecastOptions,
  forecastOpen,
  events,
  previewEnabled,
  onTogglePreview,
  onToggleWeapon,
  onModeChange,
  onOpenForecast,
  onConfirmFire,
  onCloseForecast,
  weaponModeError,
}: WeaponAttackPlanningSectionProps): React.ReactElement {
  const ammoMap = useAmmoMap(weapons, selected);
  const hasZeroAmmoSelected = attackPlan.selectedWeapons.some(
    (weaponId) => ammoMap[weaponId] === 0,
  );
  const attackerLocked = selected.state.lockState === LockState.Locked;
  const waitingForOpponent = isWaitingForOpponent(
    selected,
    attackerLocked,
    events,
  );
  const forecastReady =
    attackPlan.targetUnitId !== null &&
    attackPlan.selectedWeapons.length > 0 &&
    attackerState !== null &&
    targetState !== null &&
    !hasZeroAmmoSelected &&
    !attackerLocked;

  return (
    <section
      className={`bg-surface-base border-border-theme-subtle flex flex-col gap-3 border-t p-3 ${className}`}
      aria-label="Attack planning"
      data-testid="combat-planning-panel-attack"
      data-attacker-locked={attackerLocked}
      data-combat-projection-range={rangeToTarget}
      data-combat-projection-range-bracket={combatProjectionRangeBracket}
    >
      {waitingForOpponent && <WaitingForOpponentBanner />}
      {attackerLocked && !waitingForOpponent && <AttackerLockedBanner />}
      <fieldset
        disabled={attackerLocked}
        className={`flex flex-col gap-3 border-0 p-0 ${
          attackerLocked ? 'pointer-events-none opacity-60' : ''
        }`}
        data-testid="combat-planning-fieldset"
      >
        <WeaponSelector
          weapons={weapons}
          rangeToTarget={rangeToTarget}
          activeRangeBracket={combatProjectionRangeBracket ?? null}
          forecastOptions={forecastOptions}
          selectedWeaponIds={attackPlan.selectedWeapons}
          weaponModesByWeaponId={selectedWeaponModes}
          weaponModeError={weaponModeError}
          ammo={ammoMap}
          onToggle={onToggleWeapon}
          onModeChange={onModeChange}
          attacker={attackerState}
          target={targetState}
          previewEnabled={previewEnabled}
          onTogglePreview={onTogglePreview}
        />
        <button
          type="button"
          onClick={onOpenForecast}
          disabled={!forecastReady}
          className={`min-h-[44px] rounded px-4 py-2 font-medium transition-colors focus:ring-2 focus:ring-offset-2 focus:outline-none ${
            forecastReady
              ? 'bg-accent text-on-accent hover:bg-accent-hover focus:ring-accent cursor-pointer'
              : 'bg-surface-raised text-text-theme-muted cursor-not-allowed'
          }`}
          data-testid="preview-forecast-button"
        >
          Preview Forecast
        </button>
        {hasZeroAmmoSelected && <ZeroAmmoBlockMessage />}
      </fieldset>
      {attackerState && targetState && !attackerLocked && (
        <ToHitForecastModal
          open={forecastOpen}
          attacker={attackerState}
          target={targetState}
          range={rangeToTarget}
          weapons={forecastWeapons}
          forecastOptions={forecastOptions}
          previewEnabled={previewEnabled}
          attackerWeapons={weapons}
          ammo={ammoMap}
          onConfirm={onConfirmFire}
          onClose={onCloseForecast}
        />
      )}
    </section>
  );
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

function isWaitingForOpponent(
  selected: ISelectedUnitProjection,
  attackerLocked: boolean,
  events: readonly IGameEvent[],
): boolean {
  const lastRevealIndex = events.findLastIndex(
    (event) => event.type === GameEventType.AttacksRevealed,
  );
  const lastPlayerLockIndex = events.findLastIndex(
    (event) =>
      event.type === GameEventType.AttackLocked &&
      event.actorId === selected.unit.id,
  );
  return attackerLocked && lastPlayerLockIndex > lastRevealIndex;
}
