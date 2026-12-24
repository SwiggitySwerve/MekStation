import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runAttackPhase } from '@/simulation/runner/phases/weaponAttackRunner';
/**
 * A gun that explodes does so once, when a critical first hits it, and does
 * its damage inside the 'Mech (MegaMek 48fcb2f64a1b
 * TWGameManager.java:20889-20954,24487).
 */
import {
  GameEventType,
  GameSide,
  type CombatLocation,
  type IAttackResolvedPayload,
  type IGameEvent,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';
import { appendPhysicalCriticalChecks } from '@/utils/gameplay/gameSessionPhysicalCriticals';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { catalogBattle, readCatalogUnit } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** A Gauss rifle in the right torso: 8 armor, 8 structure, no CASE. */
const HOLLANDER = 'battlemechs/4-clan-invasion/advanced/Hollander BZK-F3';

/** Two medium lasers hit the right torso; the second one gets through. */
const TORSO = [6, 6, 3, 3, 6, 6, 3, 3];

function criticals(dice: readonly number[]) {
  const battle = catalogBattle(ATLAS, 3, HOLLANDER);
  const lasers = battle.attacker.weapons
    .filter(({ name }) => /medium laser/i.test(name))
    .slice(0, 2)
    .map(({ id }) => id);
  const { events } = battle.fire(lasers, [...TORSO, ...dice]);
  const of = <T>(type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map(({ payload }) => payload as T);
  return {
    unit: battle.session.getSession().currentState.units.target,
    gauss: battle.target.weapons.find(({ name }) => /gauss/i.test(name))!.id,
    crits: of<ICriticalHitResolvedPayload>(GameEventType.CriticalHitResolved),
    damage: of<IDamageAppliedPayload>(GameEventType.DamageApplied),
  };
}

describe("a 'Mech's Gauss rifle hit by a critical", () => {
  // Each critical die is the first of a rolled pair: 4 + 4 is one critical
  // hit, and 1 then 3 picks the third slot, the first of the Gauss rifle.
  it('explodes for 20 inside its torso and is lost', () => {
    const { unit, gauss, crits, damage } = criticals([4, 1, 4, 1, 1, 1, 3, 1]);
    expect(crits[0]).toMatchObject({
      location: 'right_torso',
      weaponId: gauss,
      explosionDamage: 20,
    });
    // 8 armor and 2 structure went to the lasers, so 6 of the 20 fit here and
    // the rest goes on to the center torso.
    expect(damage.map((hit) => [hit.location, hit.damage])).toEqual([
      ['right_torso', 5],
      ['right_torso', 5],
      ['right_torso', 20],
      ['center_torso', 14],
    ]);
    expect(unit.componentDamage?.weaponsDestroyed).toContain(gauss);
    expect(unit.destroyedLocations).toContain('right_torso');
  });

  it('explodes once when two of its slots are hit', () => {
    const { crits, gauss } = criticals([5, 1, 5, 1, 1, 1, 3, 1, 1, 1, 4, 1]);
    const ofGun = crits.filter(({ weaponId }) => weaponId === gauss);
    expect(ofGun).toHaveLength(2);
    expect(ofGun.filter((crit) => crit.explosionDamage)).toHaveLength(1);
  });
});

const ARGUS = 'battlemechs/4-clan-invasion/advanced/Argus AGS-4D';
/** A Clan Rotary, whose explosion does no damage (RACWeapon.java:72). */
const ULLER = 'battlemechs/6-dark-age/advanced/Uller R';
/** A Hyper-Velocity AC/10 in each arm, on top of its own ammunition. */
const MAULER = "battlemechs/5-civil-war/standard/Mauler MAL-4X 'Todesbote'";

const gunOf = ({ attacker }: ReturnType<typeof catalogBattle>, name: RegExp) =>
  attacker.weapons.find((weapon) => name.test(weapon.name))!;

/** What the gun does to its unit when a critical finds it now. */
function blast(battle: ReturnType<typeof catalogBattle>, name: RegExp) {
  const { id } = gunOf(battle, name);
  const session = battle.session.getSession();
  const unit = session.currentState.units.attacker;
  const [location, slot] = Object.entries(unit.criticalSlotManifest!)
    .flatMap(([place, slots]) => slots.map((entry) => [place, entry] as const))
    .find(([, entry]) => entry.weaponId === id)!;
  // 4 + 4 is one critical; the last two dice pick the gun's first slot.
  const { slotIndex } = slot;
  const dice = [4, 4, slotIndex < 6 ? 1 : 4, (slotIndex % 6) + 1];
  const { events } = appendPhysicalCriticalChecks(session, {
    unitId: 'attacker',
    sourceUnitId: 'attacker',
    locations: [location as CombatLocation],
    d6Roller: () => dice.shift() ?? 1,
  });
  const [critical] = events
    .slice(session.events.length)
    .filter(({ type }) => type === GameEventType.CriticalHitResolved)
    .map(({ payload }) => payload as ICriticalHitResolvedPayload);
  expect(critical.weaponId).toBe(id);
  return critical.explosionDamage;
}

describe('a gun that explodes only at times (EquipmentType.java:470-501)', () => {
  it('is a Rotary while it is jammed, unless a Clan one', () => {
    const jammed = (file: string) => {
      const battle = catalogBattle(file, 4);
      const { id } = gunOf(battle, /rotary/i);
      expect(blast(battle, /rotary/i)).toBeUndefined();
      battle.fire([id], [1, 1], { [id]: 'Burst6' });
      return blast(battle, /rotary/i);
    };
    expect(jammed(ARGUS)).toBe(5);
    expect(jammed(ULLER)).toBeUndefined();
  });

  it('is a Hyper-Velocity autocannon while a round is left', () => {
    const battle = catalogBattle(MAULER, 9);
    const guns = battle.attacker.weapons
      .filter(({ name }) => /hvac/i.test(name))
      .map(({ id }) => id);
    expect(blast(battle, /hvac/i)).toBe(10);
    const rounds = () =>
      Object.values(
        battle.session.getSession().currentState.units.attacker.ammoState!,
      )
        .filter(({ weaponType }) => /hyper|hvac/i.test(weaponType))
        .reduce((sum, bin) => sum + bin.remainingRounds, 0);
    // Misses, but never a 2, which would blow the gun up.
    for (let shots = 0; rounds() > 0 && shots < 40; shots++) {
      battle.fire(guns, [1, 2, 1, 2]);
      battle.nextWeaponPhase();
    }
    expect(rounds()).toBe(0);
    expect(blast(battle, /hvac/i)).toBeUndefined();
  });

  it('is a Hyper-Velocity autocannon that rolls a 2 to hit', () => {
    const battle = catalogBattle(MAULER, 4);
    const { id } = gunOf(battle, /hvac/i);
    const { events } = battle.fire([id], [1, 1]);
    const of = <T>(type: GameEventType) =>
      events
        .filter((event) => event.type === type)
        .map(({ payload }) => payload as T);
    expect(
      of<IAttackResolvedPayload>(GameEventType.AttackResolved),
    ).toMatchObject([{ weaponId: id, hit: false }]);
    expect(
      of<ICriticalHitResolvedPayload>(GameEventType.CriticalHitResolved),
    ).toMatchObject([
      { unitId: 'attacker', weaponId: id, explosionDamage: 10 },
    ]);
    expect(
      battle.session.getSession().currentState.units.attacker.componentDamage
        ?.weaponsDestroyed,
    ).toContain(id);
  });
});

describe("the simulator's Hyper-Velocity autocannon (HVACWeaponHandler.java:102-125)", () => {
  it('blows up on an attack roll of 2 and hits nothing', () => {
    const battle = catalogBattle(MAULER, 4);
    const { id } = gunOf(battle, /hvac/i);
    const state = battle.session.getSession().currentState;
    // Every die is a 1, so the attack roll is 2.
    const random = new SeededRandom(1);
    random.next = () => 0;
    const events: IGameEvent[] = [];
    const botPlayer = {
      playAttackPhase: ({ unitId }: { unitId: string }) =>
        unitId === 'attacker'
          ? {
              type: GameEventType.AttackDeclared,
              payload: {
                attackerId: unitId,
                targetId: 'target',
                weapons: [id],
              },
            }
          : null,
    } as unknown as IAIPlayer;
    const after = runAttackPhase({
      state,
      botPlayer,
      invariantRunner: new InvariantRunner(),
      violations: [],
      events,
      gameId: 'game',
      random,
      weaponsByUnit: new Map([['attacker', battle.attacker.weapons]]),
      manifestsByUnit: new Map<string, CriticalSlotManifest>([
        ['attacker', state.units.attacker.criticalSlotManifest!],
      ]),
    });
    const of = <T>(type: GameEventType) =>
      events
        .filter((event) => event.type === type)
        .map(({ payload }) => payload as T);
    expect(
      of<IAttackResolvedPayload>(GameEventType.AttackResolved),
    ).toMatchObject([{ weaponId: id, hit: false }]);
    expect(
      of<ICriticalHitResolvedPayload>(GameEventType.CriticalHitResolved)[0],
    ).toMatchObject({ unitId: 'attacker', weaponId: id, explosionDamage: 10 });
    expect(after.units.attacker.componentDamage?.weaponsDestroyed).toContain(
      id,
    );
  });
});

const CASES: readonly (readonly [string, RegExp, number])[] = [
  ['4-clan-invasion/advanced/Albatross ALB-4U', /gauss/i, 16],
  ['4-clan-invasion/advanced/Atlas AS7-S2', /gauss/i, 25],
  ['5-civil-war/experimental/Barghest BGS-4X', /gauss/i, 30],
  ['3-succession-wars/experimental/Devastator DVS-2-EC', /gauss/i, 20],
  ['4-clan-invasion/experimental/Tsunami TS-P1D', /magshot/i, 3],
  ['5-civil-war/advanced/Fire Scorpion 3', /gauss/i, 3],
  ['5-civil-war/advanced/Bowman 3', /hag|hyper/i, 10],
  ['5-civil-war/standard/Cephalus D', /improvedheavylarge/i, 8],
  ['6-dark-age/standard/Emperor EMP-6X', /hyperlaser/i, 10],
  ['6-dark-age/experimental/Catapult II CPLT-L7', /tsemp/i, 10],
  ['6-dark-age/standard/Icarus II ICR-2X', /tsemp/i, 10],
  ['4-clan-invasion/standard/Aquagladius AQS-3', /taser/i, 6],
];

const slotDamage = (file: string, gun: RegExp): readonly unknown[] => {
  const unit = adaptUnitFromData(readCatalogUnit(file), {
    side: GameSide.Player,
  });
  return Array.from(
    new Set(
      Object.values(unit?.criticalSlotManifest ?? {})
        .flat()
        .filter(
          (slot) =>
            slot.componentType === 'weapon' && gun.test(slot.componentName),
        )
        .map((slot) => slot.explosionDamage),
    ),
  );
};

describe('the damage of every gun that explodes', () => {
  it.each(CASES)('%s: %s does %i', (file, gun, expected) => {
    expect(slotDamage(`battlemechs/${file}`, gun)).toEqual([expected]);
  });

  it('is none for a gun that does not', () => {
    expect(slotDamage(ATLAS, /AC|Laser|LRM|SRM/i)).toEqual([undefined]);
  });
});

/** What a critical on this slot of the attacker does to it. */
function podBlast(file: string, location: CombatLocation) {
  const session = catalogBattle(file, 4).session.getSession();
  const { slotIndex } =
    session.currentState.units.attacker.criticalSlotManifest![location].find(
      ({ componentName }) => /^IS[BM]Pod/.test(componentName),
    )!;
  // 4 + 4 is one critical; the last two dice pick the pod's slot.
  const dice = [4, 4, Math.floor(slotIndex / 6) + 1, (slotIndex % 6) + 1];
  const { events } = appendPhysicalCriticalChecks(session, {
    unitId: 'attacker',
    sourceUnitId: 'attacker',
    locations: [location],
    d6Roller: () => dice.shift() ?? 1,
  });
  return events
    .slice(session.events.length)
    .filter(
      ({ type, payload }) =>
        type === GameEventType.DamageApplied ||
        (type === GameEventType.CriticalHitResolved &&
          /pod/i.test((payload as ICriticalHitResolvedPayload).componentName)),
    )
    .map(({ type, payload }) =>
      type === GameEventType.DamageApplied
        ? (payload as IDamageAppliedPayload).damage
        : (payload as ICriticalHitResolvedPayload).componentName,
    );
}

describe('a pod hit by a critical (TWRulesExplosions.java:189-194)', () => {
  // No order fires a pod here, so each is still loaded.
  it('explodes for 5 as an M-Pod (MPodWeapon.java:78)', () => {
    expect(
      podBlast(
        'battlemechs/4-clan-invasion/standard/Hachiwara HCA-3T',
        'left_torso',
      ),
    ).toEqual(['ISMPod', 5]);
  });

  it.each([
    ['battlemechs/5-civil-war/advanced/BattleMaster BLR-10S', 'ISBPod'],
    ['battlemechs/5-civil-war/advanced/Loki D', 'ISBPod (OMNIPOD)'],
  ])('explodes for 2 as a B-Pod (BPodWeapon.java:84): %s', (file, name) => {
    expect(podBlast(file, 'left_leg')).toEqual([name, 2]);
  });
});
