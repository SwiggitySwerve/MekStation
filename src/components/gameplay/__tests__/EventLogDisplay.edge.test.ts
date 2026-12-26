import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import { formatEvent } from '../EventLogDisplay.formatters';

const text = (type: GameEventType, payload: unknown) =>
  formatEvent({
    id: 'e',
    gameId: 'battle',
    sequence: 1,
    timestamp: '3050-01-01T00:00:00.000Z',
    turn: 1,
    phase: GamePhase.WeaponAttack,
    type,
    payload: payload as IGameEvent['payload'],
  }).text;

const shot = {
  attackerId: 'a',
  weaponId: 'w',
  roll: 12,
  toHitNumber: 4,
  hit: true,
  location: 'center_torso',
};
const wound = {
  unitId: 'u',
  wounds: 1,
  totalWounds: 1,
  source: 'head_hit',
  consciousnessCheckRequired: true,
  consciousnessCheckPassed: true,
};
const critical = {
  unitId: 'u',
  location: 'head',
  slotIndex: 1,
  componentType: 'sensor',
  componentName: 'Sensors',
  effect: 'sensors',
  destroyed: true,
};

describe('battle history says when Edge was spent', () => {
  it('names a failed ejection rolled again', () => {
    expect(
      text(GameEventType.UnitEjected, {
        unitId: 'u',
        turn: 1,
        reason: 'player_declared',
        targetNumber: 6,
        roll: 8,
        edgeSupersededRoll: 2,
        edgePointsRemaining: 0,
      }),
    ).toMatch(/8.*6.* · Edge reroll, 0 Edge left$/);
  });

  it('names the hit location that was rolled again', () => {
    expect(
      text(GameEventType.AttackResolved, {
        ...shot,
        edgeTrigger: 'edge_when_headhit',
        edgeSupersededLocation: 'head',
        edgePointsRemaining: 0,
      }),
    ).toMatch(/Edge: a Head hit was rolled again, 0 Edge left$/);
    expect(
      text(GameEventType.UnitFell, {
        unitId: 'u',
        fallDamage: 10,
        newFacing: 3,
        pilotDamage: 0,
        edgeRerolls: [{ edgeSupersededLocation: 'head' }],
        edgePointsRemaining: 2,
      }),
    ).toMatch(/Edge: a Head hit was rolled again, 2 Edge left$/);
    expect(text(GameEventType.AttackResolved, shot)).not.toContain('Edge');
  });

  it('says a knock-out or critical roll was made with Edge', () => {
    expect(
      text(GameEventType.PilotHit, {
        ...wound,
        edgeReroll: true,
        edgePointsRemaining: 1,
      }),
    ).toMatch(/Edge reroll, 1 Edge left$/);
    expect(
      text(GameEventType.CriticalHitResolved, {
        ...critical,
        edgePointsRemaining: 0,
      }),
    ).toMatch(/Edge reroll, 0 Edge left$/);
    expect(text(GameEventType.PilotHit, wound)).not.toContain('Edge');
  });

  it('says whether the hull held after a second roll', () => {
    const check = {
      unitId: 'u',
      location: 'right_arm',
      target: 10,
      edgeTrigger: 'edge_when_breach',
      edgePointsRemaining: 0,
      edgeSupersededRoll: 10,
    };
    expect(
      text(GameEventType.LocationBreached, { ...check, roll: 5, held: true }),
    ).toMatch(
      /Right Arm held \(rolled 5, needed 10\+\) · Edge reroll, 0 Edge left$/i,
    );
    expect(
      text(GameEventType.LocationBreached, { ...check, roll: 11 }),
    ).toMatch(/Right Arm breached .* · Edge reroll, 0 Edge left$/i);
  });

  it('counts the points left after a MASC reroll', () => {
    const roll = {
      unitId: 'u',
      targetNumber: 3,
      modifiers: 0,
      roll: 2,
      passed: false,
      reason: 'MASC failure',
      edgeTrigger: 'edge_when_masc_fails',
      edgePointsRemaining: 0,
    };
    expect(
      text(GameEventType.PSRResolved, { ...roll, edgeSuperseded: true }),
    ).toMatch(/replaced by Edge \(rolled 2, needed 3\+\)$/);
    expect(
      text(GameEventType.PSRResolved, { ...roll, edgeReroll: true }),
    ).toMatch(/Edge reroll failed.* · 0 Edge left$/);
  });
});

describe('battle history says when initiative was rolled again', () => {
  const roll = {
    playerRoll: 8,
    opponentRoll: 3,
    winner: 'player',
    movesFirst: 'opponent',
  };

  it('requires both totals to call a tie without a battle opening', () => {
    const partial = { ...roll, opponentRoll: 8, opponentTotal: 8 };
    expect(text(GameEventType.InitiativeRolled, partial)).toBe(
      'Initiative: Player 8 vs Opponent 8. Player wins.',
    );
    expect(
      text(GameEventType.InitiativeRolled, { ...partial, playerTotal: 8 }),
    ).toBe('Initiative: Player 8 vs Opponent 8. Player wins the tie.');
  });

  it('names each side that used Tactical Genius', () => {
    expect(
      text(GameEventType.InitiativeRolled, {
        ...roll,
        tacticalGeniusRerollSide: 'player',
        tacticalGeniusSecondRerollSide: 'opponent',
      }),
    ).toMatch(
      /wins\. Player rolled again \(Tactical Genius\), Opponent rolled again \(Tactical Genius\)\.$/,
    );
    expect(text(GameEventType.InitiativeRolled, roll)).toMatch(/wins\.$/);
  });
});
