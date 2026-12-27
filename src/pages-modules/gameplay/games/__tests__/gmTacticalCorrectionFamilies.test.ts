import { act, renderHook } from '@testing-library/react';

import type { IAdaptedUnit } from '@/engine/types';
import type { GmTacticalCommandId } from '@/lib/interventions';
import type {
  IGameEvent,
  IGameSession,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  GmCombatInterventionCorrection,
  IGmCombatInterventionDomainPayload,
  IGmCombatInterventionState,
} from '@/types/interventions';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { takenBack } from '@/components/gameplay/TacticalActionDock/gmEquipmentChoices';
import { currentValueCorrection } from '@/components/gameplay/TacticalActionDock/gmPlannedCorrection';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import { recordPayload } from '@/engine/__tests__/recordHit';
import { GameEngine } from '@/engine/GameEngine';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { applyGmCombatProjectedEffects } from '@/lib/interventions/GmCombatInterventionProjection';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { useGmTacticalInterventionSurface } from '../gmTacticalInterventionSurface';

const ARMOR = { head: 9, center_torso: 20, center_torso_rear: 6, left_arm: 10 };
const STRUCTURE = { head: 3, center_torso: 16, left_arm: 8 };
const OBJECTIVE: IObjectiveMarker = {
  id: 'objective-1',
  hexKey: '1,0',
  objectiveType: 'capture',
  owningSide: 'neutral',
  controlSide: 'neutral',
  controlRule: 'sole-occupancy',
  holdTurnsRequired: 3,
  holdProgress: 0,
};
const SIDES = [
  ['a', GameSide.Player, 0, 3],
  ['c', GameSide.Player, 2, 2],
  ['b', GameSide.Opponent, 0, -3],
] as const;

const unit = ([id, side, q, r]: (typeof SIDES)[number]) =>
  ({
    id,
    side,
    position: { q, r },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { ...ARMOR },
    structure: { ...STRUCTURE },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: 'pending',
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  }) as unknown as IAdaptedUnit;

const UNITS = SIDES.map(unit);
const BIN = 'left_torso-0-ac-20-ammo';
const GAME_UNITS = SIDES.map(([id, side]) => ({
  ...(id === 'a' && {
    ammoConstruction: [
      {
        binId: BIN,
        weaponType: 'ac-20',
        location: 'left_torso',
        maxRounds: 5,
        damagePerRound: 20,
        isExplosive: true,
      },
    ],
  }),
  id,
  side,
  name: `Unit ${id.toUpperCase()}`,
  unitRef: id,
  pilotRef: 'default',
  gunnery: 4,
  piloting: 5,
}));

function liveBattle(units = UNITS) {
  return new GameEngine({
    seed: 3,
    mapRadius: 5,
  }).createInteractiveSession(units.slice(0, 2), units.slice(2), GAME_UNITS);
}

/** Objectives ride the GameCreated event, so put one there and restore. */
function battleWithObjective() {
  const session = liveBattle().getSession();
  const events = session.events.map((event) =>
    event.type === GameEventType.GameCreated
      ? {
          ...event,
          payload: {
            ...event.payload,
            objectives: { [OBJECTIVE.hexKey]: OBJECTIVE },
          },
        }
      : event,
  ) as IGameEvent[];
  return InteractiveSession.fromLocalSessionWithUnits(
    hydrateGameSessionFromEvents(
      session.id,
      JSON.parse(JSON.stringify(events)),
    ),
    UNITS,
  );
}

const ctx: ITacticalCommandContext = {
  activeUnitId: 'a',
  selectedUnitId: 'a',
  targetUnitId: null,
  hoveredHex: null,
  phase: GamePhase.Movement,
  canAct: true,
};

function request(commandId: GmTacticalCommandId) {
  return {
    commandId,
    ctx,
    command: {
      id: commandId,
      category: 'gm' as const,
      label: commandId,
      phaseConstraints: [GamePhase.Movement],
      requiresConfirmation: true,
      undoable: true,
      availability: () => ({ available: true as const }),
      commit: () => ({ actionId: 'gm-intervention.preview' }),
    },
  };
}

