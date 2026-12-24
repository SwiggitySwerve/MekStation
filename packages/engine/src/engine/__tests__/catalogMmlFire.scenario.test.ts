/**
 * Multi-missile launchers over an obstacle and in the open
 * (ComputeToHitIsImpossible.java:1718-1725, WeaponType.java:984-991,
 * MegaMek 48fcb2f64a1b): only long-range missiles fly over woods, and each
 * does one point where a short-range one does two.
 */
import type { IAIUnitState } from '@/simulation/ai/IAIPlayer';
import type {
  IAmmoConsumedPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
  IGameEvent,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import {
  buildScenario,
  makeBlockedGrid,
  makeClearGrid,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import { legalDeclaredTargetIdsForPrimarySelection } from '@/simulation/runner/phases/weaponAttackMountLegality';
import { GameEventType, GameSide } from '@/types/gameplay';
import { mmlOutOfIndirectRounds } from '@/utils/gameplay/mmlRounds';
import {
  fireModeLabel,
  weaponFireModes,
} from '@/utils/gameplay/weaponAttackBuilder';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const files = catalogUnitFiles('battlemechs');

/** Two hexes of heavy woods in front of the launcher; the friend, a column to
 * the side, sees past them. */
const WOODS = [
  { q: -2, r: 1 },
  { q: -2, r: 2 },
];

function mmlUnit(name: string): CatalogUnitFile {
  const file = files.find((path) => path.endsWith(`/${name}`));
  if (!file) throw new Error(`No unit file ${name}`);
  return readCatalogUnit(file);
}

const withoutShortRange = (unit: CatalogUnitFile): CatalogUnitFile => ({
  ...unit,
  criticalSlots: Object.fromEntries(
    Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
      location,
      slots.map((slot) => (slot && /MML-\d SRM/.test(slot) ? null : slot)),
    ]),
  ),
});

const withoutLongRange = (unit: CatalogUnitFile): CatalogUnitFile => ({
  ...unit,
  criticalSlots: Object.fromEntries(
    Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
      location,
      slots.map((slot) => (slot && /MML-\d LRM/.test(slot) ? null : slot)),
    ]),
  ),
});

function outOfIndirectRounds(unit: CatalogUnitFile) {
  const battle = catalogBattle(unit, 8);
  const { id, name } = launcherOf(battle);
  const { units } = battle.session.getSession().currentState;
  return mmlOutOfIndirectRounds(id, name, units[battle.attacker.id].ammoState);
}

function offered(unit: CatalogUnitFile) {
  const battle = catalogBattle(unit, 8);
  const { id, name } = launcherOf(battle);
  const state = battle.session.getSession().currentState.units;
  const modes = weaponFireModes(id, name, state[battle.attacker.id]);
  return {
    modes,
    labels: modes.map((mode) => fireModeLabel(mode, id, name, modes)),
  };
}

function launcherOf({ attacker }: ICatalogBattle) {
  const launcher = attacker.weapons.find((w) => /mml/i.test(w.name));
  if (!launcher) throw new Error(`${attacker.id} has no MML`);
  return launcher;
}

/** What the shot did: its damage and the ammunition it took, or the refusal. */
function outcome(events: readonly IGameEvent[], battle: ICatalogBattle) {
  const find = (type: GameEventType) =>
    events.find((event) => event.type === type)?.payload;
  const refused = find(GameEventType.AttackInvalid) as
    | IAttackInvalidPayload
    | undefined;
  if (refused) return { refused: refused.reason };
  const shot = find(GameEventType.AttackResolved) as
    | IAttackResolvedPayload
    | undefined;
  const spent = find(GameEventType.AmmoConsumed) as
    | IAmmoConsumedPayload
    | undefined;
  const { units } = battle.session.getSession().currentState;
  const bin = units[battle.attacker.id].ammoState?.[spent?.binId ?? ''];
  return { damage: shot?.damage, missiles: bin?.weaponType.slice(-3) };
}

