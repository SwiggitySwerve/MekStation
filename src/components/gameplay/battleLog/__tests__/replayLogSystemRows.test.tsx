import { render } from '@testing-library/react';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';

import { BattleLogRow } from '../BattleLogRow';
import { replayLog } from '../replayLogRows';

const T = GameEventType;
const event = (sequence: number, type: GameEventType, payload: unknown) =>
  ({
    id: `e${sequence}`,
    gameId: 'g',
    sequence,
    timestamp: '',
    turn: 1,
    phase: GamePhase.WeaponAttack,
    type,
    payload,
  }) as IGameEvent;
const opening = event(0, T.GameCreated, {
  units: [
    { id: 'p1', name: 'Atlas AS7-D', side: GameSide.Player },
    { id: 'o1', name: 'Locust LCT-1V', side: GameSide.Opponent },
  ],
});

/** The last row of a log with these events, as a reader sees it: icons by name. */
function seen(...told: readonly [GameEventType, unknown][]): string {
  const events = told.map(([type, payload], i) => event(i + 1, type, payload));
  const row = replayLog([opening, ...events])
    .at(-1)!
    .rows.at(-1)!;
  const { container } = render(<BattleLogRow row={row} showRoll />);
  container.querySelectorAll('.sr-only').forEach((node) => node.remove());
  container
    .querySelectorAll('[data-icon-name]')
    .forEach((node) =>
      node.replaceWith(`<${node.getAttribute('data-icon-name')}>`),
    );
  return container.textContent!.replace(/\s+/g, ' ').trim();
}

const hex = { q: 4, r: -1 };
const FOUND_FIELD = { damagePerLeg: 0, hidden: false, revealed: true };
const hexShot = {
  attackerId: 'p1',
  hex,
  targetKind: 'woods',
  weaponName: 'LRM 15',
  roll: 9,
  toHitNumber: 7,
};
const jam = { unitId: 'p1', weaponId: 'a', weaponName: 'Ultra AC/5' };
const unit = { unitId: 'p1' };