function mount(engine = liveBattle(), networked = false) {
  const setSession = jest.fn();
  const hook = renderHook(() =>
    useGmTacticalInterventionSurface({
      enabled: true,
      session: engine.getSession(),
      interactiveSession: engine,
      networked,
      setSession,
    }),
  );
  const preview = (
    commandId: GmTacticalCommandId,
    correction?: GmCombatInterventionCorrection,
  ) => hook.result.current!.preview({ ...request(commandId), correction });
  const approve = (value: ReturnType<typeof preview>) => {
    // The ledger's pure projection has to end where the engine's event does.
    const projected = applyGmCombatProjectedEffects(
      engine.getState() as IGmCombatInterventionState,
      (value.domainPayload as IGmCombatInterventionDomainPayload)
        .projectedEffects,
    );
    act(() => {
      expect(hook.result.current!.approve?.(value)).toMatchObject({
        status: 'approved',
        appended: true,
      });
    });
    const after = engine.getState();
    expect(projected.units).toEqual(after.units);
    expect(projected.objectives).toEqual(after.objectives);
    const order = (state: typeof after) => [
      state.initiativeWinner,
      state.firstMover,
      state.activationIndex,
    ];
    expect(order(projected)).toEqual(order(after));
    const last = engine.getSession().events.at(-1)!;
    expect(last.type).toBe(GameEventType.GmCorrectionApplied);
    expect(JSON.stringify(last)).not.toContain(value.privateMetadata!.reason);
    return last.payload;
  };
  return { engine, preview, approve, setSession, result: hook.result };
}

