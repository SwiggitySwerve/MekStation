import fs from 'fs';
import path from 'path';

import { buildBattleArmorUnitObject } from '@/components/customizer/battlearmor/buildBattleArmorUnitObject';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { ManipulatorType } from '@/types/unit/PersonnelInterfaces';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';

// Row 2.2.39: an untouched arm saves exactly its stored manipulator name, an
// edited arm saves the editor value, and the record sheet prints MegaMek's
// short name (MiscType.java:11500-11821, pin 48fcb2f64).

type Arm = 'leftArm' | 'rightArm';
type Manipulators = Record<Arm, string | null | undefined>;
const SALAMANDER = 'Salamander Battle Armor (Anti-Infantry)(Sqd4).json';

function raw(file: string): { equipment: { name: string }[] } {
  return JSON.parse(
    fs.readFileSync(path.join('public/data/units/battlearmor', file), 'utf8'),
  );
}
function catalog(file: string): IUnitContract {
  return UnitContract.parse(raw(file));
}
function open(definition: IUnitContract) {
  return createBattleArmorStore(mapBattleArmorDefinitionToState(definition));
}
type Store = ReturnType<typeof open>;
function save(store: Store): IUnitContract {
  const state = store.getState();
  return UnitContract.parse(
    serializeCustomSmallUnitState(state, {
      id: 'custom-ba',
      chassis: state.chassis,
      variant: state.model,
      era: Era.DARK_AGE,
    }),
  );
}
function manipulators(definition: IUnitContract): Manipulators {
  return (definition as { manipulators: Manipulators }).manipulators;
}
function sheet(store: Store) {
  const state = store.getState();
  return buildBattleArmorUnitObject({ ...state, source: state }).manipulators;
}
function setArm(store: Store, arm: Arm, value: ManipulatorType) {
  if (arm === 'leftArm') store.getState().setLeftManipulator(value);
  else store.getState().setRightManipulator(value);
}
const other = (arm: Arm): Arm => (arm === 'leftArm' ? 'rightArm' : 'leftArm');

beforeEach(() => localStorage.clear());

describe('magnetic battle claws through an edited save', () => {
  it('saves the untouched catalog suit unchanged and prints the exact claw', () => {
    const store = open(catalog(SALAMANDER));
    expect(store.getState().leftManipulator).toBe(ManipulatorType.BATTLE);

    const saved = save(store);

    expect(manipulators(saved)).toEqual({
      leftArm: 'BABattleClawMagnets',
      rightArm: 'BABattleClawMagnets',
    });
    expect(sheet(store)).toEqual({
      left: 'Magnetic Battle Claw',
      right: 'Magnetic Battle Claw',
    });
  });

  it.each(['leftArm', 'rightArm'] as const)(
    'keeps the untouched arm when only the %s is edited',
    (edited) => {
      const store = open(catalog(SALAMANDER));
      setArm(store, edited, ManipulatorType.BASIC);

      expect(manipulators(save(store))).toEqual({
        [edited]: 'Basic',
        [other(edited)]: 'BABattleClawMagnets',
      });
      expect(sheet(store)).toEqual({
        [edited === 'leftArm' ? 'left' : 'right']: 'Basic Manipulator',
        [edited === 'leftArm' ? 'right' : 'left']: 'Magnetic Battle Claw',
      });
    },
  );

  // An arm edited back to the type its stored name opens as is no longer an
  // edit: it saves the stored name again (battlearmor/RULES.md, Manipulators).
  it('saves the stored name for an arm edited back to its shown type', () => {
    const store = open(catalog(SALAMANDER));
    setArm(store, 'rightArm', ManipulatorType.BASIC);
    setArm(store, 'rightArm', ManipulatorType.BATTLE);

    expect(manipulators(save(store))).toEqual({
      leftArm: 'BABattleClawMagnets',
      rightArm: 'BABattleClawMagnets',
    });
  });

  it('keeps the untouched arm through save, reopen and a second edit', () => {
    const first = open(catalog(SALAMANDER));
    setArm(first, 'rightArm', ManipulatorType.BASIC);
    const reopened = open(save(first));
    expect(reopened.getState().rightManipulator).toBe(ManipulatorType.BASIC);
    expect(sheet(reopened)).toEqual({
      left: 'Magnetic Battle Claw',
      right: 'Basic Manipulator',
    });

    setArm(reopened, 'rightArm', ManipulatorType.ARMORED_GLOVE);

    expect(manipulators(save(reopened))).toEqual({
      leftArm: 'BABattleClawMagnets',
      rightArm: 'Armored Glove',
    });
  });

  it('keeps a heavy magnetic claw when the other arm is edited', () => {
    // No catalog suit carries BAHeavyBattleClawMagnets; the editor folds it
    // into Heavy Battle the same way, so give a heavy-claw suit one.
    const source = raw('Black Wolf Battle Armor [ERSPL](Sqd4).json');
    const definition = UnitContract.parse({
      ...source,
      manipulators: { leftArm: null, rightArm: 'BAHeavyBattleClawMagnets' },
      equipment: source.equipment.map((mount) =>
        mount.name === 'BAHeavyBattleClaw'
          ? {
              ...mount,
              id: 'baheavybattleclawmagnets',
              name: 'BAHeavyBattleClawMagnets',
            }
          : mount,
      ),
    });
    const store = open(definition);
    expect(store.getState().rightManipulator).toBe(
      ManipulatorType.HEAVY_BATTLE,
    );
    setArm(store, 'leftArm', ManipulatorType.BASIC);

    expect(manipulators(save(store))).toEqual({
      leftArm: 'Basic',
      rightArm: 'BAHeavyBattleClawMagnets',
    });
    expect(sheet(store)).toEqual({
      left: 'Basic Manipulator',
      right: 'Heavy Magnetic Battle Claw',
    });
  });
});

