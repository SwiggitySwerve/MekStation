/**
 * Pick the woods, the ice or the building of a clicked hex, or the hex itself for
 * artillery, as the selected unit's target. Every weapon, its target number and why it cannot fire come from
 * the engine's `previewHexAttack`, the same check the order goes through.
 */
import React, { useCallback, useState } from 'react';

import type {
  ArtilleryRound,
  HexTargetKind,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';
import type { IBuildingStrike } from '@/utils/gameplay/buildingStrike';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { mayOrderArtillery } from '@/utils/gameplay/artillery/artillerySupport';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { unitsInBlast } from '@/utils/gameplay/artillery/blastDamage';
import { flakAt, flakTargets } from '@/utils/gameplay/artillery/flak';
import { HOMING_RADIUS } from '@/utils/gameplay/artillery/homing';
import {
  blastOfShot,
  hasHomingRounds,
  isHarmless,
  specialRoundsAboard,
} from '@/utils/gameplay/artillery/rounds';
import { declaredWeaponIdsForTurn } from '@/utils/gameplay/attackLegality';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';
import { mayDropMicroBomb } from '@/utils/gameplay/battlearmor/microBombs';
import { unitsUnderMicroBomb } from '@/utils/gameplay/bombAttack';
import { isProtectedInfantry } from '@/utils/gameplay/buildingShelter';
import {
  ARTILLERY_ONLY_AT_HEX,
  BOMB_RACK_ONLY_BELOW,
  NOT_A_BOMB_RACK,
  NOT_ARTILLERY,
  previewHexAttack,
  type IHexAttackPreview,
  type IHexWeaponOption,
} from '@/utils/gameplay/hexAttack';
import { coordToKey, hexDistance, hexEquals } from '@/utils/gameplay/hexMath';
import { hexTargetKinds } from '@/utils/gameplay/hexTarget';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import { BattleCheck } from './compactBattle/BattleFields';
import { BattleOrderDialog } from './compactBattle/BattleOrderDialog';
import { BattleAction } from './compactBattle/BattleWindow';
import { REASON_COPY } from './PhysicalAttackPanel.helpers';

const KIND_LABEL: Record<HexTargetKind, string> = {
  woods: 'Woods',
  ice: 'Ice',
  building: 'Building',
  artillery: 'Hex',
  'micro-bomb': 'Bomb',
  ignite: 'Set on Fire',
};

type RoundChoice = 'standard' | 'homing' | ArtilleryRound;
const ROUND_LABEL: Record<RoundChoice, string> = {
  standard: 'Standard',
  homing: 'Homing',
  fascam: 'FASCAM Mines',
  smoke: 'Smoke',
  cluster: 'Cluster',
  flechette: 'Flechette',
};

/** The answer that names no unit. */
const NEAREST = '';
/** The answer to burst on the ground, not at a unit in the air. */
const GROUND = '';

/** What the title and the button say. */
const ORDER_LABEL: Record<HexTargetKind, { title: string; fire: string }> = {
  woods: { title: 'Shoot at Woods', fire: 'Fire at Woods' },
  ice: { title: 'Shoot at Ice', fire: 'Fire at Ice' },
  building: { title: 'Shoot at Building', fire: 'Fire at Building' },
  ignite: { title: 'Set Hex on Fire', fire: 'Set on Fire' },
  artillery: { title: 'Shoot at Hex', fire: 'Fire at Hex' },
  'micro-bomb': { title: 'Drop Bomb', fire: 'Drop Bomb' },
};

/** What of the hex this unit may aim at; artillery and bombs come first. */
function targetKinds(
  session: IGameSession,
  attackerId: string,
  weapons: Parameters<typeof mayOrderArtillery>[2],
  grid: IHexGrid | undefined,
  hex: IHexCoordinate,
): readonly HexTargetKind[] {
  const tile = grid?.hexes.get(coordToKey(hex));
  if (!tile) return [];
  // Nothing else reaches the hex a squad with a bomb is in.
  if (mayDropMicroBomb(session.currentState.units[attackerId], weapons, hex))
    return ['micro-bomb'];
  return [
    ...(mayOrderArtillery(session, attackerId, weapons)
      ? ['artillery' as const]
      : []),
    ...hexTargetKinds(tile, session.config.optionalRules),
  ];
}

/**
 * One of a few answers. The chosen one has an outline and a tick, never the
 * fill: only the button that fires is filled.
 */
function Choices<T extends string>({
  label,
  options,
  chosen,
  onChoose,
}: {
  readonly label: string;
  readonly options: readonly (readonly [value: T, text: string])[];
  readonly chosen: T;
  readonly onChoose: (value: T) => void;
}): React.ReactElement {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([value, text]) => (
        <button
          type="button"
          key={value}
          aria-pressed={value === chosen}
          className="flex min-h-11 items-center gap-1 px-2"
          onClick={() => onChoose(value)}
        >
          {value === chosen && <AppIcon name="check" size="inline" />}
          {text}
        </button>
      ))}
    </div>
  );
}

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

