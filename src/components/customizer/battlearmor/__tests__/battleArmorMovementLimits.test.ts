import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnitContract } from '@/types/contracts';

import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
} from '@/types/unit/PersonnelInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';

import { getBattleArmorBuildGuidance } from '../battleArmorBuildGuidance';

type Suit = Parameters<typeof getBattleArmorBuildGuidance>[0];

const movementIssues = (suit: Suit, ruleId?: string): string[] =>
  getBattleArmorBuildGuidance(suit)
    .filter(
      (issue) =>
        issue.category === ValidationCategory.MOVEMENT ||
        issue.ruleId === ruleId,
    )
    .map((issue) => issue.message);

it('finds no movement or C3 network fault in any stock suit', () => {
  const folder = join(process.cwd(), 'public/data/units/battlearmor');
  const files = readdirSync(folder).filter((file) => file.endsWith('.json'));
  expect(files.length).toBeGreaterThan(1_000);

  const refused = files.flatMap((file) => {
    const suit = JSON.parse(readFileSync(join(folder, file), 'utf8'));
    if (!suit.movement) return [];
    const state = mapBattleArmorDefinitionToState(suit as IUnitContract);
    return movementIssues(
      { ...state, catalogReady: false } as Suit,
      'VAL-BA-NETWORK',
    ).map((message) => `${suit.id}: ${message}`);
  });
  expect(refused).toEqual([]);
});

// MegaMek 48fcb2f64 BattleArmor.java:1520-1590, read by
// TestBattleArmor.java:594-611.
const { PA_L, LIGHT, MEDIUM, HEAVY, ASSAULT } = BattleArmorWeightClass;
const { BIPED, QUAD } = BattleArmorChassisType;
const { FOOT, JUMP, VTOL, UMU } = SquadMotionType;

describe.each([
  // motion, class, chassis, field, most MP
  [VTOL, PA_L, BIPED, 'jumpMP', 7],
  [VTOL, LIGHT, BIPED, 'jumpMP', 6],
  [VTOL, MEDIUM, BIPED, 'jumpMP', 5],
  [JUMP, MEDIUM, BIPED, 'jumpMP', 3],
  [JUMP, ASSAULT, BIPED, 'jumpMP', 2],
  [JUMP, MEDIUM, QUAD, 'jumpMP', 0],
  [UMU, PA_L, BIPED, 'umuMP', 5],
  [UMU, LIGHT, BIPED, 'umuMP', 5],
  [UMU, MEDIUM, BIPED, 'umuMP', 4],
  [UMU, HEAVY, BIPED, 'umuMP', 3],
  [UMU, ASSAULT, BIPED, 'umuMP', 2],
  [FOOT, MEDIUM, BIPED, 'groundMP', 3],
  [FOOT, ASSAULT, BIPED, 'groundMP', 2],
  [FOOT, MEDIUM, QUAD, 'groundMP', 5],
  [FOOT, HEAVY, QUAD, 'groundMP', 4],
] as const)('%s %s %s', (motionType, weightClass, chassisType, field, most) => {
  const suit = (mp: number): Suit =>
    ({
      ...createDefaultBattleArmorState(),
      motionType,
      weightClass,
      chassisType,
      groundMP: 1,
      jumpMP: 0,
      umuMP: 0,
      [field]: mp,
      catalogReady: false,
    }) as unknown as Suit;

  it(`allows ${most} ${field} and refuses ${most + 1}`, () => {
    expect(movementIssues(suit(most))).toEqual([]);
    expect(movementIssues(suit(most + 1))).toHaveLength(1);
  });
});

it.each([
  [PA_L, QUAD],
  [HEAVY, BIPED],
])('has no VTOL movement for %s %s', (weightClass, chassisType) => {
  const suit = {
    ...createDefaultBattleArmorState(),
    motionType: VTOL,
    weightClass,
    chassisType,
    groundMP: 1,
    jumpMP: 3,
    umuMP: 0,
    catalogReady: false,
  } as unknown as Suit;
  expect(
    getBattleArmorBuildGuidance(suit)
      .filter((issue) => issue.category === ValidationCategory.MOVEMENT)
      .map((issue) => issue.ruleId),
  ).toEqual(['VAL-BA-MOVE-TYPE']);
});