describe('GM damage, initiative, rescue and objective corrections', () => {
  it('sets armor and structure at one location', () => {
    const { engine, preview, approve } = mount();
    expect(preview('gm.set-damage')).toMatchObject({
      status: 'blocked',
      reason: 'Enter a value that differs from the current one.',
    });
    const value = preview('gm.set-damage', {
      family: 'damage-critical',
      unitId: 'a',
      armor: { left_arm: 4 },
      structure: { left_arm: 5 },
    });
    expect(value.status).toBe('ready');
    expect(value.publicEffect?.summary).toBe(
      'Unit A · Left Arm: armor 4, structure 5',
    );
    expect(approve(value)).toMatchObject({
      family: 'damage',
      unitId: 'a',
      location: 'left_arm',
      armor: 4,
      structure: 5,
    });
    engine.advancePhase();
    expect(engine.getState().units.a.armor).toEqual({ ...ARMOR, left_arm: 4 });
    expect(engine.getState().units.a.structure).toEqual({
      ...STRUCTURE,
      left_arm: 5,
    });
  });

  it('keeps one torso structure across front and rear', () => {
    const { engine, preview, approve } = mount();
    approve(
      preview('gm.set-damage', {
        family: 'damage-critical',
        unitId: 'a',
        armor: { center_torso_rear: 2 },
        structure: { center_torso: 11 },
      }),
    );
    expect(engine.getState().units.a.armor.center_torso_rear).toBe(2);
    expect(engine.getState().units.a.structure.center_torso).toBe(11);
  });

  it('shows why the engine refuses a damage value', () => {
    const { engine, preview } = mount();
    const events = engine.getSession().events.length;
    const value = preview('gm.set-damage', {
      family: 'damage-critical',
      unitId: 'a',
      armor: { left_arm: -1 },
      structure: { left_arm: 8 },
    });
    expect(value.status).toBe('blocked');
    expect(value.reason).toBe('Armor must be a whole number, 0 to 10.');
    expect(engine.getSession().events).toHaveLength(events);
  });

  it('corrects no battle with hidden information, which its game master plays', () => {
    const engine = liveBattle();
    const held = engine.getSession();
    jest.spyOn(engine, 'getSession').mockReturnValue({
      ...held,
      config: { ...held.config, fogOfWar: true },
    });
    expect(mount(engine).preview('gm.set-heat-ammo')).toMatchObject({
      status: 'blocked',
      reason: 'A battle with hidden information takes no corrections.',
    });
  });

  it('sets the rounds of one ammunition bin', () => {
    const { engine, preview, approve } = mount();
    const bin = engine.getState().units.a.ammoState![BIN];
    const rounds = (remainingRounds: number) => ({
      family: 'heat-ammo' as const,
      unitId: 'a',
      ammoState: { [BIN]: { ...bin, remainingRounds } },
    });
    expect(preview('gm.set-heat-ammo', rounds(6))).toMatchObject({
      status: 'blocked',
      reason: 'Rounds must be a whole number, 0 to 5.',
    });
    const value = preview('gm.set-heat-ammo', rounds(1));
    expect(value.status).toBe('ready');
    expect(value.publicEffect?.summary).toBe(
      'Unit A · Ammo: AC/20, Left Torso: 1 round',
    );
    expect(approve(value)).toMatchObject({
      family: 'ammo',
      unitId: 'a',
      binId: BIN,
      remainingRounds: 1,
    });
    engine.advancePhase();
    expect(engine.getState().units.a.ammoState![BIN]).toEqual({
      ...bin,
      remainingRounds: 1,
    });
  });

  it('sets heat and the rounds of a bin under one approval', () => {
    const { engine, preview, approve } = mount();
    const bin = engine.getState().units.a.ammoState![BIN];
    const both = (heat: number, remainingRounds: number) => ({
      family: 'heat-ammo' as const,
      unitId: 'a',
      heat,
      ammoState: { [BIN]: { ...bin, remainingRounds } },
    });
    const recorded = () =>
      engine
        .getSession()
        .events.filter(({ type }) => type === GameEventType.GmCorrectionApplied)
        .map(({ payload }) => payload);
    const value = preview('gm.set-heat-ammo', both(9, 2));
    expect(value.publicEffect?.summary).toBe(
      'Unit A · Heat: 9 · Ammo: AC/20, Left Torso: 2 rounds',
    );
    approve(value);
    const done = [
      { family: 'heat', unitId: 'a', heat: 9 },
      { family: 'ammo', unitId: 'a', binId: BIN, remainingRounds: 2 },
    ];
    expect(recorded()).toMatchObject(done);

    // Either value alone can stop both, and neither is then recorded.
    for (const wrong of [both(-1, 1), both(4, 6)])
      expect(preview('gm.set-heat-ammo', wrong).status).toBe('blocked');
    expect(recorded()).toMatchObject(done);

    // One that stays as it is neither stops the other nor is recorded.
    const heatOnly = preview('gm.set-heat-ammo', both(4, 2));
    expect(heatOnly.publicEffect?.summary).toBe('Unit A · Heat: 4');
    approve(heatOnly);
    expect(recorded()).toMatchObject([
      ...done,
      { family: 'heat', unitId: 'a', heat: 4 },
    ]);
    expect(preview('gm.set-heat-ammo', both(4, 2)).reason).toBe(
      'Enter a value that differs from the current one.',
    );
  });

  it('starts a unit without heat at its first bin', () => {
    const session = liveBattle().getSession();
    const { units } = session.currentState;
    const vehicle: IGameSession = {
      ...session,
      currentState: {
        ...session.currentState,
        units: {
          ...units,
          a: {
            ...units.a,
            combatState: { kind: 'vehicle' },
          } as IUnitGameState,
        },
      },
    };
    expect(currentValueCorrection(vehicle, 'gm.set-heat-ammo', ctx)).toEqual({
      family: 'heat-ammo',
      unitId: 'a',
      ammoState: { [BIN]: units.a.ammoState![BIN] },
    });
  });

  it('sets who won initiative and who moves first', () => {
    const { engine, preview, approve } = mount();
    engine.advancePhase();
    const { initiativeWinner } = engine.getState();
    const other =
      initiativeWinner === GameSide.Player
        ? GameSide.Opponent
        : GameSide.Player;
    const value = preview('gm.set-initiative', {
      family: 'turn-order',
      initiativeWinner: other,
      firstMover: other,
    });
    expect(value.reason).toBeUndefined();
    expect(value.status).toBe('ready');
    expect(approve(value)).toMatchObject({
      family: 'initiative',
      winner: other,
      firstMover: other,
    });
    engine.advancePhase();
    expect(engine.getState()).toMatchObject({
      initiativeWinner: other,
      firstMover: other,
    });
  });

  it('marks a unit rescued, and refuses it a second time', () => {
    const { engine, preview, approve } = mount();
    const value = preview('gm.set-lifecycle');
    expect(value.status).toBe('ready');
    expect(value.publicEffect?.summary).toBe(
      'Unit A · Rescued from the battlefield',
    );
    expect(approve(value)).toMatchObject({ family: 'rescue', unitId: 'a' });
    engine.advancePhase();
    expect(engine.getState().units.a).toMatchObject({
      hasRetreated: true,
      destroyed: false,
    });
    expect(preview('gm.set-lifecycle')).toMatchObject({
      status: 'blocked',
      reason: 'This unit has left the battle.',
    });
  });

  it('sets the controller and turns held of an objective', async () => {
    const { engine, preview, approve } = mount(await battleWithObjective());
    const value = preview('gm.set-objective', {
      family: 'objective-state',
      objectiveId: OBJECTIVE.id,
      patch: { controlSide: 'opponent', holdProgress: 2 },
    });
    expect(value.status).toBe('ready');
    expect(value.publicEffect?.summary).toBe(
      'Objective: Opponent holds it, 2 turns held',
    );
    expect(approve(value)).toMatchObject({
      family: 'objective',
      objectiveId: OBJECTIVE.id,
      controlSide: 'opponent',
      holdProgress: 2,
    });
    engine.advancePhase();
    expect(engine.getState().objectives?.[OBJECTIVE.hexKey]).toMatchObject({
      controlSide: 'opponent',
      holdProgress: 2,
    });
  });

  it('gives back what an attack took and records the ruling', () => {
    const battle = liveBattle();
    const attackSequence = battle.getSession().events.length;
    const record = (type: GameEventType, payload: object) =>
      recordEvent(
        battle,
        ({ id, currentState: { turn, phase } }, sequence) =>
          ({
            id: `${type}-${sequence}`,
            gameId: id,
            timestamp: '2026-12-25T00:00:00.000Z',
            sequence,
            turn,
            phase,
            type,
            payload,
          }) as IGameEvent,
      );
    record(GameEventType.AttackResolved, {
      attackerId: 'b',
      targetId: 'a',
      weaponId: 'laser',
      roll: 8,
      toHitNumber: 7,
      hit: true,
      location: 'left_arm',
      damage: 12,
    });
    record(GameEventType.DamageApplied, {
      unitId: 'a',
      location: 'left_arm',
      damage: 12,
      armorRemaining: 0,
      structureRemaining: 6,
      locationDestroyed: false,
    });
    const { engine, preview, approve } = mount(battle);
    expect(preview('gm.correct-attack')).toMatchObject({
      status: 'blocked',
      reason: 'Change what the attack did. This is how it stands.',
    });
    const value = preview('gm.correct-attack', {
      family: 'attack-resolution',
      unitId: 'a',
      attackerId: 'b',
      attackSequence,
      weaponId: 'laser',
      hit: false,
      was: { hit: true, location: 'left_arm', damage: 12 },
      changes: [{ location: 'left_arm', armor: 10, structure: 8 }],
    });
    expect(value.status).toBe('ready');
    expect(value.publicEffect?.summary).toBe(
      'Unit A · Attack by Unit B: Miss instead of 12 points at Left Arm',
    );
    expect(approve(value)).toMatchObject({ family: 'attack', hit: false });
    engine.advancePhase();
    expect(engine.getState().units.a.armor).toEqual(ARMOR);
  });

  it('restores what a critical hit destroyed', () => {
    expect(mount().preview('gm.restore-equipment')).toMatchObject({
      status: 'blocked',
      reason: expect.stringMatching(/^No critical hit of this battle/),
    });
    const battle = liveBattle();
    const hitSequence = recordPayload(
      battle,
      GameEventType.CriticalHitResolved,
      {
        unitId: 'a',
        location: 'left_arm',
        slotIndex: 5,
        componentType: 'jump_jet',
        componentName: 'Jump Jet',
        effect: 'Jump jet destroyed',
        destroyed: true,
      },
    );
    const { engine, preview, approve } = mount(battle);
    // Nothing is chosen for the game master.
    expect(preview('gm.restore-equipment')).toMatchObject({
      status: 'blocked',
      reason: 'Choose the critical hit to take back.',
    });
    const value = preview(
      'gm.restore-equipment',
      takenBack(battle.getSession(), 'a', hitSequence),
    );
    expect(value.status).toBe('ready');
    expect(value.publicEffect?.summary).toBe(
      'Unit A · Jump Jet, Left Arm: hit taken back',
    );
    expect(approve(value)).toMatchObject({ family: 'equipment', hitSequence });
    engine.advancePhase();
    expect(engine.getState().units.a.componentDamage?.jumpJetsDestroyed).toBe(
      0,
    );
  });

  it('says when no attack of this turn can be corrected', () => {
    const { preview } = mount();
    expect(preview('gm.correct-attack')).toMatchObject({
      status: 'blocked',
      reason: expect.stringMatching(/^No attack of this turn/),
      conflicts: [],
    });
  });

  it('says a battle without objectives has none', () => {
    const { preview } = mount();
    expect(preview('gm.set-objective')).toMatchObject({
      status: 'blocked',
      reason: 'This battle has no objectives.',
      conflicts: [],
    });
  });
});

