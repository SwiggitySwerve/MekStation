/**
 * The automatic simulator's units switch their gear as the computer does in a
 * player's battle, and the switches have their effect: PPC capacitors, a Blue
 * Shield, stealth armor, an ECM suite, a vibroblade and a RISC laser pulse
 * module (MegaMek 48fcb2f64a1b), between catalog units.
 */
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';
import { carriedPhysicalWeapons } from '@/utils/gameplay/physicalAttacks/carriedWeapons';
import { criticalSlotsNow } from '@/utils/gameplay/weaponExplosion';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IAIUnitState, IWeapon } from '../../ai/types';

import { BotPlayer } from '../../ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase, runHeatPhase } from '../phases';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';
import {
  createInitialState,
  resetTurnState,
  synthesizeGameUnits,
} from '../SimulationRunnerState';
import { SequenceRandom } from './weaponAttackEvents.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CLS-5S';
const QUASIMODO = 'battlemechs/6-dark-age/standard/Quasimodo QSM-3D';
const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
const DEVLIN = 'battlemechs/5-civil-war/standard/Atlas II AS7-D-H (Devlin)';
const NIGHTSTAR =
  'battlemechs/4-clan-invasion/standard/Nightstar NSR-9J (Holt)';
const HACHIWARA = 'battlemechs/4-clan-invasion/standard/Hachiwara HCA-3T';
const TEMPLAR = 'battlemechs/6-dark-age/standard/Templar TLR1-ORISC';

const GAME = 'sim-1';
const P1 = 'player-1';
const O1 = 'opponent-1';

/** Player and opponent facing each other `distance` hexes apart. */
function duel(player: string, opponent: string, distance: number) {
  const hydration = new Map(
    (
      [
        [P1, player, GameSide.Player, distance],
        [O1, opponent, GameSide.Opponent, 0],
      ] as const
    ).map(([id, file, side, r]) => [
      id,
      {
        runnerUnitId: id,
        side,
        position: { q: 0, r },
        fullUnit: readCatalogUnit(file),
        gunnery: 4,
        piloting: 5,
      },
    ]),
  );
  const config = {
    seed: 1,
    turnLimit: 0,
    unitCount: { player: 1, opponent: 1 },
    mapRadius: 20,
  };
  const roster = synthesizeGameUnits(config, hydration);
  const initial = createInitialState(config, hydration, roster);
  const at = (id: string, r: number) => ({
    ...initial.units[id],
    position: { q: 0, r },
  });
  const state: IGameState = {
    ...initial,
    units: { [P1]: at(P1, distance), [O1]: at(O1, 0) },
  };
  const built = Array.from(hydration.values(), (data) =>
    runnerConstruction(data),
  );
  return {
    state,
    roster,
    weapons: new Map<string, readonly IWeapon[]>([
      [P1, built[0].weapons],
      [O1, built[1].weapons],
    ]),
  };
}

type Duel = ReturnType<typeof duel>;

/** Only the player fires: these weapons at these modes, or nothing. */
function scripted(
  weapons: readonly string[] = [],
  weaponModes?: Record<string, string>,
): IAIPlayer {
  return {
    evaluateRetreat: () => null,
    playMovementPhase: () => null,
    playPhysicalAttackPhase: () => null,
    playAttackPhase: (unit: IAIUnitState): IAttackEvent | null =>
      unit.unitId === P1 && weapons.length > 0
        ? {
            type: GameEventType.AttackDeclared,
            payload: {
              attackerId: P1,
              targetId: O1,
              weapons: [...weapons],
              ...(weaponModes ? { weaponModes } : {}),
            },
          }
        : null,
  };
}

/** Every die pair a 7, which hits the center torso. */
const sevens = () =>
  new SequenceRandom(Array.from({ length: 60 }, () => [3, 4]).flat());

function fire(
  { weapons }: Duel,
  state: IGameState,
  bot: IAIPlayer,
  random: SeededRandom = sevens(),
) {
  const events: IGameEvent[] = [];
  const next = runAttackPhase({
    state,
    botPlayer: bot,
    events,
    gameId: GAME,
    random,
    weaponsByUnit: weapons,
    invariantRunner: new InvariantRunner(),
    violations: [],
  });
  const of = <T>(type: GameEventType): T[] =>
    events.filter((e) => e.type === type).map((e) => e.payload as T);
  return { state: next, events, of };
}

function heat(
  { weapons }: Duel,
  state: IGameState,
  earlier: IGameEvent[] = [],
) {
  const events: IGameEvent[] = [...earlier];
  const next = runHeatPhase({
    state: { ...state, phase: GamePhase.Heat },
    events,
    gameId: GAME,
    random: sevens(),
    weaponsByUnit: weapons,
  });
  const fresh = events.slice(earlier.length);
  const generated = fresh
    .filter((e) => e.type === GameEventType.HeatGenerated)
    .map((e) => e.payload as { unitId: string; amount: number })
    .find((e) => e.unitId === P1)?.amount;
  return { state: next, events: fresh, generated };
}

