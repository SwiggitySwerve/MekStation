/**
 * Every recorded event reads as a sentence about a named unit, and an event
 * missing its details still says what happened.
 */
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

const names = { a: 'Atlas', b: 'Raven' };
const line = (type: GameEventType, payload: unknown) =>
  formatEvent(
    {
      id: 'e',
      gameId: 'g',
      sequence: 1,
      timestamp: '2026-12-22T00:00:00.000Z',
      turn: 3,
      phase: GamePhase.WeaponAttack,
      type,
      payload,
    } as IGameEvent,
    {},
    names,
  );

it.each<[GameEventType, Record<string, unknown>, string]>([
  [GameEventType.TurnStarted, {}, 'Round 3 started'],
  [
    GameEventType.UnitWentBelow,
    { unitId: 'a', entrance: { q: 1, r: 2 }, exit: { q: 3, r: 4 }, due: 5 },
    'Went into a tunnel, up at 3,4 at the end of round 5',
  ],
  [
    GameEventType.UnitWentBelow,
    { unitId: 'a', entrance: { q: 1, r: 2 } },
    'Went into a tunnel',
  ],
  [
    GameEventType.UnitCameUp,
    { unitId: 'a', position: { q: 3, r: 4 } },
    'Came out of a tunnel at 3,4',
  ],
  [GameEventType.TurnEnded, {}, 'Round 3 ended'],
  [
    GameEventType.PhaseChanged,
    { fromPhase: GamePhase.Heat, toPhase: GamePhase.End },
    'End of Round begins',
  ],
  [
    GameEventType.ArtilleryFired,
    { attackerId: 'a', weaponName: 'Arrow IV', landsTurn: 5 },
    'Atlas fires its Arrow IV; the shell lands in round 5',
  ],
  [
    GameEventType.BlueShieldChecked,
    { unitId: 'a', turnsUsed: 4 },
    'Atlas: Blue Shield running, round 4',
  ],
  [
    GameEventType.UnitOrderGiven,
    { unitId: 'a', order: 'ecm' },
    'ECM suite on ECM from next round',
  ],
  [
    GameEventType.UnitOrderGiven,
    { unitId: 'a', order: 'detonate-charges' },
    'Demolition charges explode at the end of the round',
  ],
  [GameEventType.UnitBoarded, { unitId: 'a', carrierId: 'b' }, 'Got on Raven'],
  [GameEventType.UnitGotOff, { unitId: 'a', carrierId: 'b' }, 'Got off Raven'],
  [
    GameEventType.UnitGotOff,
    { unitId: 'a', carrierId: 'b', escapeRoll: 4 },
    'Got out of the wreck of Raven (rolled 4)',
  ],
  [
    GameEventType.EquipmentSwitched,
    { unitId: 'a', weaponId: 'coolant-pod:dump', on: true },
    'Atlas uses a coolant pod this round',
  ],
  [
    GameEventType.AmmoConsumed,
    { unitId: 'a', weaponType: 'coolant-pod-registry', roundsConsumed: 1 },
    'Used a coolant pod',
  ],
  [
    GameEventType.EquipmentSwitched,
    { unitId: 'a', weaponId: 'stalk:b', on: true },
    'Atlas hunts Raven',
  ],
  [
    GameEventType.EquipmentSwitched,
    { unitId: 'a', weaponId: 'searchlight', on: false },
    'Atlas switches its searchlight off',
  ],
  [
    GameEventType.EquipmentSwitched,
    { unitId: 'a', weaponId: 'light:b', on: true, litUnitIds: ['b'] },
    'Atlas lights up Raven',
  ],
  [
    GameEventType.EquipmentSwitched,
    { weaponId: 'light:a', on: true, litUnitIds: ['a', 'b'] },
    'An unseen unit lights up Atlas and Raven',
  ],
  [
    GameEventType.EquipmentSwitched,
    { unitId: 'a', on: true, weaponId: 'ghost:ecm:' },
    'Atlas makes no ghost target',
  ],
  [
    GameEventType.EquipmentSwitched,
    { unitId: 'a', on: true, weaponId: 'ghost:ecm:?' },
    'Atlas has chosen its ghost target',
  ],
  [
    GameEventType.GhostTargetRolled,
    {
      unitId: 'a',
      gear: 'ecm',
      targetId: 'a',
      protects: true,
      targetNumber: 8,
      roll: 9,
      result: 'success',
    },
    'Atlas protects Atlas with a ghost target, +1 to hit, rolled 9 vs 8',
  ],
  [
    GameEventType.GhostTargetRolled,
    { targetId: 'a', protects: false, result: 'immune' },
    'An unseen unit tries to jam Atlas with a ghost target: its probe sees through it',
  ],
  [
    GameEventType.SearchlightChecked,
    { unitId: 'a', location: 'left_torso', roll: 8, destroyed: true },
    'Atlas: searchlight hit, rolled 8, and was destroyed',
  ],
  [
    GameEventType.SearchlightChecked,
    { unitId: 'a', location: 'left_torso', roll: 4, destroyed: false },
    'Atlas: searchlight hit, rolled 4, and held',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'heat', unitId: 'a', heat: 12 },
    'Heat: 12 (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'position-facing',
      unitId: 'a',
      position: { q: 2, r: -1 },
      facing: 2,
      secondaryFacing: 2,
    },
    'Placed: 2,-1 SE (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'damage',
      unitId: 'a',
      location: 'left_torso',
      armor: 3,
      structure: 7,
    },
    'Left Torso: armor 3, structure 7 (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'damage',
      unitId: 'a',
      location: 'left_leg',
      armor: 0,
      structure: 0,
    },
    'Left Leg destroyed (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'ammo',
      unitId: 'a',
      binId: 'left_torso-0-ac-20-ammo',
      remainingRounds: 3,
    },
    'Ammo: AC/20, Left Torso: 3 rounds (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'ammo',
      unitId: 'a',
      binId: 'one-shot-srm-4-1',
      remainingRounds: 1,
    },
    'Ammo: SRM 4: 1 round (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'ammo',
      unitId: 'a',
      binId: 'no-such-bin',
      remainingRounds: 0,
    },
    'Ammo: 0 rounds (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'initiative', winner: 'player', firstMover: 'opponent' },
    'Initiative: Player won, Opponent moves first (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'rescue', unitId: 'a' },
    'Rescued from the battlefield (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'attack',
      unitId: 'a',
      attackSequence: 4,
      hit: true,
      location: 'left_arm',
      damage: 5,
      changes: [],
    },
    'Attack: 5 points at Left Arm (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'attack',
      unitId: 'a',
      attackSequence: 4,
      hit: true,
      location: 'platoon',
      damage: 1,
      was: { hit: false },
      changes: [],
    },
    'Attack: 1 trooper instead of Miss (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'attack',
      unitId: 'a',
      attackSequence: 4,
      hit: false,
      was: {
        hit: true,
        location: 'left_arm',
        damage: 9,
        groups: [
          { location: 'left_arm', damage: 5 },
          { location: 'head', damage: 4 },
        ],
      },
      changes: [],
    },
    'Attack: Miss instead of 9 points at several locations (GM)',
  ],
  // Hidden information cut what the attack did.
  [
    GameEventType.GmCorrectionApplied,
    { family: 'attack', unitId: 'a' },
    'Attack corrected (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'attack',
      unitId: 'a',
      attackSequence: 4,
      hit: false,
      changes: [],
    },
    'Attack: Miss (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'equipment',
      unitId: 'a',
      hitSequence: 4,
      location: 'left_arm',
      componentName: 'Medium Laser',
      componentDamage: {},
      gear: {},
      slots: [],
    },
    'Medium Laser, Left Arm: hit taken back (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'heat', unitId: 'a' },
    'Heat corrected (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'damage', unitId: 'a' },
    'Damage corrected (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'damage', unitId: 'a', location: 'nose', armor: 5, structure: 4 },
    'Nose: armor 5, structural integrity 4 (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'damage',
      unitId: 'a',
      location: 'platoon',
      armor: 0,
      structure: 12,
    },
    'Troopers: 12 (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'damage',
      unitId: 'a',
      location: 'trooper_2',
      armor: 3,
      structure: 1,
    },
    'Trooper 2: armor 3 (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'damage',
      unitId: 'a',
      location: 'trooper_2',
      armor: 0,
      structure: 0,
    },
    'Trooper 2 killed (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'damage',
      unitId: 'a',
      location: 'Main Gun',
      armor: 0,
      structure: 0,
    },
    'Main Gun destroyed (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'ammo', unitId: 'a' },
    'Ammo corrected (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    { family: 'equipment', unitId: 'a' },
    'Critical hit taken back (GM)',
  ],
  [
    GameEventType.GmCorrectionApplied,
    {
      family: 'objective',
      objectiveId: 'o',
      controlSide: 'neutral',
      holdProgress: 1,
    },
    'Objective: Nobody holds it, 1 round held (GM)',
  ],
  [
    GameEventType.AmmoConsumed,
    { unitId: 'a', weaponType: 'AC/20', roundsConsumed: 1, roundsRemaining: 4 },
    'Used 1 round of AC/20 ammo',
  ],
  [
    GameEventType.AmmoExplosion,
    { unitId: 'a', location: 'left_torso', weaponType: 'LRM 20', damage: 40 },
    'LRM 20 ammo exploded in Left Torso: 40 damage',
  ],
  [
    GameEventType.AmmoExplosion,
    { unitId: 'a', location: 'left_torso', damage: 40, reducedTo: 20 },
    'Ammo exploded in Left Torso: 40 damage, capped at 20',
  ],
  [
    GameEventType.LocationDestroyed,
    { unitId: 'a', location: 'left_torso', cascadedTo: 'left_arm' },
    'Left Torso destroyed, taking Left Arm with it',
  ],
  [
    GameEventType.TransferDamage,
    {
      unitId: 'a',
      fromLocation: 'left_arm',
      toLocation: 'left_torso',
      damage: 7,
    },
    '7 damage carried from Left Arm to Left Torso',
  ],
  [
    GameEventType.FacingChanged,
    { unitId: 'a', secondaryFacing: 5, twist: 'left' },
    'Torso twisted left',
  ],
  [
    GameEventType.UnitStood,
    { unitId: 'a', turn: 3, roll: 9, targetNumber: 5 },
    'Stood up (rolled 9, needed 5+)',
  ],
  [
    GameEventType.UnitEjected,
    {
      unitId: 'a',
      turn: 3,
      reason: 'player_declared',
      roll: 4,
      targetNumber: 6,
    },
    'Pilot ejected (rolled 4, needed 6+)',
  ],
  [
    GameEventType.PilotWakeUpRolled,
    { unitId: 'a', roll: 6, targetNumber: 5, awake: true },
    'Pilot came to (rolled 6, needed 5+)',
  ],
  [
    GameEventType.PilotWakeUpRolled,
    { unitId: 'a', roll: 4, targetNumber: 5, awake: false },
    'Pilot still unconscious (rolled 4, needed 5+)',
  ],
  [
    GameEventType.ConsciousnessRolled,
    {
      unitId: 'a',
      roll: 6,
      targetNumber: 5,
      awake: true,
      edgeSupersededRoll: 3,
    },
    'Pilot stayed conscious (rolled 6, needed 5+), Edge replaced a 3',
  ],
  [
    GameEventType.ConsciousnessRolled,
    { unitId: 'a', roll: 4, targetNumber: 5, awake: false, crewRole: 'Gunner' },
    'Gunner knocked unconscious (rolled 4, needed 5+)',
  ],
  [
    GameEventType.ShutdownCheck,
    {
      unitId: 'a',
      heatLevel: 18,
      targetNumber: 6,
      roll: 4,
      shutdownOccurred: true,
    },
    'Shut down at heat 18 (rolled 4, needed 6+)',
  ],
  [
    GameEventType.HeatEffectApplied,
    { unitId: 'a', threshold: 5, effect: 'movement_penalty', heatLevel: 6 },
    'Slowed by heat (heat 6)',
  ],
  [
    GameEventType.UnitRetreated,
    { unitId: 'a', retreatEdge: 'north', turn: 3 },
    'Left the battlefield by the north edge',
  ],
  [
    GameEventType.UnitRetreated,
    { unitId: 'a', retreatEdge: 'north', turn: 3, capturedBy: 'b' },
    'Captured: carried off by Raven over the north edge',
  ],
  [
    GameEventType.SpottingDeclared,
    { unitId: 'a', targetId: 'b', turn: 3 },
    'Spotting Raven for indirect fire',
  ],
  [
    GameEventType.SwarmAttached,
    { unitId: 'a', targetUnitId: 'hidden', rollTotal: 9, targetNumber: 8 },
    'Swarmed an unidentified unit (rolled 9, needed 8+)',
  ],
  [
    GameEventType.ObjectiveCaptured,
    { objectiveId: 'obj-1', hexKey: '0,0', capturingSide: 'player', turn: 3 },
    'Player captured an objective',
  ],
])('words %s as a sentence', (type, payload, text) => {
  const formatted = line(type, payload);
  expect(formatted.text).toBe(text);
  if ('unitId' in payload) expect(formatted.unitId).toBe('a');
});

