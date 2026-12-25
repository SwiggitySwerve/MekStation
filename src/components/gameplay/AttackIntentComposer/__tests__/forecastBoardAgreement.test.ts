import type { IGameSession, IWeaponStatus } from '@/types/gameplay';

import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { forecastByWeaponId } from '@/lib/battle-session/planning/attackForecast';
import { combatProjectionForAttackTarget } from '@/lib/battle-session/planning/combatPlan';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import {
  battleAim,
  battleShooter,
  battleGunTargets,
  battleWeaponPreview,
  numberVisibleTargets,
} from '../../compactBattle/battleAim';
import { buildCoverShotPreviewModel } from '../../HexMapDisplay/CoverShotPreview.model';

// MegaMek 48fcb2f64 ComputeAbilityMods.java:267-279, Compute.java:3214-3295.
// MekStation v1, CAMPAIGN-HOUSE-RULES.md:21-22. Cover and pilot wounds
// follow the active session even while the UI's grid is being rebuilt.
const weapon: IWeaponStatus = {
  id: 'first',
  name: 'Medium Laser',
  location: 'right_arm',
  heat: 3,
  damage: 5,
  destroyed: false,
  firedThisTurn: false,
  ranges: { short: 3, medium: 6, long: 9 },
};

function encounter(): IGameSession {
  const front = { q: 0, r: -2 };
  const side = { q: 1, r: -2 };
  let session = createGameSession(
    { mapRadius: 6, turnLimit: 0, optionalRules: [], victoryConditions: [] },
    [
      baseGameUnit({ id: 'attacker', unitType: UnitType.BATTLEMECH }),
      baseGameUnit({
        id: 'a',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
      }),
      baseGameUnit({
        id: 'b',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
        abilities: ['tm_forest_ranger'],
      }),
    ],
    {
      hexTerrain: [
        {
          coordinate: front,
          features: [{ type: TerrainType.Water, level: 1 }],
          elevation: 0,
        },
        {
          coordinate: side,
          features: [{ type: TerrainType.LightWoods, level: 1 }],
          elevation: 0,
        },
      ],
    },
  );
  session = advancePhase(rollInitiative(startGame(session, GameSide.Player)));
  for (const [unitId, to] of Object.entries({
    attacker: { q: 0, r: 0 },
    a: front,
    b: side,
  })) {
    const movement = createMovementDeclaredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      unitId,
      from: session.currentState.units[unitId].position,
      to,
      facing: unitId === 'attacker' ? Facing.North : Facing.South,
      movementType:
        unitId === 'b' ? MovementType.Walk : MovementType.Stationary,
      mpUsed: 0,
      heatGenerated: 0,
      path: [to],
      options: { hexesMoved: 0, hullDownEntryAttempt: unitId === 'a' },
    });
    session = appendEvent(session, movement);
    session = appendEvent(
      session,
      createMovementLockedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        unitId,
      ),
    );
  }
  session = appendEvent(
    session,
    createPilotHitEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      'attacker',
      2,
      2,
      'head_hit',
      true,
      true,
    ),
  );
  return advancePhase(session);
}