const nextTurn = (state: IGameState): IGameState => ({
  ...resetTurnState({ ...state, turn: state.turn + 1 }),
  status: GameStatus.Active,
});

const named = ({ weapons }: Duel, id: string, name: string): string[] =>
  (weapons.get(id) ?? []).filter((w) => w.name === name).map((w) => w.id);

const veteran = () =>
  new BotPlayer(new SeededRandom(1), {
    ...DEFAULT_BEHAVIOR,
    tier: 'Veteran',
  });

describe('a simulated unit', () => {
  it('records what each weapon is worth', () => {
    const { roster, state } = duel(COLOSSUS, ATLAS, 9);
    expect(Object.keys(roster[0].weaponFirepowerById ?? {}).length).toBe(
      Object.keys(state.units[P1].weaponLocationById ?? {}).length,
    );
    expect(
      Object.keys(state.units[P1].weaponFirepowerById ?? {}).length,
    ).toBeGreaterThan(0);
  });
});

describe('a simulated Colossus CLS-5S', () => {
  it('charges its PPCs while it holds fire, at 5 heat each', () => {
    const battle = duel(COLOSSUS, ATLAS, 9);
    const turn = fire(battle, battle.state, scripted());
    const charging = Object.values(turn.state.units[P1].ppcCapacitors ?? {});
    expect(charging.length).toBeGreaterThan(0);
    expect(charging.every((charge) => charge === 'charging')).toBe(true);
    expect(turn.of(GameEventType.EquipmentSwitched).length).toBe(
      charging.length,
    );
    expect(heat(battle, turn.state).generated).toBe(5 * charging.length);
    expect(
      Object.values(nextTurn(turn.state).units[P1].ppcCapacitors ?? {}),
    ).toEqual(charging.map(() => 'charged'));
  });

  it('hits for 5 more with a charged PPC, and spends the charge', () => {
    const battle = duel(COLOSSUS, ATLAS, 9);
    const charged = nextTurn(
      fire(battle, battle.state, scripted()).state,
    ) as IGameState;
    const [ppc] = Object.keys(charged.units[P1].ppcCapacitors ?? {});
    const weapon = battle.weapons.get(P1)!.find((w) => w.id === ppc)!;
    const shot = fire(battle, charged, scripted([ppc]));
    const [resolved] = shot.of<IAttackResolvedPayload>(
      GameEventType.AttackResolved,
    );
    expect(resolved).toMatchObject({ hit: true, damage: weapon.damage + 5 });
    expect(shot.state.units[P1].ppcCapacitors?.[ppc]).toBe('fired');
    expect(
      shot.events.reduce(applyEvent, charged).units[P1].ppcCapacitors?.[ppc],
    ).toBe('fired');
  });

  it('loses a charged PPC on an attack roll of 2', () => {
    const battle = duel(COLOSSUS, ATLAS, 9);
    const charged = nextTurn(fire(battle, battle.state, scripted()).state);
    const [ppc] = Object.keys(charged.units[P1].ppcCapacitors ?? {});
    const shot = fire(
      battle,
      charged,
      scripted([ppc]),
      new SequenceRandom([1, 1, ...Array(40).fill(3)]),
    );
    expect(shot.state.units[P1].componentDamage?.weaponsDestroyed).toContain(
      ppc,
    );
  });

  it('can explode a charged PPC that a critical hit finds', () => {
    const battle = duel(COLOSSUS, ATLAS, 9);
    const charged = nextTurn(fire(battle, battle.state, scripted()).state);
    const unit = charged.units[P1];
    // The side table the simulator rolls criticals on has no marks of its own.
    const bare = duel(COLOSSUS, ATLAS, 9).state.units[P1].criticalSlotManifest;
    expect(
      Object.values(criticalSlotsNow(unit, bare))
        .flat()
        .some((slot) => slot.explosionDamage === 15),
    ).toBe(true);
  });
});

describe('a simulated Quasimodo QSM-3D', () => {
  it('raises its Blue Shield against PPCs and rolls for it in the heat phase', () => {
    const battle = duel(QUASIMODO, COLOSSUS, 9);
    const turn = fire(battle, battle.state, scripted());
    expect(turn.state.units[P1].pendingBlueShieldOn).toBe(true);
    let state = nextTurn(turn.state);
    expect(state.units[P1].blueShieldOn).toBe(true);
    const cooled = heat(battle, state);
    expect(cooled.events.map((e) => e.type)).toContain(
      GameEventType.BlueShieldChecked,
    );
    expect(cooled.state.units[P1].blueShieldTurns).toBe(1);
    state = cooled.state;
    expect(state.units[P1].blueShieldBurnedOut).not.toBe(true);
  });

  it('takes half of a PPC hit while the shield is up', () => {
    const battle = duel(COLOSSUS, QUASIMODO, 9);
    const [ppc] = (battle.weapons.get(P1) ?? []).filter((w) =>
      w.name.includes('PPC'),
    );
    const shielded = (on: boolean) => {
      const state = {
        ...battle.state,
        units: {
          ...battle.state.units,
          [O1]: { ...battle.state.units[O1], blueShieldOn: on },
        },
      };
      return fire(battle, state, scripted([ppc.id])).of<IAttackResolvedPayload>(
        GameEventType.AttackResolved,
      )[0].damage;
    };
    expect(shielded(true)).toBe(Math.floor((shielded(false) ?? 0) / 2));
  });
});

