import {
  canCharge,
  canDFA,
  type IPhysicalAttackInput,
} from './physicalAttacks.test-helpers';

/** The two displacement attacks, each with its movement prerequisite. */
export const DISPLACEMENT_ATTACKS: readonly (readonly [
  'charge' | 'dfa',
  typeof canCharge,
  Partial<IPhysicalAttackInput>,
])[] = [
  [
    'charge',
    canCharge,
    { attackType: 'charge', attackerRanThisTurn: true, targetDistance: 1 },
  ],
  [
    'dfa',
    canDFA,
    { attackType: 'dfa', attackerJumpedThisTurn: true, targetDistance: 1 },
  ],
];

export const PHYSICAL_ATTACK_TYPES = [
  'punch',
  'kick',
  'charge',
  'dfa',
  'push',
  'hatchet',
  'sword',
  'mace',
  'lance',
  'retractable-blade',
  'flail',
  'wrecking-ball',
] as const satisfies readonly IPhysicalAttackInput['attackType'][];

/** Grapple weight-class inputs: the two mixed directions and a ProtoMek pair. */
export const GRAPPLE_WEIGHT_CLASS_CASES = {
  mekOnProtoMek: {
    attackerUnitKind: 'mek',
    targetUnitKind: 'protoMek',
    attackerWeightClass: 4,
    targetWeightClass: 1,
  },
  protoMekOnMek: {
    attackerUnitKind: 'protoMek',
    targetUnitKind: 'mek',
    attackerWeightClass: 1,
    targetWeightClass: 5,
  },
  protoMekPair: {
    attackerUnitKind: 'protoMek',
    targetUnitKind: 'protoMek',
    attackerWeightClass: 1,
    targetWeightClass: 2,
  },
} as const;
