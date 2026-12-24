/**
 * Fly a strafing run: choose the hexes and the weapons. Whom it hits, every
 * target number and every refusal come from the engine's `planStrafe`, the
 * same declaration the order makes.
 */
import React, { useMemo, useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IHexCoordinate } from '@/types/gameplay';

import {
  Button,
  Checkbox,
  Dialog,
  Notice,
  Select,
  Stepper,
} from '@/components/ui';
import {
  planStrafe,
  unitsSeenInRun,
} from '@/engine/InteractiveSession.strafing';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { runsOf } from '@/utils/gameplay/aerospace/strafing';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { MapMenuOrders } from './compactBattle/MapMenu';

type Battle = Parameters<typeof unitsSeenInRun>[0];

/** The runs that find someone, the one with the most foes and fewest hexes first. */
function worthwhileRuns(
  battle: Battle,
): readonly (readonly IHexCoordinate[])[] {
  const { units } = battle.session.currentState;
  const attacker = units[battle.attackerId];
  if (!attacker) return [];
  const runs = runsOf(attacker);
  const seen = new Map(
    runs
      .filter((hexes) => hexes.length === 1)
      .flat()
      .map((hex) => [coordToKey(hex), unitsSeenInRun(battle, hex)]),
  );
  const below = (hex: IHexCoordinate) => seen.get(coordToKey(hex)) ?? [];
  const gain = (hexes: readonly IHexCoordinate[]) =>
    hexes
      .flatMap(below)
      .reduce((sum, { side }) => sum + (side === attacker.side ? -1 : 1), 0);
  return runs
    .filter((hexes) => hexes.some((hex) => below(hex).length > 0))
    .map((hexes) => ({ hexes, gain: gain(hexes) }))
    .sort((a, b) => b.gain - a.gain || a.hexes.length - b.hexes.length)
    .map(({ hexes }) => hexes);
}

function StrafeDialog({
  battle,
  runs,
  onClose,
}: {
  readonly battle: Battle;
  readonly runs: readonly (readonly IHexCoordinate[])[];
  readonly onClose: () => void;
}): React.ReactElement {
  const { session, attackerId } = battle;
  const weaponsOf = useGameplaySelector((state) => state.hexAttackWeapons);
  const commit = useGameplaySelector((state) => state.commitStrafe);
  const [hexes, setHexes] = useState(runs[0] ?? []);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());

  const weapons = weaponsOf(attackerId);
  const plan = (weaponIds: readonly string[]) =>
    planStrafe({
      ...battle,
      hexes,
      weaponIds,
      weaponsByUnit: new Map([[attackerId, weapons]]),
    });
  const rows = weapons.map((weapon) => ({ weapon, alone: plan([weapon.id]) }));
  const chosen = rows.filter(
    ({ weapon, alone }) => alone.ok && !left.has(weapon.id),
  );
  const weaponIds = chosen.map(({ weapon }) => weapon.id);
  const planned = plan(weaponIds);
  const heat = chosen.reduce((sum, { weapon }) => sum + weapon.heat, 0);

  const { units } = session.currentState;
  const own = units[attackerId];
  const aptitude = hasGunneryAptitude(own?.abilities);
  const nameOf = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? 'Unknown Unit';
  const [first] = hexes;
  const starts = new Map(
    runs.flatMap(([hex]) => (hex ? [[coordToKey(hex), hex] as const] : [])),
  );
  const sameStart = runs.filter(
    ([hex]) => hex && first && coordToKey(hex) === coordToKey(first),
  );
  const lengths = sameStart.map((run) => run.length);

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Strafe"
      subtitle={nameOf(attackerId)}
      data-testid="strafe-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            data-testid="strafe-fire"
            disabled={!planned.ok}
            onClick={() => {
              commit({ attackerId, hexes, weaponIds });
              onClose();
            }}
          >
            Strafe
          </Button>
        </>
      }
    >
      <div className="flex max-h-[55dvh] flex-col gap-3 overflow-y-auto">
        <div className="flex flex-wrap items-end gap-4">
          <Select
            label="First Hex"
            value={first ? coordToKey(first) : ''}
            options={Array.from(starts, ([value, { q, r }]) => ({
              value,
              label: `${q}, ${r}`,
            }))}
            onChange={({ target }) => {
              const next = runs.find(
                ([hex]) => hex && coordToKey(hex) === target.value,
              );
              if (next) setHexes(next);
            }}
          />
          <div className="flex flex-col gap-1">
            <span
              aria-hidden="true"
              className="text-text-theme-secondary text-sm"
            >
              Hexes
            </span>
            <Stepper
              label="Hexes"
              className="w-36"
              value={hexes.length}
              min={Math.min(...lengths)}
              max={Math.max(...lengths)}
              onChange={(length) => {
                const next = sameStart.find((run) => run.length === length);
                if (next) setHexes(next);
              }}
            />
          </div>
        </div>
        {planned.ok ? (
          <ul aria-label="Units in the Run" className="flex flex-col gap-1">
            {planned.shots.map(({ targetId, toHitNumber }) => (
              <li
                key={targetId}
                className="flex flex-wrap justify-between gap-x-3 text-sm"
              >
                <span className="text-text-theme-primary font-medium">
                  {nameOf(targetId)}
                  {units[targetId]?.side === own?.side && (
                    <span className="text-red-400"> (Friend)</span>
                  )}
                </span>
                <span className="text-text-theme-secondary">
                  {toHitNumber > 12
                    ? 'Cannot be hit'
                    : `To hit ${Math.max(2, toHitNumber)}+ (${getTwoD6HitProbability(toHitNumber, aptitude)}%)`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Notice>{planned.reason}.</Notice>
        )}
        <div className="flex flex-col gap-2">
          {rows.map(({ weapon, alone }) => (
            <Checkbox
              key={weapon.id}
              label={weapon.name}
              disabled={!alone.ok}
              checked={weaponIds.includes(weapon.id)}
              onChange={(checked) => {
                const next = new Set(left);
                if (checked) next.delete(weapon.id);
                else next.add(weapon.id);
                setLeft(next);
              }}
              description={alone.ok ? `Heat ${weapon.heat}` : alone.reason}
            />
          ))}
        </div>
        <p className="text-text-theme-secondary text-xs">
          Heat {heat}. Each weapon fires at every unit in these hexes, friends
          too, and at nothing else this turn.
        </p>
      </div>
    </Dialog>
  );
}

/** The order's button, or its line in the orders menu; none without a run. */
export function StrafeOrder({
  context: { session, grid, attackerId },
  compact,
  disabled,
}: {
  readonly context: IAttackComposerContext;
  readonly compact: boolean;
  readonly disabled: boolean;
}): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const battle = useMemo(
    () => session && grid && attackerId && { session, grid, attackerId },
    [session, grid, attackerId],
  );
  const runs = useMemo(() => (battle ? worthwhileRuns(battle) : []), [battle]);
  if (!battle || runs.length === 0) return null;
  return (
    <>
      {!compact ? (
        <Button type="button" disabled={disabled} onClick={() => setOpen(true)}>
          Strafe
        </Button>
      ) : (
        !disabled && (
          <MapMenuOrders
            items={[
              { id: 'strafe', label: 'Strafe', run: () => setOpen(true) },
            ]}
          />
        )
      )}
      {open && !disabled && (
        <StrafeDialog
          battle={battle}
          runs={runs}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