function playerFires(
  unit: CatalogUnitFile,
  distance: number,
  shot: { woods?: boolean; mode?: WeaponFireMode } = {},
) {
  const battle = catalogBattle(unit, distance, undefined, [], {
    friend: 'battlemechs/2-star-league/standard/Atlas AS7-D',
    woods: shot.woods ? WOODS : [],
  });
  battle.nextWeaponPhase();
  const { id } = launcherOf(battle);
  const { events } = battle.fire(
    [id],
    [6, 6, 6, 6],
    shot.mode && { [id]: shot.mode },
  );
  return outcome(events, battle);
}

const launchersOf = ({ equipment = [] }: CatalogUnitFile) =>
  (equipment as readonly { id: string }[]).filter(({ id }) => /mml/.test(id));

/** The computer plays the launcher's side; its other weapons are gone. */
function computerFires(unit: CatalogUnitFile, distance: number) {
  const battle = catalogBattle(
    { ...unit, equipment: launchersOf(unit) },
    distance,
  );
  const from = battle.session.getSession().events.length;
  battle.load([6, 6, 6, 6]);
  battle.session.runAITurn(GameSide.Player);
  battle.session.advancePhase();
  return outcome(battle.session.getSession().events.slice(from), battle);
}

describe.each([
  ['Albatross ALB-3Ur', 9],
  ['Archer ARC-9K', 5],
])('%s with its MML %i', (name, rack) => {
  const unit = mmlUnit(name);
  const longRange = { damage: rack, missiles: 'lrm' };

  it('fires long-range missiles over the woods', () => {
    expect(playerFires(unit, 8, { woods: true, mode: 'Indirect' })).toEqual(
      longRange,
    );
  });

  it('reaches as far as long-range missiles do', () => {
    expect(playerFires(unit, 12, { woods: true, mode: 'Indirect' })).toEqual(
      longRange,
    );
  });

  // SRM munitions cannot be fired indirectly (ComputeToHitIsImpossible.java).
  it('has an indirect shot only while it has long-range missiles', () => {
    expect(outOfIndirectRounds(unit)).toBe(false);
    expect(outOfIndirectRounds(withoutLongRange(unit))).toBe(true);
  });

  it('cannot fire over the woods without long-range missiles', () => {
    const shot = { woods: true, mode: 'Indirect' } as const;

    expect(playerFires(withoutLongRange(unit), 8, shot)).toHaveProperty(
      'refused',
    );
  });

  it('cannot fire over the woods without being told to', () => {
    expect(playerFires(unit, 8, { woods: true })).toEqual({
      refused: 'NoLineOfSight',
    });
  });

  it('fires short-range missiles in the open', () => {
    expect(playerFires(unit, 8)).toEqual({ damage: rack * 2, missiles: 'srm' });
  });

  it('fires long-range missiles in the open when told to', () => {
    expect(playerFires(unit, 8, { mode: 'LRM' })).toEqual(longRange);
    expect(playerFires(unit, 12, { mode: 'LRM' })).toEqual(longRange);
  });

  // The choice is offered only while there are rounds of both kinds.
  it('offers each load only while the launcher has its rounds', () => {
    expect(offered(unit)).toEqual({
      modes: ['Direct', 'LRM', 'Indirect'],
      labels: ['SRM', 'LRM', 'Indirect'],
    });
    expect(offered(withoutShortRange(unit))).toEqual({
      modes: ['Direct', 'Indirect'],
      labels: ['Direct', 'Indirect'],
    });
    expect(offered(withoutLongRange(unit)).modes).not.toContain('LRM');
  });

  it('turns to long-range missiles when it has no short-range ones', () => {
    expect(playerFires(withoutShortRange(unit), 12)).toEqual(longRange);
  });

  // Princess FireControl.java:3812-3852: short-range missiles to five hexes.
  it.each([
    [5, 'srm'],
    [8, 'lrm'],
    [15, 'lrm'],
    [21, 'lrm'],
  ])('is fired by the computer at %i hexes with %s', (distance, missiles) => {
    expect(computerFires(unit, distance)).toMatchObject({ missiles });
  });

  it('is left alone by the computer where its rounds do not reach', () => {
    expect(computerFires(unit, 22)).toEqual({});
    expect(computerFires(withoutLongRange(unit), 10)).toEqual({});
    expect(computerFires(withoutLongRange(unit), 8)).toMatchObject({
      missiles: 'srm',
    });
    expect(computerFires(withoutShortRange(unit), 4)).toMatchObject({
      missiles: 'lrm',
    });
  });

  it('does the same in the simulator', () => {
    const battle = catalogBattle(unit, 8);
    const { ammoState } =
      battle.session.getSession().currentState.units.attacker;
    const launcher = launcherOf(battle);
    class Lobbing extends ScriptedAttackAI {
      override playAttackPhase(attacker: IAIUnitState) {
        const attack = super.playAttackPhase(attacker);
        return (
          attack && {
            ...attack,
            payload: {
              ...attack.payload,
              indirectWeaponIds: [launcher.id],
              // The computer names the missiles too.
              weaponModes: { [launcher.id]: 'LRM' },
            },
          }
        );
      }
    }
    const events = runPhase({
      ...buildScenario({
        includeSpotter: true,
        attackerWeapon: launcher,
        attackerOverrides: { gunnery: 0, ammoState: { ...ammoState } },
      }),
      grid: makeBlockedGrid(),
      botPlayer: new Lobbing(launcher.id),
      random: new SequenceRandom([6, 6, 6, 6]),
    });

    expect(outcome(events, battle)).toEqual(longRange);
  });

  it('fires the load the computer player chose in the simulator', () => {
    const battle = catalogBattle(unit, 8);
    const { ammoState } =
      battle.session.getSession().currentState.units.attacker;
    const launcher = launcherOf(battle);
    class Choosing extends ScriptedAttackAI {
      override playAttackPhase(attacker: IAIUnitState) {
        const attack = super.playAttackPhase(attacker);
        return (
          attack && {
            ...attack,
            payload: {
              ...attack.payload,
              weaponModes: { [launcher.id]: 'LRM' },
            },
          }
        );
      }
    }
    const events = runPhase({
      ...buildScenario({
        includeSpotter: false,
        attackerWeapon: launcher,
        attackerOverrides: { gunnery: 0, ammoState: { ...ammoState } },
      }),
      grid: makeClearGrid(),
      botPlayer: new Choosing(launcher.id),
      random: new SequenceRandom([6, 6, 6, 6]),
    });

    expect(outcome(events, battle)).toEqual(longRange);
  });

  it('turns to long-range missiles in the simulator too', () => {
    const battle = catalogBattle(withoutShortRange(unit), 8);
    const { ammoState } =
      battle.session.getSession().currentState.units.attacker;
    const launcher = launcherOf(battle);
    const scene = buildScenario({
      includeSpotter: false,
      attackerWeapon: launcher,
      attackerOverrides: { gunnery: 0, ammoState: { ...ammoState } },
    });
    const botPlayer = new ScriptedAttackAI(launcher.id);
    const attackEvent = botPlayer.playAttackPhase({
      unitId: 'player-1',
    } as IAIUnitState)!;
    const grid = makeClearGrid();
    const events = runPhase({
      ...scene,
      grid,
      botPlayer,
      random: new SequenceRandom([6, 6, 6, 6]),
    });

    // Ten hexes: in reach of long-range missiles only.
    expect(outcome(events, battle)).toEqual(longRange);
    expect(
      legalDeclaredTargetIdsForPrimarySelection({
        currentState: scene.state,
        events: [],
        unitId: 'player-1',
        attackEvent,
        weaponLookup: new Map([[launcher.id, launcher]]),
        grid,
      }),
    ).toEqual(['opponent-1']);
  });
});
