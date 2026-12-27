import {
  makeInput,
  canPunch,
  canKick,
  canCharge,
  canDFA,
  canMeleeWeapon,
  canPush,
  type IPhysicalAttackInput,
} from './physicalAttacks.test-helpers';

const SCENARIOS: readonly (readonly [
  string,
  Partial<IPhysicalAttackInput>,
  string,
])[] = [
  ['swarming target', { targetIsSwarming: true }, 'TargetSwarming'],
  ['target making DFA', { targetIsMakingDFA: true }, 'TargetMakingDFA'],
  [
    'target inside another building',
    { targetOccupiedBuildingId: 'building-east' },
    'TargetInsideBuilding',
  ],
  ['hex target', { targetObjectType: 'hexClear' }, 'InvalidPhysicalTarget'],
  ['airborne target', { targetIsAirborne: true }, 'TargetAirborne'],
  ['evading attacker', { attackerEvading: true }, 'AttackerEvading'],
  [
    'cargo-interacting attacker',
    { attackerLoadingOrUnloadingCargo: true },
    'AttackerCargoInteraction',
  ],
  [
    'different-board target',
    { attackerBoardId: 'board-alpha', targetBoardId: 'board-beta' },
    'DifferentBoard',
  ],
  ['friendly target', { targetIsFriendly: true }, 'FriendlyTarget'],
  ['non-adjacent target', { targetDistance: 2 }, 'TargetNotAdjacent'],
];

const FAMILIES = [
  ['punch', canPunch, { attackType: 'punch' }],
  ['kick', canKick, { attackType: 'kick' }],
  ['push', canPush, { attackType: 'push' }],
  ['charge', canCharge, { attackType: 'charge', attackerRanThisTurn: true }],
  ['dfa', canDFA, { attackType: 'dfa', attackerJumpedThisTurn: true }],
  ['sword', canMeleeWeapon, { attackType: 'sword' }],
] as const;

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    describe.each(SCENARIOS)('%s', (_label, scenario, reasonCode) => {
      it.each(FAMILIES)('disallows %s', (_family, check, extra) => {
        expect(
          check(makeInput({ targetDistance: 1, ...extra, ...scenario })),
        ).toMatchObject({ allowed: false, reasonCode });
      });
    });
  });
});
