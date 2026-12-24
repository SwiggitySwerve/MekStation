/**
 * The record of a platoon or squad during battle: how many troopers are left,
 * as figures, what cuts a platoon's losses, and for a squad each trooper's
 * armor.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { trooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';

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

/** Green above half strength, amber down to a quarter, red below that. */
function strengthTone(surviving: number, starting: number): string {
  if (surviving > starting / 2) return 'bg-emerald-400';
  return surviving >= starting / 4 ? 'bg-amber-400' : 'bg-red-500';
}

/** One row per trooper: armor pips and count, or a dead mark. */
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
            className={`flex items-center gap-2 rounded border px-2 py-1 text-xs ${
              trooper.alive
                ? 'border-emerald-500/50'
                : 'border-red-500 bg-red-950/60'
            }`}
          >
            <span className="w-20 shrink-0">Trooper {index + 1}</span>
            <span aria-hidden="true" className="flex flex-1 flex-wrap gap-0.5">
              {Array.from({ length: max }, (_, pip) => (
                <span
                  key={pip}
                  className={`size-2 rounded-full ${
                    trooper.alive && pip < trooper.armorRemaining
                      ? 'bg-cyan-400'
                      : 'border border-red-500'
                  }`}
                />
              ))}
            </span>
            {trooper.alive ? (
              <span className="font-mono">
                {trooper.armorRemaining} / {max}
              </span>
            ) : (
              <span className="font-bold text-red-400">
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
  const { surviving, starting } = strength;
  const tone = strengthTone(surviving, starting);
  return (
    <div data-testid="small-unit-status">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold">Troopers</span>
        <span
          className="font-mono text-lg font-bold"
          data-testid="small-unit-count"
        >
          {surviving} / {starting}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${surviving} of ${starting} troopers surviving`}
        className="mt-1 flex flex-wrap gap-1"
      >
        {Array.from({ length: starting }, (_, figure) => (
          <span
            key={figure}
            className={`h-4 w-2 rounded-t-full ${
              figure < surviving ? tone : 'border border-red-500 bg-red-950'
            }`}
          />
        ))}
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