describe('heat and position corrections', () => {
  it('writes the entered heat as an event, without the private reason', () => {
    const { engine, preview, approve, setSession } = mount();
    // The present value changes nothing, so it cannot be approved.
    expect(preview('gm.set-heat-ammo')).toMatchObject({
      status: 'blocked',
      reason: 'Enter a value that differs from the current one.',
    });
    const value = preview('gm.set-heat-ammo', {
      family: 'heat-ammo',
      unitId: 'a',
      heat: 9,
    });
    expect(value.status).toBe('ready');
    approve(value);
    expect(engine.getState().units.a.heat).toBe(9);
    expect(setSession).toHaveBeenCalledWith(engine.getSession());
  });

  it('says in one sentence why a unit without locations has no damage to set', () => {
    const bare = { ...UNITS[0], armor: {}, structure: {} };
    const { preview } = mount(liveBattle([bare, ...UNITS.slice(1)]));
    expect(preview('gm.set-damage')).toMatchObject({
      status: 'blocked',
      reason: 'Select a unit that has armor or troopers.',
      conflicts: [],
    });
  });

  it('moves the unit to the entered hex and facing', () => {
    const { engine, preview, result } = mount();
    const value = preview('gm.set-position-facing', {
      family: 'reposition-facing',
      unitId: 'a',
      position: { q: 1, r: 1 },
      facing: Facing.South,
    });
    act(() => {
      expect(result.current!.approve?.(value).status).toBe('approved');
    });
    expect(engine.getState().units.a).toMatchObject({
      position: { q: 1, r: 1 },
      facing: Facing.South,
      secondaryFacing: Facing.South,
    });
  });

  it('refuses a correction in a battle shared with a peer', () => {
    const { engine, preview, result } = mount(liveBattle(), true);
    const before = engine.getSession().events.length;
    const value = preview('gm.set-heat-ammo', {
      family: 'heat-ammo',
      unitId: 'a',
      heat: 9,
    });
    expect(value).toMatchObject({
      status: 'blocked',
      reason: 'Corrections work only in a battle played on this device.',
    });
    act(() => {
      expect(
        result.current!.approve?.({ ...value, status: 'ready' }).status,
      ).toBe('blocked');
    });
    expect(engine.getSession().events).toHaveLength(before);
  });
});
