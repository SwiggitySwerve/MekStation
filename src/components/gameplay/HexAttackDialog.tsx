/**
 * Pick the woods or the building of a clicked hex as the selected unit's
 * target. Every weapon, its target number and why it cannot fire come from
 * the engine's `previewHexAttack`, the same check the order goes through.
 */
import React, { useCallback, useState } from 'react';

import type {
  HexTargetKind,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';
import type { IBuildingStrike } from '@/utils/gameplay/buildingStrike';

import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Dialog } from '@/components/ui/Dialog';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { declaredWeaponIdsForTurn } from '@/utils/gameplay/attackLegality';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { hexTargetKinds } from '@/utils/gameplay/hexTarget';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { REASON_COPY } from './PhysicalAttackPanel.helpers';

const KIND_LABEL: Record<HexTargetKind, string> = {
  woods: 'Woods',
  building: 'Building',
  ignite: 'Set on Fire',
};

/** What the title and the button say. */
const ORDER_LABEL: Record<HexTargetKind, { title: string; fire: string }> = {
  woods: { title: 'Shoot at Woods', fire: 'Fire at Woods' },
  building: { title: 'Shoot at Building', fire: 'Fire at Building' },
  ignite: { title: 'Set Hex on Fire', fire: 'Set on Fire' },
};

/** What a strike does, or why the 'Mech cannot make it. */
function strikeText({ damage, extraDice, reasons }: IBuildingStrike): string {
  if (reasons.length)
    return reasons.map((reason) => REASON_COPY[reason]).join('; ');
  return `Always hits · Damage ${damage}${extraDice ? ` + ${extraDice}D6` : ''}`;
}

interface IHexAttackDialogProps {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly onClose: () => void;
}