it.each<[GameEventType, unknown, string]>([
  [
    T.EquipmentSwitched,
    { ...unit, weaponId: 'searchlight', on: false },
    '<searchlight> Atlas Searchlight <unavailable>',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, weaponId: 'light:o1', on: true, litUnitIds: ['o1'] },
    '<searchlight> Atlas Searchlight → Locust',
  ],
  // The lighter is out of sight, and a second unit stood in its beam.
  [
    T.EquipmentSwitched,
    { weaponId: 'light:p1', on: true, litUnitIds: ['p1', 'o1'] },
    '<searchlight> Unseen unit Searchlight → Atlas + Locust',
  ],
  // The lighter is in sight, and the order it gave is not told.
  [
    T.EquipmentSwitched,
    { ...unit, on: true, litUnitIds: ['o1'] },
    '<searchlight> Atlas Searchlight → Locust',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, on: true, weaponId: 'ghost:ecm:o1' },
    '<sensors> Atlas Ghost target → Locust',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, on: true, weaponId: 'ghost:ecm:?' },
    '<sensors> Atlas Ghost target Chosen',
  ],
  [
    T.GhostTargetRolled,
    {
      ...unit,
      gear: 'ecm',
      targetId: 'o1',
      protects: false,
      targetNumber: 8,
      roll: 9,
      result: 'success',
    },
    '<sensors> Atlas Ghost target jams → Locust <roll>9<to-hit>8+ <check>',
  ],
  [
    T.SearchlightChecked,
    { ...unit, location: 'left_torso', roll: 8, destroyed: true },
    '<searchlight> Atlas Searchlight <roll>8 <close>',
  ],
  [
    T.MinefieldChanged,
    { operation: 'detonate', hex, sourceUnitId: 'o1' },
    '<mine> 4,-1',
  ],
  [
    T.MinefieldChanged,
    { operation: 'set', reason: 'detection', hex, minefield: FOUND_FIELD },
    '<mine> found 4,-1',
  ],
  [
    T.MinefieldChanged,
    { operation: 'remove', reason: 'clearing', hex, minefield: FOUND_FIELD },
    '<mine> cleared 4,-1',
  ],
  [
    T.MinefieldChanged,
    {
      operation: 'remove',
      reason: 'clearing',
      hex,
      minefield: { ...FOUND_FIELD, hidden: true, revealed: false },
    },
    '<mine> changed',
  ],
  // Any other change gives no hex: the field may be hidden.
  [T.MinefieldChanged, { operation: 'add', hex }, '<mine> changed'],
  [
    T.EmpMinefieldEffectApplied,
    { ...unit, hex, modifiedRoll: 8, effect: 'interference' },
    '<mine> Atlas EMP <roll>8 systems disrupted',
  ],
  [
    T.UnitShocked,
    {
      ...unit,
      source: 'mech-taser',
      roll: 7,
      effect: 'interference',
      turns: 3,
    },
    '<shock> Atlas Taser <roll>7 <shock> 3',
  ],
  // From a shooter the reader does not know.
  [
    T.UnitShocked,
    { ...unit, roll: 7, effect: 'interference', turns: 3 },
    '<shock> Atlas Shock <roll>7 <shock> 3',
  ],
  [
    T.UnitShocked,
    {
      ...unit,
      source: 'discharge-armor',
      roll: 8,
      modifier: -2,
      effect: 'trooper-lost',
      location: 'trooper_2',
    },
    '<shock> Atlas Discharge <roll>6 Trooper 2 <destroyed>',
  ],
  [
    T.WeaponJamChanged,
    { ...jam, jammed: true, roll: 2 },
    '<jam> Atlas Ultra AC/5 <roll>2',
  ],
  [
    T.WeaponJamChanged,
    { ...jam, jammed: true, roll: 5, targetNumber: 8 },
    '<jam> Atlas Ultra AC/5 <roll>5<to-hit>8+ <close>',
  ],
  [
    T.WeaponJamChanged,
    { ...jam, jammed: false, roll: 9, targetNumber: 8 },
    '<jam> Atlas Ultra AC/5 <roll>9<to-hit>8+ <check>',
  ],
  [
    T.HexAttackDeclared,
    {
      attackerId: 'p1',
      hex,
      targetKind: 'building',
      weaponAttacks: [{ weaponId: 'lrm-15' }],
    },
    '<to-hit> Atlas 1 weapon → Building 4,-1',
  ],
  [
    T.HexAttackResolved,
    { ...hexShot, hit: true, damage: 12 },
    '<swords> Atlas LRM 15 → Woods 4,-1 <roll>9<to-hit>7+ <impact> 12',
  ],
  [
    T.HexAttackResolved,
    {
      ...hexShot,
      hit: true,
      damage: 5,
      targetKind: 'building',
      ignitionRoll: 10,
      ignitionNumber: 9,
    },
    '<swords> Atlas LRM 15 → Building 4,-1 <roll>9<to-hit>7+ <impact> 5, Lit',
  ],
  [
    T.HexAttackResolved,
    { ...hexShot, hit: false, damage: 0 },
    '<swords> Atlas LRM 15 → Woods 4,-1 <roll>9<to-hit>7+ <close>',
  ],
  [
    T.HexAttackResolved,
    {
      attackerId: 'p1',
      hex,
      targetKind: 'building',
      weaponId: 'demolition-charge',
      weaponName: 'Demolition Charge',
      roll: 0,
      toHitNumber: 0,
      hit: true,
      damage: 32,
    },
    '<swords> Atlas Demolition Charge → Building 4,-1 <impact> 32',
  ],
  [
    T.HexAttackResolved,
    {
      ...hexShot,
      hit: false,
      damage: 10,
      targetKind: 'micro-bomb',
      weaponName: 'Bomb Rack (Micro)',
      landed: { q: 4, r: 0 },
    },
    '<swords> Atlas Bomb Rack (Micro) → Hex 4,-1 <roll>9<to-hit>7+ Fell at 4,0',
  ],
  [
    T.UnitOrderGiven,
    { ...unit, order: 'eccm' },
    '<sensors> Atlas ECCM <skip-forward>',
  ],
  [
    T.UnitOrderGiven,
    { ...unit, order: 'ecm-off' },
    '<sensors> Atlas ECM <unavailable> <skip-forward>',
  ],
  [
    T.UnitOrderGiven,
    { ...unit, order: 'target-long' },
    '<range> Atlas Long range <skip-forward>',
  ],
  [T.UnitOrderGiven, { ...unit, order: 'shut-down' }, '<power> Atlas'],
  [T.UnitOrderGiven, { ...unit, order: 'start-up' }, '<power> Atlas'],
  [T.UnitOrderGiven, { ...unit, order: 'dodge' }, '<shield> Atlas <to-hit>+2'],
  [
    T.UnitOrderGiven,
    { ...unit, order: 'detonate', troopers: 3 },
    '<ammo-explosion> Atlas Implants detonate 3 <pilot>',
  ],
  [
    T.UnitOrderGiven,
    {
      ...unit,
      order: 'detonate-charges',
      charge: { hex: { q: 2, r: 5 }, damage: 40 },
    },
    '<ammo-explosion> Atlas Charges → Hex 2,5, 40 damage <clock>',
  ],
  [T.UnitOrderGiven, { ...unit, order: 'clear-jam' }, '<jam> Atlas clearing'],
  [T.C3NetworkChosen, { ...unit, peerId: 'o1' }, '<link> Atlas C3 → Locust'],
  [T.C3NetworkChosen, { ...unit, peerId: null }, '<unlink> Atlas C3'],
  [
    T.ArrivalHexChosen,
    { ...unit, hex: { q: 2, r: 5 } },
    '<location> Atlas Arrives at 2,5',
  ],
  [
    T.ArrivalHexChosen,
    { ...unit, hex: null, taken: true },
    '<location> Atlas Arrives at its edge Chosen hex not free',
  ],
  [
    T.StealthArmorSwitched,
    { ...unit, on: true },
    '<equipment> Atlas Stealth armor <power> <skip-forward>',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, on: true },
    '<equipment> Atlas Blue Shield <power> <skip-forward>',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, on: true, weaponId: 'crew-swap' },
    '<swap> Atlas Crew seats <skip-forward>',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, on: false, weaponId: 'crew-swap' },
    '<swap> Atlas Crew seats stay',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, on: true, weaponId: 'coolant-pod:off' },
    '<flame> Atlas Coolant pod Kept',
  ],
  [
    T.AmmoConsumed,
    { ...unit, weaponType: 'coolant-pod-registry', roundsConsumed: 1 },
    '<flame> Atlas Coolant pod Used',
  ],
  [
    T.EquipmentSwitched,
    { ...unit, on: false, weaponId: 'vibroblade:left_arm' },
    '<equipment> Atlas Vibroblade <unavailable>',
  ],
  [
    T.DesignatorMarkerApplied,
    { attackerId: 'p1', targetId: 'o1', marker: 'tag' },
    '<sensors> Atlas TAG → Locust',
  ],
  [
    T.DesignatorMarkerApplied,
    {
      attackerId: 'p1',
      targetId: 'o1',
      marker: 'inarc',
      podType: 'ecm',
      fromNextTurn: true,
    },
    '<sensors> Atlas iNarc ECM pod → Locust <skip-forward>',
  ],
  [
    T.CoolingFlawChecked,
    { ...unit, roll: 10, active: true },
    '<flame> Atlas Flawed cooling <roll>10 <close>',
  ],
  [
    T.RadicalHeatSinksChecked,
    { ...unit, roll: 5, targetNumber: 3, failed: false },
    '<flame> Atlas Radical heat sinks <roll>5<to-hit>3+ <check>',
  ],
  [
    T.BlueShieldChecked,
    { ...unit, roll: 2, targetNumber: 3, burnedOut: true },
    '<shield> Atlas Blue Shield <roll>2<to-hit>3+ <close>',
  ],
  [
    T.BlueShieldChecked,
    { ...unit, turnsUsed: 4 },
    '<shield> Atlas Blue Shield turn 4',
  ],
])(
  'shows icons in place of the standard words: %s %#',
  (type, payload, expected) => {
    expect(seen([type, payload])).toBe(expected);
  },
);

