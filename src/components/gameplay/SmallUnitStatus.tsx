/**
 * The record of a platoon or squad during battle: how many troopers are left,
 * what cuts a platoon's losses, and for a squad each trooper's armor.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { trooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';

import { RemainingPoints } from './RemainingPoints';

/** Whether the unit is a platoon or a squad in this battle, or neither. */
export function smallUnitKind(
  state: Pick<IUnitGameState, 'combatState'> | undefined,
): 'platoon' | 'squad' | undefined {
  return infantryKind({ combatStateKind: state?.combatState?.kind });
}

/** Troopers alive and troopers the unit began with, or undefined. */
export function smallUnitStrength(
  state: Pick<IUnitGameState, 'combatState'> | undefined,
): { readonly surviving: number; readonly starting: number } | undefined {
  const combat = state?.combatState;
  if (combat?.kind === 'platoon')
    return {
      surviving: combat.state.survivingTroopers,
      starting: combat.state.startingTroopers,
    };
  if (combat?.kind === 'squad')
    return {
      surviving: combat.state.troopers.filter(({ alive }) => alive).length,
      starting: combat.state.squadSize,
    };
  return undefined;
}

/**
 * A platoon's armor kit and the number its casualties are divided by; nothing
 * for a platoon with neither, or for any other unit.
 */
function PlatoonArmor({
  state,
}: {
  readonly state: IUnitGameState;
}): React.ReactElement | null {
  if (state.combatState?.kind !== 'platoon') return null;
  const { armorKit, damageDivisor } = state.combatState.state;
  const facts = [
    ...(armorKit !== InfantryArmorKit.NONE ? [`Armor Kit: ${armorKit}`] : []),
    ...(damageDivisor !== 1 ? [`Damage Divisor: ${damageDivisor}`] : []),
  ];
  if (facts.length === 0) return null;
  return (
    <p className="mt-2 text-xs" data-testid="small-unit-armor">
      {facts.join(' · ')}
    </p>
  );
}

/** One row per trooper: the armor left, or a dead mark. */
function TrooperRows({
  state,
  maxArmor,
  armorPerTrooper,
}: {
  readonly state: IUnitGameState;
  readonly maxArmor?: Readonly<Record<string, number>>;
  readonly armorPerTrooper?: number;
}): React.ReactElement | null {
  if (state.combatState?.kind !== 'squad') return null;
  return (
    <ul className="mt-2 space-y-1">
      {state.combatState.state.troopers.map((trooper, index) => {
        const max =
          armorPerTrooper ??
          maxArmor?.[trooperLocation(index)] ??
          trooper.armorRemaining;
        return (
          <li
            key={index}
            data-testid={`trooper-row-${index + 1}`}
            className={`rounded-tag flex items-center justify-between gap-2 border px-2 py-1 text-xs ${
              trooper.alive
                ? 'border-emerald-500/50'
                : 'text-tactical-danger border-red-500'
            }`}
          >
            <span>Trooper {index + 1}</span>
            {trooper.alive ? (
              <RemainingPoints current={trooper.armorRemaining} max={max} />
            ) : (
              <span className="font-semibold text-red-400">
                <AppIcon name="close" size="inline" /> Dead
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Surviving of starting troopers; nothing for any other unit. */
export function SmallUnitStatus({
  state,
  maxArmor,
  armorPerTrooper,
}: {
  readonly state: IUnitGameState;
  readonly maxArmor?: Readonly<Record<string, number>>;
  readonly armorPerTrooper?: number;
}): React.ReactElement | null {
  const strength = smallUnitStrength(state);
  if (!strength) return null;
  return (
    <div data-testid="small-unit-status">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold">Troopers</span>
        <span
          className="text-card font-semibold"
          data-testid="small-unit-count"
        >
          <RemainingPoints
            current={strength.surviving}
            max={strength.starting}
          />
        </span>
      </div>
      <PlatoonArmor state={state} />
      <TrooperRows
        state={state}
        maxArmor={maxArmor}
        armorPerTrooper={armorPerTrooper}
      />
    </div>
  );
}