function HexAttackDialog({
  session,
  grid,
  attackerId,
  hex,
  onClose,
}: IHexAttackDialogProps): React.ReactElement | null {
  const weaponsOf = useGameplaySelector((state) => state.hexAttackWeapons);
  const tonnageOf = useGameplaySelector((state) => state.hexAttackTonnage);
  const commit = useGameplaySelector((state) => state.commitHexAttack);
  const kinds = hexTargetKinds(
    grid.hexes.get(coordToKey(hex)),
    session.config.optionalRules,
  );
  const [chosenKind, setChosenKind] = useState<HexTargetKind | null>(null);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [chosenStrike, setChosenStrike] = useState<string | null>(null);
  const kind = chosenKind ?? kinds[0];
  if (!kind) return null;

  const unitWeapons = weaponsOf(attackerId);
  const preview = previewHexAttack({
    session,
    grid,
    attackerId,
    hex,
    targetKind: kind,
    unitWeapons,
    chosenWeaponIds: unitWeapons
      .map(({ id }) => id)
      .filter((id) => !left.has(id)),
    tonnage: tonnageOf(attackerId),
  });
  const strike = preview.strikes.find(
    ({ id, reasons }) => id === chosenStrike && !reasons.length,
  );
  const aptitude = hasGunneryAptitude(
    session.currentState.units[attackerId]?.abilities,
  );
  const weaponIds = preview.weapons
    .filter((weapon) => weapon.shot && !left.has(weapon.weaponId))
    .map((weapon) => weapon.weaponId);
  // Weapons this order leaves over may still fire at another target, unless a
  // strike needs its limb.
  const mayKeepFiring =
    weaponIds.length > 0 &&
    !strike &&
    unitWeapons.some(
      ({ id }) =>
        !weaponIds.includes(id) &&
        !declaredWeaponIdsForTurn(session, attackerId).includes(id),
    );
  const fire = (keepsFiring?: true) => {
    commit({
      attackerId,
      hex,
      targetKind: kind,
      weaponIds: strike ? [...weaponIds, strike.id] : weaponIds,
      ...(keepsFiring && { keepsFiring }),
    });
    onClose();
  };
  const heat = preview.weapons
    .filter((weapon) => weaponIds.includes(weapon.weaponId))
    .reduce((sum, weapon) => sum + (weapon.shot?.heat ?? 0), 0);

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={ORDER_LABEL[kind].title}
      subtitle={`Hex ${hex.q},${hex.r} · Range ${preview.range}`}
      data-testid="hex-attack-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {mayKeepFiring && (
            <Button variant="secondary" onClick={() => fire(true)}>
              Fire and Keep Shooting
            </Button>
          )}
          <Button
            variant="primary"
            data-testid="hex-attack-fire"
            disabled={!weaponIds.length && !strike}
            onClick={() => fire()}
          >
            {strike && !weaponIds.length
              ? 'Strike Building'
              : ORDER_LABEL[kind].fire}
          </Button>
        </>
      }
    >
      <div className="flex max-h-[55dvh] flex-col gap-2 overflow-y-auto">
        {kinds.length > 1 && (
          <div className="flex gap-2">
            {kinds.map((each) => (
              <Button
                key={each}
                aria-pressed={each === kind}
                variant={each === kind ? 'primary' : 'secondary'}
                onClick={() => setChosenKind(each)}
              >
                {KIND_LABEL[each]}
              </Button>
            ))}
          </div>
        )}
        {preview.blocked ? (
          <p role="status" className="text-text-theme-primary text-sm">
            {preview.blocked}
          </p>
        ) : (
          preview.weapons.map(
            ({ weaponId, weaponName, shot, blocked, ignition }) => {
              const number = shot?.toHitNumber ?? 0;
              return (
                <Checkbox
                  key={weaponId}
                  label={weaponName}
                  disabled={!shot}
                  checked={weaponIds.includes(weaponId)}
                  onChange={(checked) => {
                    const next = new Set(left);
                    if (checked) next.delete(weaponId);
                    else next.add(weaponId);
                    setLeft(next);
                  }}
                  description={
                    shot
                      ? [
                          number <= 2
                            ? 'Always hits'
                            : `To hit ${number}+ (${getTwoD6HitProbability(number, aptitude)}%)`,
                          ...(ignition === undefined
                            ? []
                            : [
                                ignition <= 2
                                  ? 'A hit lights it'
                                  : `A hit lights it on ${ignition}+`,
                              ]),
                          `Heat ${shot.heat}`,
                          ...(shot.modifiers ?? [])
                            .filter((modifier) => modifier.value !== 0)
                            .map(
                              ({ name, value }) =>
                                `${name} ${value > 0 ? '+' : ''}${value}`,
                            ),
                        ].join(' · ')
                      : blocked
                  }
                />
              );
            },
          )
        )}
        {preview.strikes.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="border-border-theme text-text-theme-primary mb-2 w-full border-t pt-3 text-sm font-semibold">
              Strike in the Melee Phase
            </legend>
            {preview.strikes.map((each) => (
              <Checkbox
                key={each.id}
                label={each.name}
                disabled={each.reasons.length > 0}
                checked={each === strike}
                onChange={(checked) =>
                  setChosenStrike(checked ? each.id : null)
                }
                description={strikeText(each)}
              />
            ))}
          </fieldset>
        )}
        <p className="text-text-theme-secondary text-xs">
          {weaponIds.length || strike
            ? mayKeepFiring
              ? `Heat ${heat}. ${ORDER_LABEL[kind].fire} ends this unit's fire. Keep Shooting lets its other weapons fire at a second target, at +1 or more.`
              : `Heat ${heat}. This unit fires at nothing else this turn.`
            : 'No weapon chosen.'}
          {strike && ' The strike is its only melee attack.'}
        </p>
      </div>
    </Dialog>
  );
}

/**
 * Open the dialog when the player, ordering `attackerId`, clicks a hex with
 * woods or a building. The screen's own hex click still runs.
 */
export function useHexAttackPick(input: {
  readonly session: IGameSession;
  readonly grid: IHexGrid | undefined;
  /** The unit taking weapon orders now, or null. */
  readonly attackerId: string | null;
  readonly onHexClick: ((hex: IHexCoordinate) => void) | undefined;
}): {
  readonly onHexClick: ((hex: IHexCoordinate) => void) | undefined;
  readonly dialog: React.ReactNode;
} {
  const { session, grid, attackerId, onHexClick } = input;
  const { optionalRules } = session.config;
  const scope = `${session.id}:${session.currentState.turn}:${attackerId}`;
  const [picked, setPicked] = useState<{
    readonly scope: string;
    readonly hex: IHexCoordinate;
  } | null>(null);
  const click = useCallback(
    (hex: IHexCoordinate) => {
      onHexClick?.(hex);
      if (
        attackerId &&
        hexTargetKinds(grid?.hexes.get(coordToKey(hex)), optionalRules).length
      )
        setPicked({ scope, hex });
    },
    [onHexClick, attackerId, grid, scope, optionalRules],
  );
  return {
    onHexClick: onHexClick && click,
    dialog:
      picked && picked.scope === scope && attackerId && grid ? (
        <HexAttackDialog
          key={coordToKey(picked.hex)}
          session={session}
          grid={grid}
          attackerId={attackerId}
          hex={picked.hex}
          onClose={() => setPicked(null)}
        />
      ) : null,
  };
}
