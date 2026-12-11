import { createHash } from 'node:crypto';

import { ManipulatorType } from '@/types/unit/PersonnelInterfaces';

import { importBLKDefinition } from '../importBLKDefinition';
import { mapBattleArmorDefinitionToState } from '../unitLoaderService/smallUnitDefinitionMapper';
import fixtures from './fixtures/battle-armor-manipulators.pinned.json';

// The editor type for each pinned-Java name. The editor has no magnetic-claw
// type, so a magnetic claw opens as its claw (unitLoaderService/RULES.md).
const EDITOR_TYPE: Readonly<Record<string, ManipulatorType>> = {
  None: ManipulatorType.NONE,
  BABasicManipulator: ManipulatorType.BASIC,
  BABasicManipulatorMineClearance: ManipulatorType.BASIC_MINE_CLEARANCE,
  BABattleClaw: ManipulatorType.BATTLE,
  BABattleClawMagnets: ManipulatorType.BATTLE,
  BAHeavyBattleClaw: ManipulatorType.HEAVY_BATTLE,
};

// The catalog contract writes no manipulator as null; Java names it "None".
const contractName = (javaName: string) =>
  javaName === 'None' ? null : javaName;

describe('raw-BLK battle armor import opens in the editor', () => {
  it.each(fixtures.fixtures.map((source) => [source.path, source] as const))(
    '%s carries the pinned Java manipulators',
    async (_path, source) => {
      expect(createHash('sha256').update(source.blk).digest('hex')).toBe(
        source.sha256,
      );
      const left = source.javaLeftManipulatorName;
      const right = source.javaRightManipulatorName;

      const imported = await importBLKDefinition(source.blk);
      if (!imported.success) throw new Error(JSON.stringify(imported.error));
      const definition = imported.data.definition;
      expect(definition).toMatchObject({
        manipulators: {
          leftArm: contractName(left),
          rightArm: contractName(right),
        },
        blkSource: {
          handlerUnit: {
            leftManipulator: EDITOR_TYPE[left],
            rightManipulator: EDITOR_TYPE[right],
          },
        },
      });

      const state = mapBattleArmorDefinitionToState(definition);
      expect([state.leftManipulator, state.rightManipulator]).toEqual([
        EDITOR_TYPE[left],
        EDITOR_TYPE[right],
      ]);
    },
  );

  it('covers no manipulator, asymmetric arms and a single arm', () => {
    const pairs = fixtures.fixtures.map((source) => [
      source.javaLeftManipulatorName,
      source.javaRightManipulatorName,
    ]);
    expect(pairs).toEqual(
      expect.arrayContaining([
        ['None', 'None'],
        ['BAHeavyBattleClaw', 'BABasicManipulator'],
        ['BABattleClaw', 'None'],
      ]),
    );
  });
});
