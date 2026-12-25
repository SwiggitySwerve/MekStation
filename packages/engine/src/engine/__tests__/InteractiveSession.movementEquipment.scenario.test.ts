/**
 * Movement equipment in a player's battle: catalog units, the compendium
 * adapter, then `InteractiveSession`.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import { computeHeatAccounting } from '@/simulation/runner/phases/postCombatHeatAccounting';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '@/utils/gameplay/environmentalModifiers';
import {
  createHeatGeneratedEvent,
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
} from '@/utils/gameplay/gameEvents';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { readCatalogUnit } from './catalogBattle';
import { recordEvent } from './recordEvent';

const TARGET = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 75 tons, walk 4, Triple Strength Myomer in its critical slots. */
const TSM_MEK = 'battlemechs/5-civil-war/advanced/Marauder MAD-6L';
/** 30 tons, 8 jump jets and a partial wing; the catalog jump is 8. */
const WING_MEK = 'battlemechs/5-civil-war/standard/Spider SDR-8X';
/** 75 tons, 3 jump jets and a partial wing; the catalog jump 4 counts it. */
const WING_COUNTED_MEK = 'battlemechs/6-dark-age/experimental/Jade Hawk JHK-03';

function adapted(file: string, side: GameSide, id: string): IAdaptedUnit {
  const unit = adaptUnitFromData(readCatalogUnit(file), { side });
  if (!unit) throw new Error(`Unit did not load: ${file}`);
  return { ...unit, id };
}

const pilot = (id: string, side: GameSide): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: id,
  gunnery: 4,
  piloting: 5,
});

/** A battle in its first movement phase, the two units ten hexes apart. */
function movementBattle(
  file: string,
  facts: Partial<IAdaptedUnit> = {},
  atmosphere?: IEnvironmentalConditions['atmosphere'],
) {
  const attacker = {
    ...adapted(file, GameSide.Player, 'attacker'),
    ...facts,
  };
  const session = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    createMinimalGrid(20),
    [attacker],
    [adapted(TARGET, GameSide.Opponent, 'target')],
    [pilot('attacker', GameSide.Player), pilot('target', GameSide.Opponent)],
    {},
    () => 4,
    [],
    ['elimination'],
    7,
    atmosphere && { ...DEFAULT_ENVIRONMENTAL_CONDITIONS, atmosphere },
  );
  while (session.getSession().currentState.phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  const record = (event: Parameters<typeof recordEvent>[1]): void =>
    recordEvent(session, event);
  const state = () => session.getSession().currentState.units.attacker;
  return {
    session,
    attacker,
    state,
    /** Record heat on the unit, as the heat phase does. */
    heatTo(heat: number): void {
      record((game, sequence) =>
        createHeatGeneratedEvent(
          game.id,
          sequence,
          game.currentState.turn,
          GamePhase.Movement,
          'attacker',
          heat,
          'weapons',
          heat,
        ),
      );
    },
    loseLeftLeg(): void {
      record((game, sequence) =>
        createDamageAppliedEvent({
          gameId: game.id,
          sequence,
          turn: game.currentState.turn,
          unitId: 'attacker',
          location: 'left_leg',
          damage: 30,
          armorRemaining: 0,
          structureRemaining: 0,
          locationDestroyed: true,
        }),
      );
    },
    loseJumpJet(): void {
      record((game, sequence) =>
        createCriticalHitResolvedEvent({
          gameId: game.id,
          sequence,
          turn: game.currentState.turn,
          phase: GamePhase.Movement,
          unitId: 'attacker',
          location: 'left_torso',
          slotIndex: 0,
          componentType: 'jump_jet',
          componentName: 'Jump Jet',
          effect: 'Jump jet destroyed',
          destroyed: true,
        }),
      );
    },
    /** Destroy the wing's three slots in one side torso. */
    loseWing(location: 'left_torso' | 'right_torso'): void {
      const slots = state().criticalSlotManifest?.[location] ?? [];
      for (const slot of slots.filter((s) => /wing/i.test(s.componentName))) {
        record((game, sequence) =>
          createCriticalHitResolvedEvent({
            gameId: game.id,
            sequence,
            turn: game.currentState.turn,
            phase: GamePhase.Movement,
            unitId: 'attacker',
            location,
            slotIndex: slot.slotIndex,
            componentType: slot.componentType,
            componentName: slot.componentName,
            effect: 'Equipment destroyed',
            destroyed: true,
          }),
        );
      }
    },
    /** The unit's heat after this turn's heat phase. */
    heatAfterHeatPhase(): number {
      while (session.getSession().currentState.phase !== GamePhase.End) {
        session.advancePhase();
      }
      return state().heat;
    },
    /** Move `hexes` straight ahead and return what the move recorded. */
    advance(hexes: number, movementType: MovementType): readonly IGameEvent[] {
      const { position, facing } = state();
      const from = session.getSession().events.length;
      session.applyMovement(
        'attacker',
        { q: position.q, r: position.r - hexes },
        facing,
        movementType,
      );
      return session.getSession().events.slice(from);
    },
  };
}

const types = (events: readonly IGameEvent[]) => events.map((e) => e.type);

