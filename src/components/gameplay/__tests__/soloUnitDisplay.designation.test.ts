/**
 * Live solo sessions name each unit after its pilot ("MechWarrior 1",
 * "Opposing Pilot 1") and record no tonnage, while `unitRef` is the exact
 * stock design. The solo board, feed and replay table name the
 * stock design and its mass, keep the pilot as the distinguishing cue, and
 * leave the recorded session untouched.
 */
import type { IGameSession, IGameUnit, IUnitGameState } from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';

import { reviewUnitRows } from '../soloReview/soloReviewModel';
import { soloUnitPresentation, unitNames } from '../soloUnitDisplay';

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

describe('solo unit presentation', () => {
  it('names the stock design and its mass for pilot-named sessions without tonnage', () => {
    const session = sessionOf([PLAYER, ENEMY]);
    const before = JSON.stringify(session);
    for (const unit of [PLAYER, ENEMY])
      expect(soloUnitPresentation(unit).tonnage).toBe(20);
    expect(unitNames(session)).toEqual({
      [PLAYER.id]: 'Locust LCT-1V (MechWarrior 1)',
      [ENEMY.id]: 'Locust LCT-1V (Opposing Pilot 1)',
    });
    expect(JSON.stringify(session)).toBe(before);
  });

  it('prefers recorded opening mass, then own adapted mass', () => {
    expect(soloUnitPresentation({ ...PLAYER, tonnage: 20 })).toEqual({
      name: 'Locust LCT-1V (MechWarrior 1)',
      designName: 'Locust LCT-1V',
      tonnage: 20,
    });
    expect(soloUnitPresentation(PLAYER, 20).tonnage).toBe(20);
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
