/**
 * Objective marker type guard.
 */

import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { isObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

function marker(overrides: Partial<IObjectiveMarker> = {}): IObjectiveMarker {
  return {
    id: 'objective-1',
    hexKey: '0,0',
    objectiveType: 'capture',
    owningSide: 'neutral',
    controlSide: 'player',
    controlRule: 'sole-occupancy',
    holdTurnsRequired: 3,
    holdProgress: 2,
    ...overrides,
  };
}

describe('isObjectiveMarker', () => {
  it('accepts a well-formed marker', () => {
    expect(isObjectiveMarker(marker())).toBe(true);
    expect(isObjectiveMarker(marker({ objectiveType: 'breakthrough' }))).toBe(
      true,
    );
  });

  it('rejects non-objects and malformed markers', () => {
    expect(isObjectiveMarker(null)).toBe(false);
    expect(isObjectiveMarker(42)).toBe(false);
    expect(isObjectiveMarker({ id: 'x' })).toBe(false);
    expect(isObjectiveMarker({ ...marker(), objectiveType: 'escort' })).toBe(
      false,
    );
  });
});