describe('Triple Strength Myomer walking (BipedMek.java:192-201)', () => {
  it('walks 5 hexes at heat 9: walk 4, +2 for the myomer, -1 for heat', () => {
    const battle = movementBattle(TSM_MEK, { hasTSM: true });
    battle.heatTo(9);
    expect(types(battle.advance(5, MovementType.Walk))).toContain(
      GameEventType.MovementDeclared,
    );
  });

  it('runs 8 hexes at heat 9 and not 9', () => {
    const battle = movementBattle(TSM_MEK, { hasTSM: true });
    battle.heatTo(9);
    expect(types(battle.advance(9, MovementType.Run))).toContain(
      GameEventType.MovementInvalid,
    );
    expect(types(battle.advance(8, MovementType.Run))).toContain(
      GameEventType.MovementDeclared,
    );
  });

  it('gives no bonus at heat 8, nor to industrial myomer', () => {
    const cool = movementBattle(TSM_MEK, { hasTSM: true });
    cool.heatTo(8);
    expect(types(cool.advance(5, MovementType.Walk))).toContain(
      GameEventType.MovementInvalid,
    );
    const industrial = movementBattle(TSM_MEK, { hasTSM: false });
    industrial.heatTo(9);
    expect(types(industrial.advance(4, MovementType.Walk))).toContain(
      GameEventType.MovementInvalid,
    );
  });

  it('gives no bonus with a leg destroyed', () => {
    const battle = movementBattle(TSM_MEK, { hasTSM: true });
    battle.heatTo(9);
    battle.loseLeftLeg();
    const capability = battle.session.getMovementCapability('attacker');
    // One leg leaves 1 MP (BipedMek.java:143-146).
    expect(capability?.walkMP).toBe(1);
  });

  it('adds the bonus once however often the capability is resolved', () => {
    const battle = movementBattle(TSM_MEK, { hasTSM: true });
    battle.heatTo(9);
    const once = battle.session.getMovementCapability('attacker');
    expect(once).toMatchObject({ walkMP: 6, runMP: 9 });
    expect(
      resolveRuntimeMovementCapability(battle.state(), once ?? undefined),
    ).toEqual(once);
  });
});

describe('Partial wing jumping (Mek.java:1854-1862,1939-1984)', () => {
  /** Jump back `hexes`, away from the target. */
  const jump = (battle: ReturnType<typeof movementBattle>, hexes: number) =>
    battle.advance(-hexes, MovementType.Jump);

  it('jumps 10 with 8 jets on a light Mek, for 8 heat (Mek.java:2041-2046)', () => {
    const battle = movementBattle(WING_MEK);
    const [declared] = jump(battle, 10);
    expect(declared).toMatchObject({
      type: GameEventType.MovementDeclared,
      payload: { mpUsed: 10, heatGenerated: 8 },
    });
  });

  it('counts the wing once where the catalog jump already includes it', () => {
    const battle = movementBattle(WING_COUNTED_MEK);
    expect(battle.session.getMovementCapability('attacker')?.jumpMP).toBe(4);
    expect(types(jump(battle, 5))).toContain(GameEventType.MovementInvalid);
  });

  it('loses a hex for a destroyed jump jet, once', () => {
    const battle = movementBattle(WING_MEK);
    battle.loseJumpJet();
    const once = battle.session.getMovementCapability('attacker');
    expect(once?.jumpMP).toBe(9);
    expect(
      resolveRuntimeMovementCapability(battle.state(), once ?? undefined),
    ).toEqual(once);
    expect(types(jump(battle, 10))).toContain(GameEventType.MovementInvalid);
  });
});

describe('Partial wing heat capacity (Mek.java:1995-2008,2375-2385)', () => {
  it('sinks 3 more heat while a wing slot is good', () => {
    const whole = movementBattle(WING_MEK);
    whole.heatTo(30);
    expect(whole.heatAfterHeatPhase()).toBe(7);

    const oneSide = movementBattle(WING_MEK);
    oneSide.loseWing('left_torso');
    oneSide.heatTo(30);
    expect(oneSide.heatAfterHeatPhase()).toBe(7);

    const none = movementBattle(WING_MEK);
    none.loseWing('left_torso');
    none.loseWing('right_torso');
    none.heatTo(30);
    expect(none.heatAfterHeatPhase()).toBe(10);
  });

  it('gives the runner heat accounting the same capacity', () => {
    const battle = movementBattle(WING_MEK);
    battle.heatTo(30);
    const accounting = computeHeatAccounting({
      unit: battle.state(),
      unitId: 'attacker',
      declaredMovementHeat: 0,
    });
    expect(accounting.newHeat).toBe(7);
  });

  it('gives less jump and heat capacity in a thin atmosphere', () => {
    const battle = movementBattle(WING_MEK, {}, 'thin');
    expect(types(battle.advance(-10, MovementType.Jump))).toContain(
      GameEventType.MovementInvalid,
    );
    const [declared] = battle.advance(-9, MovementType.Jump);
    expect(declared).toMatchObject({ payload: { heatGenerated: 8 } });
    // With the jump's 8 that is 30: 20 sunk and 2 by the wing, not 3.
    battle.heatTo(22);
    expect(battle.heatAfterHeatPhase()).toBe(8);
  });
});