// One catalog suit per stored name (probe: parity-lane/w2239/probe).
it.each([
  ['Aerie PA(L) (Sqd4).json', 'rightArm', 'BAArmoredGlove', 'Armored Glove'],
  [
    'Achileus Light Battle Armor (WoB)(Sqd4).json',
    'leftArm',
    'BABasicManipulator',
    'Basic Manipulator',
  ],
  [
    'Fa Shih Battle Armor 2 [MG](Sqd4).json',
    'leftArm',
    'BABasicManipulatorMineClearance',
    'Mine Clearance Equipment',
  ],
  [
    'Amazon Battle Armor [MRR](Sqd4).json',
    'leftArm',
    'BABattleClaw',
    'Battle Claw',
  ],
  [SALAMANDER, 'rightArm', 'BABattleClawMagnets', 'Magnetic Battle Claw'],
  [
    "Afreet Medium Battle Armor (Hell's Horses)(Sqd4).json",
    'leftArm',
    'BABattleClawVibro',
    'Vibro-Claw',
  ],
  [
    'Black Wolf Battle Armor [ERSPL](Sqd4).json',
    'rightArm',
    'BAHeavyBattleClaw',
    'Heavy Battle Claw',
  ],
  [
    "Clan Medium Battle Armor (Naval) 'Bär' (Sqd4).json",
    'leftArm',
    'BAHeavyBattleClawVibro',
    'Heavy Vibro-Claw',
  ],
  [
    'Ailette Rescue PA(L) (Sqd4).json',
    'leftArm',
    'BASalvageArm',
    'Salvage Arm',
  ],
  [
    'Groundhog Exoskeleton CEX-205 [Cargo Lifter](Sqd4).json',
    'leftArm',
    'BACargoLifter',
    'Cargo Lifter',
  ],
  [
    'Groundhog Exoskeleton CEX-205 [Industrial Drill](Sqd4).json',
    'leftArm',
    'BAIndustrialDrill',
    'Industrial Drill',
  ],
  ['Black Wolf Battle Armor [ERSPL](Sqd4).json', 'leftArm', null, 'None'],
] as const)(
  '%s: the %s keeps %s through an edit of the other arm and prints %s',
  (file, arm, stored, printed) => {
    const store = open(catalog(file));
    expect(sheet(store)?.[arm === 'leftArm' ? 'left' : 'right']).toBe(printed);
    const edited = other(arm);
    setArm(
      store,
      edited,
      store.getState()[
        edited === 'leftArm' ? 'leftManipulator' : 'rightManipulator'
      ] === ManipulatorType.SALVAGE_ARM
        ? ManipulatorType.CARGO_LIFTER
        : ManipulatorType.SALVAGE_ARM,
    );

    const saved = manipulators(save(store));

    expect(saved[arm]).toBe(stored);
    expect(saved[edited]).not.toBe(manipulators(catalog(file))[edited]);
    expect(sheet(store)?.[arm === 'leftArm' ? 'left' : 'right']).toBe(printed);
  },
);
