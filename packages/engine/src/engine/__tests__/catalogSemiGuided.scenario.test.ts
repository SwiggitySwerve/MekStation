/**
 * Semi-guided LRMs against a TAG-marked target, Total Warfare rules (MegaMek
 * 48fcb2f64a1b, ComputeTargetToHitMods.java:253-265, ComputeTerrainMods.java:
 * 164-191, ComputeToHit.java:472-474 and 1687-1689). The units' own LRM
 * bins are renamed to the semi-guided rounds.
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
  IToHitModifier,
} from '@/types/gameplay';

import {
  buildScenario,
  makeBlockedGrid,
  makeHex,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const SLING = 'battlemechs/2-star-league/advanced/Sling SL-1G';
/** A BattleMech with three Mech Mortar 8. */
const OSTEON = 'battlemechs/5-civil-war/standard/Osteon A';
/** A BattleMech with two Clan Mech Mortar 4. */
const ANTLION = 'battlemechs/6-dark-age/standard/Antlion LK-3D';
/** A BattleMech with a Guardian ECM suite. */
const RAVEN = 'battlemechs/3-succession-wars/advanced/Raven RVN-3L';

/** The unit with its LRM rounds renamed, as a custom design may name them. */
function withSemiGuided(file: string): CatalogUnitFile {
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

function weaponId(battle: ICatalogBattle, name: RegExp): string {
  const found = battle.attacker.weapons.find((w) => name.test(w.name));
  if (!found) throw new Error(`No ${name} weapon`);
  return found.id;
}

const unitState = (battle: ICatalogBattle, id: string) =>
  battle.session.getSession().currentState.units[id];

function payloadOf<T>(
  events: readonly IGameEvent[],
  type: GameEventType,
  id: string,
): T {
  const found = events.find(
    (event) =>
      event.type === type &&
      (event.payload as { weaponId?: string; weapons?: string[] }).weaponId ===
        (type === GameEventType.AttackResolved ? id : undefined),
  );
  if (!found) throw new Error(`No ${type} of ${id}`);
  return found.payload as T;
}

const declaredBy = (events: readonly IGameEvent[], attackerId: string) =>
  events
    .filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload)
    .find((payload) => payload.attackerId === attackerId)!;

/** The modifiers one weapon of a declaration was declared with. */
function shotModifiers(
  declared: IAttackDeclaredPayload,
  id: string,
): readonly IToHitModifier[] {
  const index = declared.weapons.indexOf(id);
  return declared.weaponAttacks?.[index]?.modifiers ?? declared.modifiers;
}

/** The to-hit preview of one weapon of the volley the player is composing. */
function preview(battle: ICatalogBattle, ids: readonly string[], id: string) {
  const session = battle.session.getSession();
  const { units } = session.currentState;
  const projection = projectCommittedAttack({
    input: {
      session,
      grid: createRecoveredGridFromSession(session),
      attackerId: battle.attacker.id,
      targetId: battle.target.id,
    },
    weaponAttacks: buildWeaponAttacks(
      [...ids],
      battle.attacker.weapons,
      battle.attacker.id,
      undefined,
      { attackerUnit: units[battle.attacker.id] },
    ),
    targetHex: units[battle.target.id].position,
  });
  const option = projection?.weaponRangeOptions?.find((o) => o.weaponId === id);
  if (!option) throw new Error(`No preview for ${id}`);
  return option;
}

/** The note a preview carries while the TAG has not yet rolled. */
const tagNote = (modifiers: readonly { name: string }[] = []) =>
  modifiers.find(({ name }) => name.startsWith('If TAG Hits'));