/** Types with their own formatter, whose fields are always recorded. */
const DETAILED = new Set<GameEventType>([
  GameEventType.InitiativeRolled,
  GameEventType.InitiativeOrderSet,
  GameEventType.PhaseChanged,
  GameEventType.MovementDeclared,
  GameEventType.MovementInvalid,
  GameEventType.RuntimeMovementStateChanged,
  GameEventType.AttackDeclared,
  GameEventType.AttackResolved,
  GameEventType.DamageApplied,
  GameEventType.IndirectFireSpotterSelected,
  GameEventType.IndirectFireSpotterLost,
  GameEventType.IndirectFireForwardObserver,
  GameEventType.IndirectFireNarcOverride,
  GameEventType.HeatGenerated,
  GameEventType.HeatDissipated,
  GameEventType.PilotHit,
  GameEventType.CriticalHitResolved,
  GameEventType.PSRTriggered,
  GameEventType.PSRResolved,
  GameEventType.PhysicalAttackDeclared,
  GameEventType.PhysicalAttackResolved,
]);

it.each(Object.values(GameEventType).filter((type) => !DETAILED.has(type)))(
  'keeps %s readable when only the unit is known',
  (type) => {
    const { text } = line(type, { unitId: 'a' });
    expect(text).toMatch(/^[A-Z]/);
    expect(text).not.toMatch(/undefined|null|NaN|_|\[object/);
  },
);

it('does not say who laid or found a minefield', () => {
  for (const operation of ['add', 'detect', 'reveal', 'clear']) {
    const { text, unitId } = line(GameEventType.MinefieldChanged, {
      operation,
      hex: { q: 1, r: 2 },
      sourceUnitId: 'b',
    });
    expect(text).toBe('Minefield changed');
    expect(unitId).toBeUndefined();
  }
});

it.each([
  ['remove', { damagePerLeg: 6 }, 'Shell cleared the minefield at 1,2'],
  ['remove', { damagePerLeg: 6, hidden: true }, 'Minefield changed'],
  [
    'remove',
    { damagePerLeg: 6, hidden: true, detectedBySides: ['player'] },
    'Shell cleared the minefield at 1,2',
  ],
  // The field is thinner, not gone.
  ['set', { damagePerLeg: 4 }, 'Minefield changed'],
])('a shell changes the minefield: %s %j', (operation, minefield, expected) => {
  const { text } = line(GameEventType.MinefieldChanged, {
    operation,
    reason: 'clearing',
    hex: { q: 1, r: 2 },
    minefield,
  });
  expect(text).toBe(expected);
});

it.each([
  ['detect', { damagePerLeg: 0, hidden: true }],
  // A battle from before a find was the finder's alone.
  ['set', { damagePerLeg: 0, hidden: false, revealed: true }],
])(
  'says where an active probe found a minefield: %s',
  (operation, minefield) => {
    const { text } = line(GameEventType.MinefieldChanged, {
      operation,
      reason: 'detection',
      hex: { q: 1, r: 2 },
      minefield,
    });
    expect(text).toBe('Active probe found a minefield at 1,2');
  },
);