it('tells a shot at a hex once its result is in, as with a unit', () => {
  const events = [
    opening,
    event(1, T.HexAttackDeclared, {
      ...hexShot,
      weaponAttacks: [{ weaponId: 'lrm-15' }],
    }),
    event(2, T.HexAttackResolved, { ...hexShot, hit: true, damage: 12 }),
  ];
  const { rows } = replayLog(events)[0];
  expect(rows.map(({ text }) => text)).toEqual(['Forces deployed', 'LRM 15']);
});

it('names the unit a homing round follows, or that none was marked', () => {
  const round = { ...hexShot, targetKind: 'artillery', damage: 20 };
  const homing = (targetId?: string) => ({ homing: { targetId } });
  expect(
    seen([T.HexAttackResolved, { ...round, hit: true, ...homing('o1') }]),
  ).toMatch(/→ Locust/);
  expect(
    seen([T.HexAttackResolved, { ...round, hit: false, ...homing() }]),
  ).toMatch(/No TAG/);
});

it.each([
  ['fascam', /Mines Laid/],
  ['smoke', /Smoke Laid/],
  ['flechette', /Flechettes/],
])('says what a %s round laid', (round, laid) => {
  const shot = { ...hexShot, targetKind: 'artillery', round };
  expect(
    seen([T.HexAttackResolved, { ...shot, hit: true, damage: 0 }]),
  ).toMatch(laid);
});