function rows(session: IGameSession, grid = true) {
  return forecastByWeaponId(
    {
      focusedTargetId: 'b',
      composedTwist: null,
      assignments: [
        { weaponId: 'first', targetId: 'a' },
        { weaponId: 'second', targetId: 'b' },
      ],
    },
    {
      active: true,
      unit: session.currentState.units.attacker,
      attackerId: 'attacker',
      weapons: [weapon, { ...weapon, id: 'second' }],
      session,
      grid: grid ? createRecoveredGridFromSession(session) : null,
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
}

it('charges Forest Ranger alongside woods on the secondary target only', () => {
  const forecast = rows(encounter());
  expect(forecast.get('first')).toMatchObject({
    finalToHit: 8,
    hitProbability: 42,
  });
  expect(forecast.get('second')).toMatchObject({
    finalToHit: 9,
    hitProbability: 28,
  });
});

it('uses recorded terrain without an attached grid, including the current overrides', () => {
  const session = encounter();
  const forecast = rows(session, false);
  expect(forecast.get('first')).toMatchObject({
    finalToHit: 8,
    hitProbability: 42,
  });
  expect(forecast.get('second')).toMatchObject({
    finalToHit: 9,
    hitProbability: 28,
  });
  const currentState = {
    ...session.currentState,
    terrainOverrides: {
      '0,-2': { hex: { q: 0, r: -2 }, terrain: 'clear', elevation: 0 },
      '1,-2': { hex: { q: 1, r: -2 }, terrain: 'clear', elevation: 0 },
    },
  };
  const cleared = rows({ ...session, currentState }, false);
  expect(cleared.get('first')?.finalToHit).toBe(6);
  expect(cleared.get('second')?.finalToHit).toBe(7);
});

it('rebuilds the same planning projection while the map is detached', () => {
  const session = encounter();
  const selected = {
    id: 'attacker',
    state: session.currentState.units.attacker,
    unit: session.units[0],
  };
  const projection = combatProjectionForAttackTarget({
    selected,
    targetUnitId: 'a',
    session,
    grid: null,
    unitWeaponStatuses: [weapon],
  });
  expect(projection?.toHitNumber).toBe(8);
  expect(projection?.targetHullDownModifier).toBe(2);
});

it('charges a second target after a shot at a hex, as the engine does', () => {
  const start = encounter();
  const session = appendEvent(start, {
    ...createEventBase(
      start.id,
      start.events.length,
      GameEventType.HexAttackDeclared,
      start.currentState.turn,
      GamePhase.WeaponAttack,
      'attacker',
    ),
    payload: {
      attackerId: 'attacker',
      hex: { q: 1, r: -2 },
      targetKind: 'woods',
      range: 2,
      weaponAttacks: [
        {
          weaponId: 'third',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          toHitNumber: 4,
        },
      ],
    },
  });
  expect(rows(session).get('first')?.finalToHit).toBe(9);
  expect(commit(session, true)).toMatchObject({ payload: { toHitNumber: 9 } });
});

function commit(session: IGameSession, attachGrid: boolean) {
  const mount = {
    id: weapon.id,
    name: weapon.name,
    location: weapon.location,
    heat: 3,
    damage: 5,
    destroyed: false,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    minRange: 0,
    ammoPerTon: -1,
  };
  return declareInteractiveSessionAttackGroup({
    session,
    attackerId: 'attacker',
    targetId: 'a',
    weaponIds: [mount.id],
    weaponsByUnit: new Map([['attacker', [mount]]]),
    grid: attachGrid ? createRecoveredGridFromSession(session) : undefined,
  }).events.at(-1);
}

it('commits the same recorded cover with and without a live board', () => {
  const session = encounter();
  const expected = {
    type: GameEventType.AttackDeclared,
    payload: { toHitNumber: 8 },
  };
  expect(commit(session, true)).toMatchObject(expected);
  expect(commit(session, false)).toMatchObject(expected);
});

it('cannot use a detached view to bypass fog visibility checks', () => {
  const session = encounter();
  const fogged = { ...session, config: { ...session.config, fogOfWar: true } };
  expect(commit(fogged, false)).toMatchObject({
    type: GameEventType.AttackInvalid,
    payload: { reason: 'TargetNotVisible' },
  });
});

describe('compact firing preview uses the composing actor and the focused target', () => {
  const session = encounter();
  const actor = 'attacker';
  const context = {
    active: true,
    attackerId: actor,
    unit: session.currentState.units[actor],
    weapons: [weapon, { ...weapon, id: 'second' }],
    session,
    grid: createRecoveredGridFromSession(session),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
    viewerTokens: session.units.map((unit) =>
      unitStateToToken(unit.id, session.currentState.units[unit.id], unit),
    ),
  };
  const intent = {
    focusedTargetId: 'b',
    composedTwist: null,
    assignments: [
      { weaponId: 'first', targetId: 'a' },
      { weaponId: 'second', targetId: 'b' },
    ],
  };
  it('prices one mount against each visible target without reassigning the draft', () => {
    const shooter = battleShooter(actor, context)!;
    expect(shooter.targets.map((t) => t.unitId)).toEqual(['a', 'b']);
    const choices = battleGunTargets(shooter, intent, 'second');
    expect(choices.get('a')?.option).toMatchObject({
      weaponId: 'second',
      toHitNumber: 8,
    });
    expect(choices.get('b')?.option).toMatchObject({
      weaponId: 'second',
      toHitNumber: 9,
    });
    expect(intent.assignments.map((a) => a.targetId)).toEqual(['a', 'b']);
    expect(battleGunTargets(shooter, intent, 'unknown').size).toBe(0);
  });
  it('opens on the first ready mount with a real shot and honors a manual choice even when blocked', () => {
    const short = {
      ...weapon,
      id: 'close',
      ranges: { short: 1, medium: 1, long: 1 },
    };
    const shooter = battleShooter(actor, {
      ...context,
      weapons: [
        short,
        { ...weapon, id: 'spent', firedThisTurn: true },
        { ...weapon, id: 'empty', ammoRemaining: 0 },
        ...context.weapons,
      ],
    })!;
    const fresh = { ...intent, assignments: [], focusedTargetId: null };
    const preview = battleWeaponPreview(shooter, fresh);
    expect(preview.weaponId).toBe('first');
    expect([...preview.choices.keys()]).toEqual(['a', 'b']);
    expect(preview.choices.get('a')?.option.weaponId).toBe('first');
    expect(battleWeaponPreview(shooter, fresh, 'close')).toEqual({
      weaponId: 'close',
      choices: new Map(),
    });
    expect(battleWeaponPreview(shooter, intent).weaponId).toBe('second');
    expect(fresh.assignments).toEqual([]);
    expect(fresh.focusedTargetId).toBeNull();
    expect(battleWeaponPreview({ ...shooter, targets: [] }, fresh)).toEqual({
      weaponId: 'close',
      choices: new Map(),
    });
  });
  it('keeps the gun controls bound to the active shooter and removes ghost or destroyed targets', () => {
    expect(battleShooter('another', context)).toBeUndefined();
    expect(battleShooter(null, context)).toBeUndefined();
    for (const flags of [
      { fogStatus: 'hidden' as const },
      { fogStatus: 'lastKnown' as const },
      { isDestroyed: true },
    ]) {
      const viewerTokens = context.viewerTokens.map((t) =>
        t.unitId === 'b' ? { ...t, ...flags } : t,
      );
      const shooter = battleShooter(actor, { ...context, viewerTokens })!;
      expect(shooter.targets.map((t) => t.unitId)).toEqual(['a']);
      expect(battleGunTargets(shooter, intent, 'second').has('b')).toBe(false);
    }
    expect(
      battleShooter(actor, {
        ...context,
        session: { ...session, config: { ...session.config, fogOfWar: true } },
        viewerTokens: context.viewerTokens.map((t) => ({
          ...t,
          fogStatus: undefined,
        })),
      }),
    ).toBeUndefined();
  });
  it('numbers visible enemies before ranking, retains numbers across fog changes and leaves hidden identities out', () => {
    const shooter = battleShooter(actor, context)!;
    const hidden = battleShooter(actor, {
      ...context,
      viewerTokens: context.viewerTokens.map((t) =>
        t.unitId === 'a' ? { ...t, fogStatus: 'lastKnown' as const } : t,
      ),
    })!;
    const first = numberVisibleTargets(hidden.targets);
    expect(Array.from(first)).toEqual([['b', 1]]);
    const both = numberVisibleTargets(shooter.targets, first);
    expect(both.get('a')).toBe(2);
    expect(both.get('b')).toBe(1);
    expect(Array.from(numberVisibleTargets(hidden.targets, both))).toEqual([
      ['b', 1],
    ]);
    expect(numberVisibleTargets([...shooter.targets].reverse(), both)).toEqual(
      both,
    );
    expect(Array.from(first)).toEqual([['b', 1]]);
  });
  it('uses the assigned secondary roll, even though a different primary is locked', () => {
    const aim = battleAim(actor, intent, context);
    expect(aim?.projection.forecasts.get('first')?.finalToHit).toBe(8);
    expect(aim?.projection.forecasts.get('second')?.finalToHit).toBe(9);
    expect(aim?.combat?.weaponRangeOptions.map((w) => w.weaponId)).toEqual([
      'second',
    ]);
    expect(buildCoverShotPreviewModel(aim?.combat)).toMatchObject({
      kind: 'shot',
      target: session.currentState.units.b.position,
      targetNumber: 9,
      terrain: { label: 'Woods', penalty: 1 },
    });
  });
  it('shows the same roll as the ready weapon before assignment', () => {
    const aim = battleAim(
      actor,
      { ...intent, assignments: [], focusedTargetId: 'a' },
      context,
    );
    expect(aim?.preview.get('first')?.finalToHit).toBe(8);
    expect(buildCoverShotPreviewModel(aim?.combat)).toMatchObject({
      kind: 'shot',
      targetNumber: 8,
      cover: { penalty: 2 },
    });
  });
  it('does not substitute another actor or target, or a stale hidden contact', () => {
    expect(battleAim('another', intent, context)).toBeUndefined();
    expect(battleAim(null, intent, context)).toBeUndefined();
    expect(
      battleAim(actor, intent, { ...context, active: false }),
    ).toBeUndefined();
    expect(
      battleAim(actor, { ...intent, focusedTargetId: null }, context),
    ).toBeUndefined();
    for (const fogStatus of ['hidden', 'lastKnown'] as const) {
      const viewerTokens = context.viewerTokens.map((t) =>
        t.unitId === 'b'
          ? { ...t, fogStatus, lastKnownPosition: { q: -2, r: -3 } }
          : t,
      );
      expect(
        battleAim(actor, intent, { ...context, viewerTokens }),
      ).toBeUndefined();
    }
    expect(
      battleAim(actor, intent, { ...context, viewerTokens: undefined }),
    ).toBeUndefined();
  });
});