export function HexAttackDialog({
  session,
  grid,
  attackerId,
  hex,
  onClose,
}: IHexAttackDialogProps): React.ReactElement | null {
  const weaponsOf = useGameplaySelector((state) => state.hexAttackWeapons);
  const tonnageOf = useGameplaySelector((state) => state.hexAttackTonnage);
  const commit = useGameplaySelector((state) => state.commitHexAttack);
  const unitWeapons = weaponsOf(attackerId);
  const kinds = targetKinds(session, attackerId, unitWeapons, grid, hex);
  const [chosenKind, setChosenKind] = useState<HexTargetKind | null>(null);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [chosenRound, setChosenRound] = useState<RoundChoice>('standard');
  const [chosenMark, setChosenMark] = useState(NEAREST);
  const [chosenFlyer, setChosenFlyer] = useState<string | null>(null);
  const [chosenStrike, setChosenStrike] = useState<string | null>(null);
  const kind = chosenKind ?? kinds[0];
  if (!kind) return null;
  const bins = usableAmmo(session.currentState.units[attackerId]);
  const rounds: readonly RoundChoice[] =
    kind === 'artillery'
      ? [
          'standard',
          ...(hasHomingRounds(bins) ? ['homing' as const] : []),
          ...specialRoundsAboard(bins),
        ]
      : [];
  const fired = rounds.includes(chosenRound) ? chosenRound : 'standard';
  const homing = fired === 'homing';
  const round = fired === 'homing' || fired === 'standard' ? undefined : fired;
  const flyers =
    kind === 'artillery' && fired === 'standard'
      ? enemiesOverhead(session, grid, hex, attackerId)
      : [];
  // A unit in the air is the likelier target than the ground below it.
  const flakTargetId =
    chosenFlyer === GROUND
      ? undefined
      : (flyers.find(([id]) => id === chosenFlyer) ?? flyers[0])?.[0];
  const marks = homing ? enemiesNear(session, grid, hex, attackerId) : [];

  const preview = previewHexAttack({
    session,
    grid,
    attackerId,
    hex,
    targetKind: kind,
    ...(homing && { homing }),
    ...(round && { round }),
    ...(flakTargetId && { flakTargetId }),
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
  const struck =
    kind === 'micro-bomb'
      ? unitsBombed(session, grid, hex, attackerId, weaponIds)
      : kind === 'artillery' &&
          !homing &&
          round !== 'flechette' &&
          !(round && isHarmless(round))
        ? unitsStruck(session, grid, hex, preview, weaponIds, flakTargetId)
        : [];
  const indirect = preview.weapons.some(
    ({ shot }) => shot?.landsTurn !== undefined,
  );
  const side = session.currentState.units[attackerId]?.side;
  // Weapons this order leaves over may still fire at another target, unless a
  // strike needs its limb.
  const mayKeepFiring =
    kind !== 'artillery' &&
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
      ...(homing && { homing }),
      ...(round && { round }),
      ...(homing && chosenMark !== NEAREST && { homingTargetId: chosenMark }),
      ...(flakTargetId && { flakTargetId }),
      ...(keepsFiring && { keepsFiring }),
    });
    onClose();
  };
  const heat = preview.weapons
    .filter((weapon) => weaponIds.includes(weapon.weaponId))
    .reduce((sum, weapon) => sum + (weapon.shot?.heat ?? 0), 0);

  return (
    <BattleOrderDialog
      icon="aim"
      onClose={onClose}
      title={ORDER_LABEL[kind].title}
      subtitle={`Hex ${hex.q},${hex.r} · Range ${preview.range}`}
      data-testid="hex-attack-dialog"
      footer={
        <>
          {mayKeepFiring && (
            <BattleAction
              icon="burst"
              label="Fire and Keep Shooting"
              onClick={() => fire(true)}
            />
          )}
          <BattleAction
            icon="cannon"
            tone="primary"
            label={
              strike && !weaponIds.length
                ? 'Strike Building'
                : ORDER_LABEL[kind].fire
            }
            data-testid="hex-attack-fire"
            disabled={!weaponIds.length && !strike}
            onClick={() => fire()}
          />
        </>
      }
    >
      <div className="flex flex-col gap-1">
        {kind === 'building' &&
          hidesInfantry(session, grid, hex, attackerId) && (
            <p role="note" className="text-text-theme-primary text-sm">
              {INFANTRY_PROTECTED}
            </p>
          )}
        {kinds.length > 1 && (
          <Choices
            label="Target"
            options={kinds.map((each) => [each, KIND_LABEL[each]] as const)}
            chosen={kind}
            onChoose={setChosenKind}
          />
        )}
        {rounds.length > 1 && (
          <Choices
            label="Rounds"
            options={rounds.map((each) => [each, ROUND_LABEL[each]] as const)}
            chosen={fired}
            onChoose={setChosenRound}
          />
        )}
        {flyers.length > 0 && (
          <Choices
            label="Aim At"
            options={[...flyers, [GROUND, 'The Ground']]}
            chosen={flakTargetId ?? GROUND}
            onChoose={setChosenFlyer}
          />
        )}
        {marks.length > 1 && (
          <>
            <p className="text-text-theme-primary text-sm">
              If TAG Marks Several Units, Follow
            </p>
            <Choices
              label="Unit to Follow"
              options={[[NEAREST, 'Nearest to This Hex'], ...marks]}
              chosen={chosenMark}
              onChoose={setChosenMark}
            />
          </>
        )}
        {preview.blocked ? (
          <p role="status" className="text-text-theme-primary text-sm">
            {preview.blocked}
          </p>
        ) : (
          preview.weapons
            .filter(offered)
            .map(({ weaponId, weaponName, shot, blocked, ignition }) => {
              const number = shot?.toHitNumber ?? 0;
              return (
                <BattleCheck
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
                          ...(shot.landsTurn
                            ? [`Lands in round ${shot.landsTurn}`]
                            : []),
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
            })
        )}
        {struck.length > 0 && (
          <ul
            aria-label="Units in the Blast"
            data-testid="artillery-blast"
            className="text-text-theme-primary flex flex-col gap-1 text-sm"
          >
            {indirect && (
              <li className="text-tactical-text-strong">If They Stay There</li>
            )}
            {struck.map(({ unitId, damage }) => (
              <li key={unitId} className="flex justify-between gap-3">
                <span>
                  {session.units.find(({ id }) => id === unitId)?.name ??
                    unitId}
                  {session.currentState.units[unitId]?.side === side &&
                    ' (Your Side)'}
                </span>
                <span>Damage {damage}</span>
              </li>
            ))}
          </ul>
        )}
        {preview.strikes.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="border-edge-box text-text-theme-primary mb-2 w-full border-t pt-3 text-sm font-semibold">
              Strike in the Melee Phase
            </legend>
            {preview.strikes.map((each) => (
              <BattleCheck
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
        <p className="text-tactical-text-strong text-xs">
          {weaponIds.length || strike
            ? kind === 'artillery'
              ? `Heat ${heat}. ${homing ? homingHint(indirect) : round === 'flechette' ? FLECHETTE_HINT : round && isHarmless(round) ? harmlessHint(round, indirect) : indirect ? 'The shell lands after everyone has moved and hits whoever is there then.' : flakTargetId ? 'The shell bursts in the air and hits only units that fly at that height.' : 'A miss lands nearby.'} The other weapons may still fire.`
              : mayKeepFiring
                ? `Heat ${heat}. ${ORDER_LABEL[kind].fire} ends this unit's fire. Keep Shooting lets its other weapons fire at a second target, at +1 or more.`
                : `Heat ${heat}. This unit fires at nothing else this round.`
            : 'No weapon chosen.'}
          {strike && ' The strike is its only melee attack.'}
        </p>
      </div>
    </BattleOrderDialog>
  );
}

function homingHint(indirect: boolean): string {
  return `The shell hits an enemy unit marked by TAG ${indirect ? 'in the round it lands' : 'this round'}, up to ${HOMING_RADIUS} hexes from this hex. Without a mark it does nothing.`;
}

/** The dice depend on the unit, so no list of damage can be shown. */
const FLECHETTE_HINT =
  'It hurts infantry, support vehicles with thin armor and the wheels and skirts of vehicles, and nothing else. A miss lands nearby.';

function harmlessHint(round: ArtilleryRound, indirect: boolean): string {
  const effect =
    round === 'smoke'
      ? 'covers the hex where it lands and the six around it in heavy smoke for three more rounds'
      : 'lays mines in the hex where it lands';
  return `The shell ${effect} and hurts nobody. A miss lands nearby.${indirect ? ' It lands after everyone has moved.' : ''}`;
}

/** The enemies the player sees that a homing round at this hex could follow. */
function enemiesNear(
  session: IGameSession,
  grid: IHexGrid,
  hex: IHexCoordinate,
  attackerId: string,
): readonly (readonly [id: string, name: string])[] {
  const side = session.currentState.units[attackerId]?.side;
  return Object.values(viewerKnownSessionUnits(session, grid))
    .filter(
      (unit) =>
        unit.side !== side &&
        getUnitOperability(unit).onField &&
        hexDistance(unit.position, hex) <= HOMING_RADIUS,
    )
    .map(({ id }) => [
      id,
      session.units.find((unit) => unit.id === id)?.name ?? id,
    ]);
}

/** Whether the player sees an enemy here that the building protects. */
function hidesInfantry(
  session: IGameSession,
  grid: IHexGrid,
  hex: IHexCoordinate,
  attackerId: string,
): boolean {
  const { phase, turn, units } = session.currentState;
  const own = units[attackerId];
  const scene = { events: session.events, turn, phase, board: grid };
  return (
    own !== undefined &&
    Object.values(viewerKnownSessionUnits(session, grid, own.side)).some(
      (unit) =>
        unit.side !== own.side &&
        getUnitOperability(unit).onField &&
        hexEquals(unit.position, hex) &&
        isProtectedInfantry(scene, own, unit),
    )
  );
}

/** The enemies the player sees in the air over this hex. */
function enemiesOverhead(
  session: IGameSession,
  grid: IHexGrid,
  hex: IHexCoordinate,
  attackerId: string,
): readonly (readonly [id: string, name: string])[] {
  return flakTargets(
    viewerKnownSessionUnits(session, grid),
    session.currentState.units[attackerId]?.side,
    hex,
    grid.hexes.get(coordToKey(hex)),
  ).map(({ id }) => [
    id,
    session.units.find((unit) => unit.id === id)?.name ?? id,
  ]);
}

/** Weapons that are never used on this kind of target are not listed. */
const UNLISTED: readonly (string | undefined)[] = [
  NOT_ARTILLERY,
  ARTILLERY_ONLY_AT_HEX,
  NOT_A_BOMB_RACK,
  BOMB_RACK_ONLY_BELOW,
];

function offered({ blocked }: IHexWeaponOption): boolean {
  return !UNLISTED.includes(blocked);
}

/** What the chosen shells do to the units the player sees, if they hit. */
function unitsStruck(
  session: IGameSession,
  grid: IHexGrid,
  hex: IHexCoordinate,
  preview: IHexAttackPreview,
  weaponIds: readonly string[],
  flakTargetId?: string,
): readonly { readonly unitId: string; readonly damage: number }[] {
  const units = viewerKnownSessionUnits(session, grid);
  const flyer = flakTargetId ? units[flakTargetId] : undefined;
  const flak = flyer && flakAt(flyer);
  const total = new Map<string, number>();
  for (const { weaponId, weaponName, shot } of preview.weapons) {
    const weapon = artilleryWeapon(weaponId, weaponName);
    if (!weapon || !shot || !weaponIds.includes(weaponId)) continue;
    const shell = blastOfShot(weapon, shot.damage, shot.round);
    for (const { unitId, damage } of unitsInBlast(
      units,
      shell,
      hex,
      grid,
      flak,
    ))
      total.set(unitId, (total.get(unitId) ?? 0) + damage);
  }
  return [...total].map(([unitId, damage]) => ({ unitId, damage }));
}

/** What the bomb does to the units the player sees, if it hits. */
function unitsBombed(
  session: IGameSession,
  grid: IHexGrid,
  hex: IHexCoordinate,
  attackerId: string,
  weaponIds: readonly string[],
): ReturnType<typeof unitsUnderMicroBomb> {
  if (!weaponIds.length) return [];
  const units = viewerKnownSessionUnits(session, grid);
  return unitsUnderMicroBomb(units, attackerId, hex, grid);
}

/**
 * Open the dialog when the player, ordering `attackerId`, clicks a hex with
 * woods, ice or a building, any hex with a unit that carries artillery, or the
 * hex below a squad with a bomb. The screen's own hex click still runs.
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
  const scope = `${session.id}:${session.currentState.turn}:${attackerId}`;
  const [picked, setPicked] = useState<{
    readonly scope: string;
    readonly hex: IHexCoordinate;
  } | null>(null);
  const weaponsOf = useGameplaySelector((state) => state.hexAttackWeapons);
  const click = useCallback(
    (hex: IHexCoordinate) => {
      onHexClick?.(hex);
      if (
        attackerId &&
        targetKinds(session, attackerId, weaponsOf(attackerId), grid, hex)
          .length
      )
        setPicked({ scope, hex });
    },
    [onHexClick, attackerId, grid, scope, session, weaponsOf],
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
