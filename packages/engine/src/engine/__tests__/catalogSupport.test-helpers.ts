/** Reading, firing and checking shared by the catalog battle suites. */
import type {
  IAttackResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IPilotHitPayload,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { GameEventType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

export function find(name: string, family = 'battlemechs'): string {
  const file = catalogUnitFiles(family).find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return file;
}

export const unit = (name: string): CatalogUnitFile =>
  readCatalogUnit(find(name));

/** The unit with its LRM rounds renamed, as a custom design may name them. */
export function withSemiGuided(file: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) =>
          slot?.startsWith('IS Ammo LRM') ? `${slot} Semi-guided` : slot,
        ),
      ]),
    ),
  } as CatalogUnitFile;
}

/** The unit with no armour on one location. */
export function bare(file: string, location: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  const armor = unit.armor as unknown as {
    allocation: Record<string, unknown>;
  };
  return {
    ...unit,
    armor: {
      ...armor,
      allocation: {
        ...armor.allocation,
        [location]: location.endsWith('TORSO') ? { front: 0, rear: 0 } : 0,
      },
    },
  } as unknown as CatalogUnitFile;
}

/** The attacker's first weapon whose name matches. */
export function weaponId(battle: ICatalogBattle, name: RegExp): string {
  const found = battle.attacker.weapons.find((w) => name.test(w.name));
  if (!found) throw new Error(`No ${name} weapon`);
  return found.id;
}

/** The payloads of the events of one type, in log order. */
export const of = <Payload>(
  events: readonly IGameEvent[],
  type: GameEventType,
) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as Payload);

export const pilotHits = (events: readonly IGameEvent[]) =>
  of<IPilotHitPayload>(events, GameEventType.PilotHit);

/** The damage of every resolved attack; an attack without one counts as 0. */
export const damageOf = (events: readonly IGameEvent[]) =>
  of<IAttackResolvedPayload>(events, GameEventType.AttackResolved).reduce(
    (sum, { damage }) => sum + (damage ?? 0),
    0,
  );

export const damageTo = (events: readonly IGameEvent[], unitId: string) =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied)
    .filter((payload) => payload.unitId === unitId)
    .reduce((sum, { damage }) => sum + damage, 0);

/** The weapon of every resolved attack, hit or miss. */
export const fired = (events: readonly IGameEvent[]): readonly string[] =>
  of<{ weaponId: string }>(events, GameEventType.AttackResolved).map(
    ({ weaponId }) => weaponId,
  );

/** The log folded from the start gives the live state. */
export function expectReplay(battle: ICatalogBattle): void {
  const { id, events, currentState } = battle.session.getSession();
  expect(deriveState(id, events)).toEqual(currentState);
}

/** The attacker's medium laser hits the head; the crew's rolls follow. */
export function headHit(battle: ICatalogBattle, crewDice: readonly number[]) {
  const laser = weaponId(battle, /medium laser/i);
  const { events } = battle.fire([laser], [6, 6, 6, 6, ...crewDice]);
  return events.find(({ type }) => type === GameEventType.PilotHit)
    ?.payload as IPilotHitPayload;
}

/** One AC/20 hit on the side armor, then the target number of the piloting
 * roll for the 20 damage, which is made in the End phase. */
export function damagePsrTarget(battle: ICatalogBattle): number | undefined {
  const { attacker, fire, session, nextWeaponPhase } = battle;
  const cannon = attacker.weapons.find((w) => /AC\/20/i.test(w.name));
  if (!cannon) throw new Error('No AC/20');
  fire([cannon.id], [6, 6, 3, 3]);
  nextWeaponPhase();
  const { events } = session.getSession();
  const check = events.find((event) => event.type === GameEventType.PSRResolved)
    ?.payload as IPSRResolvedPayload;
  return check.targetNumber;
}

/** The simulator's computer fires one mount of the attacker at the target; the
 * dice are `faces`, then 3s. Returns its events and how many dice it drew. */
export function scriptedShot(
  { session, attacker }: ICatalogBattle,
  mountId: string,
  faces: readonly number[],
) {
  const live = session.getSession();
  const events: IGameEvent[] = [];
  const shooter = new BotPlayer(new SeededRandom(1));
  shooter.playAttackPhase = () => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: [mountId],
    },
  });
  const queue = [...faces];
  let diceDrawn = 0;
  runWeaponAttackForUnit({
    unitId: 'attacker',
    events,
    gameId: live.id,
    grid: createRecoveredGridFromSession(live),
    currentState: live.currentState,
    botPlayer: shooter,
    allAIUnits: [
      toAIUnitState(live.currentState.units.attacker, attacker.weapons, 4),
    ],
    d6Roller: () => {
      diceDrawn += 1;
      return queue.shift() ?? 3;
    },
    weaponsByUnit: new Map([['attacker', attacker.weapons]]),
    getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
  });
  return { events, diceDrawn };
}

/** The simulator's computer plays the target's fire with nothing to shoot at. */
export function simulateTargetFire(battle: ICatalogBattle) {
  const live = battle.session.getSession();
  const events: IGameEvent[] = [];
  const after = runWeaponAttackForUnit({
    currentState: live.currentState,
    unitId: 'target',
    botPlayer: new BotPlayer(new SeededRandom(1)),
    allAIUnits: [toAIUnitState(live.currentState.units.target, [], 4)],
    events,
    gameId: live.id,
    d6Roller: () => 3,
    grid: createRecoveredGridFromSession(live),
    getOrSeedManifest: () => undefined as never,
  });
  return { after, events };
}
