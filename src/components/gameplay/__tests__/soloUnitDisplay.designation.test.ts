/**
 * Live solo sessions name each unit after its pilot ("MechWarrior 1",
 * "Opposing Pilot 1") and record no tonnage, while `unitRef` is the exact
 * stock design. The solo board, feed, targets and replay table name the
 * stock design and its mass, keep the pilot as the distinguishing cue, and
 * leave the recorded session untouched.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { IGameSession, IGameUnit, IUnitGameState } from '@/types/gameplay';

import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';

import {
  buildSoloTokens,
  enemyTargets,
  formatSoloHistoryEvent,
  unitNames,
} from '../soloBattle/soloBattleBoard.model';
import { reviewUnitRows } from '../soloReview/soloReviewModel';
import { soloUnitPresentation } from '../soloUnitDisplay';

type SessionUnit = Pick<
  IGameUnit,
  'id' | 'name' | 'side' | 'unitRef' | 'pilotRef' | 'structureByLocation'
> &
  Partial<Pick<IGameUnit, 'tonnage' | 'customUnitDefinition'>>;

function state(id: string, side: GameSide, q: number): IUnitGameState {
  return {
    id,
    side,
    unitType: 'BattleMech',
    position: { q, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

const PLAYER: SessionUnit = {
  id: 'player-0-locust-lct-1v',
  name: 'MechWarrior 1',
  side: GameSide.Player,
  unitRef: 'locust-lct-1v',
  pilotRef: 'pilot-1',
  structureByLocation: {},
};
const ENEMY: SessionUnit = {
  id: 'opponent-0-locust-lct-1v',
  name: 'Opposing Pilot 1',
  side: GameSide.Opponent,
  unitRef: 'locust-lct-1v',
  pilotRef: 'pilot-2',
  structureByLocation: {},
};

function sessionOf(units: readonly SessionUnit[]): IGameSession {
  return {
    id: 'solo',
    units,
    events: [],
    currentState: {
      units: Object.fromEntries(
        units.map((unit, index) => [unit.id, state(unit.id, unit.side, index)]),
      ),
    },
  } as unknown as IGameSession;
}

const FLAGS = {
  playerIds: new Set([PLAYER.id]),
  inspectedUnitId: null,
  activeUnitId: null,
  targetUnitId: null,
  validTargetIds: new Set<string>(),
};

function token(tokens: ReturnType<typeof buildSoloTokens>, id: string) {
  return tokens.find((item) => item.unitId === id) as unknown as Record<
    string,
    unknown
  >;
}

describe('solo unit presentation', () => {
  it('names the stock design and its mass for pilot-named sessions without tonnage', () => {
    const session = sessionOf([PLAYER, ENEMY]);
    const before = JSON.stringify(session);
    const tokens = buildSoloTokens(session, FLAGS);

    expect(token(tokens, PLAYER.id)).toMatchObject({
      name: 'Locust LCT-1V (MechWarrior 1)',
      designation: 'LL1',
      weightClass: WeightClass.LIGHT,
    });
    expect(token(tokens, ENEMY.id)).toMatchObject({
      name: 'Locust LCT-1V (Opposing Pilot 1)',
      designation: 'LL1',
      weightClass: WeightClass.LIGHT,
    });
    expect(unitNames(session)).toEqual({
      [PLAYER.id]: 'Locust LCT-1V (MechWarrior 1)',
      [ENEMY.id]: 'Locust LCT-1V (Opposing Pilot 1)',
    });
    expect(JSON.stringify(session)).toBe(before);
  });

  it('prefers recorded opening mass, then own adapted mass, and never adapts an enemy', () => {
    expect(soloUnitPresentation({ ...PLAYER, tonnage: 20 })).toEqual({
      name: 'Locust LCT-1V (MechWarrior 1)',
      designName: 'Locust LCT-1V',
      tonnage: 20,
    });
    expect(soloUnitPresentation(PLAYER, 20).tonnage).toBe(20);
    const tokens = buildSoloTokens(sessionOf([PLAYER, ENEMY]), {
      ...FLAGS,
      playerTonnage: new Map([
        [PLAYER.id, 20],
        [ENEMY.id, 100],
      ]),
    });
    expect(token(tokens, ENEMY.id).weightClass).toBe(WeightClass.LIGHT);
  });

  it('keeps the recorded name and mass when facts disagree with the stock design', () => {
    expect(soloUnitPresentation({ ...ENEMY, tonnage: 50 })).toEqual({
      name: 'Opposing Pilot 1',
      tonnage: 50,
    });
    expect(soloUnitPresentation(PLAYER, 25)).toEqual({
      name: 'MechWarrior 1',
      tonnage: 25,
    });
    expect(
      soloUnitPresentation({
        ...ENEMY,
        customUnitDefinition: {} as IGameUnit['customUnitDefinition'],
      }),
    ).toEqual({ name: 'Opposing Pilot 1', tonnage: undefined });
  });

  it('keeps unknown and non-stock fallbacks and never echoes a raw id', () => {
    expect(
      soloUnitPresentation({ ...ENEMY, unitRef: 'stinger-stg-3r' }),
    ).toEqual({ name: 'Opposing Pilot 1', tonnage: undefined });
    expect(soloUnitPresentation({ ...ENEMY, unitRef: '' })).toEqual({
      name: 'Opposing Pilot 1',
      tonnage: undefined,
    });
    expect(soloUnitPresentation({ ...ENEMY, name: ENEMY.unitRef })).toEqual({
      name: 'Locust LCT-1V',
      designName: 'Locust LCT-1V',
      tonnage: 20,
    });
    expect(soloUnitPresentation({ ...ENEMY, name: ENEMY.id }).name).toBe(
      'Locust LCT-1V',
    );
  });

  it('names targets and feed actors by design while keeping target order', () => {
    const second: SessionUnit = {
      ...ENEMY,
      id: 'opponent-1-atlas-as7-d',
      name: 'Opposing Pilot 2',
      unitRef: 'atlas-as7-d',
    };
    const session = sessionOf([PLAYER, ENEMY, second]);
    session.currentState.units[second.id] = state(
      second.id,
      GameSide.Opponent,
      1,
    );
    const targets = enemyTargets(session, PLAYER.id, FLAGS.playerIds);
    // Equidistant: the recorded pilot names, not the display names, break the tie.
    expect(targets.map((target) => target.name)).toEqual([
      'Locust LCT-1V (Opposing Pilot 1)',
      'Atlas AS7-D (Opposing Pilot 2)',
    ]);

    const names = unitNames(session);
    const row = formatSoloHistoryEvent(
      {
        id: 'e1',
        gameId: 'solo',
        sequence: 1,
        timestamp: '2026-12-16T00:00:00.000Z',
        type: GameEventType.AttackResolved,
        turn: 1,
        phase: GamePhase.WeaponAttack,
        actorId: PLAYER.id,
        payload: {
          attackerId: PLAYER.id,
          targetId: ENEMY.id,
          weaponId: 'w1',
          roll: 9,
          toHitNumber: 7,
          hit: false,
        },
      },
      { w1: 'Medium Laser' },
      names,
    );
    expect(row.unitId).toBe(PLAYER.id);
    expect(names[row.unitId!]).toBe('Locust LCT-1V (MechWarrior 1)');
    expect(row.text).toContain('Locust LCT-1V (Opposing Pilot 1)');
  });

  it('names replay rows by design', () => {
    const session = sessionOf([PLAYER, ENEMY]);
    expect(
      reviewUnitRows(
        session.currentState,
        session.units as unknown as IGameUnit[],
      ).map((row) => row.name),
    ).toEqual([
      'Locust LCT-1V (MechWarrior 1)',
      'Locust LCT-1V (Opposing Pilot 1)',
    ]);
  });
});