describe('a simulated Archer ARC-7L in stealth armor', () => {
  it('switches it off where it stops nothing', () => {
    const battle = duel(ARCHER, ATLAS, 3);
    const turn = fire(battle, battle.state, scripted());
    expect(turn.of(GameEventType.StealthArmorSwitched)).toEqual([
      { unitId: P1, on: false },
    ]);
    expect(nextTurn(turn.state).units[P1].stealthArmorOn).toBe(false);
  });

  it('is harder to hit at long range while it is on', () => {
    const battle = duel(ATLAS, ARCHER, 17);
    const [lrm] = named(battle, P1, 'LRM 20');
    const [declared] = fire(
      battle,
      battle.state,
      scripted([lrm]),
    ).of<IAttackDeclaredPayload>(GameEventType.AttackDeclared);
    expect(declared.modifiers.map((m) => m.name)).toContainEqual(
      expect.stringMatching(/stealth/i),
    );
  });
});

describe('a simulated Atlas II with Artemis and ECM', () => {
  it('turns to ECCM when enemy ECM spoils its missiles', () => {
    const battle = duel(DEVLIN, NIGHTSTAR, 5);
    const missiles = (battle.weapons.get(P1) ?? [])
      .filter((w) => w.name.startsWith('MML'))
      .map((w) => w.id);
    const turn = fire(battle, battle.state, scripted(missiles));
    expect(turn.of(GameEventType.UnitOrderGiven)).toEqual([
      { unitId: P1, order: 'eccm' },
    ]);
    expect(nextTurn(turn.state).units[P1].ecmMode).toBe('eccm');
  });
});

describe('a simulated Hachiwara HCA-3T', () => {
  it('switches its vibroblade on beside an enemy, and heats by it', () => {
    const battle = duel(HACHIWARA, ATLAS, 1);
    const turn = fire(battle, battle.state, scripted());
    expect(turn.of(GameEventType.EquipmentSwitched)).toHaveLength(1);
    expect(heat(battle, turn.state).generated).toBe(7);
    expect(
      carriedPhysicalWeapons(turn.state.units[P1].criticalSlotManifest).map(
        (carried) => carried.attackType,
      ),
    ).toContain('vibroblade');
  });
});

describe('a simulated Templar with a RISC laser pulse module', () => {
  const shoot = (mode: string | undefined) => {
    const battle = duel(TEMPLAR, ATLAS, 6);
    const [laser] = named(battle, P1, 'Large Laser');
    const shot = fire(
      battle,
      battle.state,
      scripted([laser], mode ? { [laser]: mode } : undefined),
    );
    const [declared] = shot.of<IAttackDeclaredPayload>(
      GameEventType.AttackDeclared,
    );
    return {
      battle,
      laser,
      declared,
      shot,
      generated: heat(battle, shot.state, shot.events).generated ?? 0,
    };
  };

  it('pulses at -2 to hit for 2 more heat', () => {
    const direct = shoot(undefined);
    const pulse = shoot('Pulse');
    expect(pulse.declared.toHitNumber).toBe(direct.declared.toHitNumber - 2);
    expect(pulse.declared.weaponModes).toEqual({ [pulse.laser]: 'Pulse' });
    expect(pulse.generated).toBe(direct.generated + 2);
  });

  it('blows the module up on an attack roll of 2', () => {
    const battle = duel(TEMPLAR, ATLAS, 6);
    const [laser] = named(battle, P1, 'Large Laser');
    const shot = fire(
      battle,
      battle.state,
      scripted([laser], { [laser]: 'Pulse' }),
      new SequenceRandom([1, 1, ...Array(60).fill(3)]),
    );
    expect(shot.of(GameEventType.DamageApplied)).toEqual([
      expect.objectContaining({ unitId: P1, damage: 2 }),
    ]);
    expect(shot.state.units[P1].componentDamage?.weaponsDestroyed).toContain(
      laser,
    );
  });

  it('is pulsed by a computer that picks fire modes', () => {
    // Far enough that the -2 is worth the module's risk.
    const battle = duel(TEMPLAR, ATLAS, 12);
    const declared = fire(
      battle,
      battle.state,
      veteran(),
    ).of<IAttackDeclaredPayload>(GameEventType.AttackDeclared);
    expect(
      declared.some(
        (shot) => Object.values(shot.weaponModes ?? {})[0] === 'Pulse',
      ),
    ).toBe(true);
  });
});
