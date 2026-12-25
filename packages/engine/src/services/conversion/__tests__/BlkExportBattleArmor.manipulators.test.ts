/**
 * A new suit has its manipulators as settings, a loaded one as mounted items.
 * MegaMek knows only the items (BattleArmor.java:1820-1828, 48fcb2f64), so the
 * file names both kinds once.
 */

import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  BattleArmorChassisType,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultBattleArmorState,
  type BattleArmorState,
} from '@/unit-editor/battleArmorState';

import { getBlkExportService } from '../BlkExportServiceCore';

const suit = (edit: Partial<BattleArmorState> = {}): BattleArmorState => ({
  ...createDefaultBattleArmorState({
    name: 'Probe A',
    techBase: TechBase.INNER_SPHERE,
  }),
  ...edit,
});
const clawLines = (state: BattleArmorState) => {
  const file = getBlkExportService().export(state);
  if (!file.content) throw new Error(file.errors.join('; '));
  return file.content
    .split('\n')
    .filter((line) => /^BA.*(Claw|Manipulator|Glove|Lifter)/.test(line));
};

it('writes the two battle claws of a new suit', () => {
  expect(clawLines(suit())).toEqual(['BABattleClaw:LA', 'BABattleClaw:RA']);
});

it('writes each arm as it is set, and nothing for an empty arm', () => {
  expect(
    clawLines(
      suit({
        leftManipulator: ManipulatorType.NONE,
        rightManipulator: ManipulatorType.ARMORED_GLOVE,
      }),
    ),
  ).toEqual(['BAArmoredGlove:RA']);
});

it('writes a mounted claw once', () => {
  const state = suit();
  const mount = {
    ...state.equipment[0],
    id: 'claw',
    equipmentId: 'BABattleClawMagnets',
    name: 'BABattleClawMagnets',
    location: BattleArmorLocation.LEFT_ARM,
    isRearMounted: false,
    isTurretMounted: false,
    isAPMount: false,
    isModular: false,
  };
  expect(clawLines({ ...state, equipment: [mount] })).toEqual([
    'BABattleClawMagnets:LA',
    'BABattleClaw:RA',
  ]);
});

it('writes none for a quad, which has no arms', () => {
  expect(clawLines(suit({ chassisType: BattleArmorChassisType.QUAD }))).toEqual(
    [],
  );
});

it('reads the claws of a new suit back', async () => {
  const file = getBlkExportService().export(suit());
  const imported = await importBLKDefinition(file.content ?? '');
  if (!imported.success) throw new Error(imported.error.message);
  const editor = mapFamilyState('battlearmor', imported.data.definition, {
    source: 'custom',
    id: 'probe',
    family: 'battlearmor',
  });
  expect(editor.state).toMatchObject({
    leftManipulator: ManipulatorType.BATTLE,
    rightManipulator: ManipulatorType.BATTLE,
  });
});