it('tells when an artillery shell in the air lands', () => {
  expect(
    seen([
      T.ArtilleryFired,
      { attackerId: 'atlas', weaponName: 'Arrow IV', landsTurn: 5 },
    ]),
  ).toMatch(/Arrow IV <landed> Turn 5/);
});

it('keeps the plain label for an event a viewer may not read in full', () => {
  for (const type of [
    T.WeaponJamChanged,
    T.HexAttackResolved,
    T.HexAttackDeclared,
    T.UnitOrderGiven,
    T.DesignatorMarkerApplied,
    T.EmpMinefieldEffectApplied,
    T.UnitShocked,
    T.CoolingFlawChecked,
  ])
    expect(seen([type, {}])).toMatch(/^<\w+> [A-Z][\w -]+$/);
  // This one still words a sentence from an empty record.
  expect(seen([T.StealthArmorSwitched, {}])).toBe(
    '<info> Stealth armor <unavailable> from <skip-forward>',
  );
});

it('tells a withdrawal in one row, with an icon', () => {
  const edge = { ...unit, edge: 'north' };
  expect(seen([T.RetreatTriggered, { ...edge, reason: 'crippled' }])).toBe(
    '<sign-out> Atlas north',
  );
  // An enemy's, whose edge stays hidden.
  expect(seen([T.RetreatTriggered, { unitId: 'o1' }])).toBe(
    '<sign-out> Locust',
  );
  const forced = [
    event(1, T.ForcedWithdrawalTriggered, { ...unit, reason: 'crippled' }),
    event(2, T.WithdrawalDeclared, { ...edge, declaredBy: 'forced' }),
  ];
  const texts = replayLog([opening, ...forced])
    .at(-1)!
    .rows.map(({ text }) => text);
  expect(texts.filter((text) => /withdraw/i.test(text))).toEqual([
    'Withdrawing: north',
  ]);
});