/** Into the next turn: the target walks three hexes, then weapons fire. */
function targetWalksThree(battle: ICatalogBattle): void {
  const { session, target } = battle;
  while (session.getSession().currentState.phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  const { position } = unitState(battle, target.id);
  session.applyMovement(
    target.id,
    { q: position.q, r: position.r + 3 },
    Facing.South,
    MovementType.Walk,
  );
  while (session.getSession().currentState.phase !== GamePhase.WeaponAttack) {
    session.advancePhase();
  }
}

/** TAG and LRM from one launcher at a walking target. */
function directVolley(target?: string) {
  const battle = catalogBattle(withSemiGuided(SLING), 10, target);
  const tag = weaponId(battle, /^TAG/);
  const lrm = weaponId(battle, /LRM 5/);
  targetWalksThree(battle);
  const shown = preview(battle, [lrm, tag], lrm);
  const { events } = battle.fire([lrm, tag], [6, 6, 6, 6]);
  const declared = shotModifiers(declaredBy(events, battle.attacker.id), lrm);
  const resolved = payloadOf<IAttackResolvedPayload>(
    events,
    GameEventType.AttackResolved,
    lrm,
  );
  return { shown, declared, resolved };
}

const total = (modifiers: readonly { value: number }[]) =>
  modifiers.reduce((sum, { value }) => sum + value, 0);

describe('semi-guided LRMs with TAG, direct fire', () => {
  it('shows in the preview the number the TAG hit leaves, by name', () => {
    const { shown, declared, resolved } = directVolley();
    const movement = declared.find(({ name }) => /TMM/.test(name))!.value;
    expect(movement).toBeGreaterThan(0);

    const expected = total(declared) - movement;
    expect(resolved.toHitNumber).toBe(expected);
    expect(shown.toHitNumber).toBe(total(declared));
    expect(tagNote(shown.toHitModifiers)).toMatchObject({
      name: `If TAG Hits: To-Hit ${expected}`,
      value: 0,
      description: expect.stringContaining(
        `Semi-guided TAG target movement -${movement}`,
      ),
    });
  });

  // TAGHandler.java:61-92 marks the target with no ECM check.
  it('is not stopped by ECM over the target', () => {
    const { declared, resolved } = directVolley(RAVEN);
    const movement = declared.find(({ name }) => /TMM/.test(name))!.value;
    expect(movement).toBeGreaterThan(0);

    expect(resolved.toHitNumber).toBe(total(declared) - movement);
  });
});

describe('semi-guided LRMs with TAG, indirect fire', () => {
  /** Heavy woods between the launcher and the target; the friend sees past. */
  const WOODS = [
    { q: -2, r: 1 },
    { q: -2, r: 2 },
  ];
  const TERRAIN = /^(intervening terrain|target terrain|indirect fire)$/i;

  it('ignores the terrain and the spotter once a friend TAGs', () => {
    const probe = catalogBattle(withSemiGuided(SLING), 8);
    const targetHex = unitState(probe, probe.target.id).position;
    const battle = catalogBattle(withSemiGuided(SLING), 8, undefined, [], {
      friend: SLING,
      woods: [...WOODS, targetHex],
    });
    battle.nextWeaponPhase();
    const tag = weaponId(battle, /^TAG/);
    const lrm = weaponId(battle, /LRM 5/);
    battle.session.applyAttack('friend', battle.target.id, [tag]);
    const shown = preview(battle, [lrm], lrm);

    const from = battle.session.getSession().events.length;
    const { events } = battle.fire([lrm], [6, 6, 6, 6], { [lrm]: 'Indirect' });
    const all = [
      ...battle.session.getSession().events.slice(0, from),
      ...events,
    ];
    const declared = shotModifiers(declaredBy(all, battle.attacker.id), lrm);
    const resolved = payloadOf<IAttackResolvedPayload>(
      events,
      GameEventType.AttackResolved,
      lrm,
    );

    expect(declared.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Target Terrain', 'Indirect fire']),
    );
    const expected = total(declared.filter(({ name }) => !TERRAIN.test(name)));
    expect(resolved.toHitNumber).toBe(expected);
    expect(tagNote(shown.toHitModifiers)?.name).toBe(
      `If TAG Hits: To-Hit ${expected}`,
    );
  });

  /** The blocked line of the runner's harness, the target in heavy woods. */
  function woodedTarget() {
    const grid = makeBlockedGrid();
    const hexes = new Map(grid.hexes);
    hexes.set('10,0', makeHex(10, 0, TerrainType.HeavyWoods));
    return { ...grid, hexes };
  }

  it('does the same in the simulator', () => {
    const battle = catalogBattle(withSemiGuided(SLING), 8);
    const { ammoState } = unitState(battle, battle.attacker.id);
    const launcher = battle.attacker.weapons.find((w) => /LRM 5/.test(w.name))!;
    const scene = buildScenario({
      includeSpotter: true,
      attackerWeapon: launcher,
      attackerOverrides: { ammoState: { ...ammoState } },
    });
    const state = {
      ...scene.state,
      units: {
        ...scene.state.units,
        'opponent-1': {
          ...scene.state.units['opponent-1'],
          tagDesignated: true,
        },
      },
    };

    const events = runPhase({
      ...scene,
      state,
      grid: woodedTarget(),
      botPlayer: new ScriptedAttackAI(launcher.id),
      random: new SequenceRandom([6, 6, 6, 6]),
    });
    const { modifiers, toHitNumber } = declaredBy(events, 'player-1');
    const names = modifiers.map(({ name }) => name);

    expect(names).toEqual(
      expect.arrayContaining([
        'Indirect fire',
        'Semi-guided TAG indirect fire',
      ]),
    );
    expect(names.filter((name) => /terrain/i.test(name))).toEqual([]);
    expect(toHitNumber).toBe(total(modifiers));
  });
});

describe.each([
  [8, OSTEON],
  [4, ANTLION],
])("semi-guided rounds of the 'Mech Mortar %d with TAG", (size, unit) => {
  /** The unit's shaped-charge rounds replaced by the semi-guided ones. */
  const carrier = (): CatalogUnitFile =>
    JSON.parse(
      JSON.stringify(readCatalogUnit(unit)).replaceAll(
        `Clan Ammo SC Mortar-${size}`,
        `IS Ammo SG Mortar-${size}`,
      ),
    ) as CatalogUnitFile;
  const WOODS = [
    { q: -2, r: 1 },
    { q: -2, r: 2 },
  ];

  function shot(blocked: boolean, tagged: boolean) {
    const battle = catalogBattle(carrier(), 8, undefined, [], {
      friend: SLING,
      woods: blocked ? WOODS : [],
    });
    targetWalksThree(battle);
    const mortar = weaponId(battle, new RegExp(`Mortar ${size}`));
    const from = battle.session.getSession().events.length;
    if (tagged)
      battle.session.applyAttack('friend', battle.target.id, [
        weaponId(catalogBattle(SLING, 8), /^TAG/).replace('attacker', 'friend'),
      ]);
    battle.fire([mortar], [6, 6, 6, 6]);
    const events = battle.session.getSession().events.slice(from);
    const declared = shotModifiers(
      declaredBy(events, battle.attacker.id),
      mortar,
    );
    const { toHitNumber, ammoBinId } = payloadOf<IAttackResolvedPayload>(
      events,
      GameEventType.AttackResolved,
      mortar,
    );
    return { declared, toHitNumber, ammoBinId };
  }

  it('fires them from their own bin, like any other shell without a mark', () => {
    const { declared, toHitNumber, ammoBinId } = shot(false, false);
    expect(ammoBinId).toContain(`sg-mortar-${size}`);
    expect(toHitNumber).toBe(total(declared));
  });

  it('drops the movement of a marked target, and the spotter of a lobbed shell', () => {
    for (const blocked of [false, true]) {
      const { declared, toHitNumber } = shot(blocked, true);
      const dropped = declared.filter(({ name }) =>
        /TMM|^indirect fire$/i.test(name),
      );
      expect(total(dropped)).toBeGreaterThan(0);
      expect(toHitNumber).toBe(total(declared) - total(dropped));
    }
  });
});
