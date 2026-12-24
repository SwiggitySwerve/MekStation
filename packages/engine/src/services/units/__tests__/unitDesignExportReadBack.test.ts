/**
 * Download read-back compares each Battle Armor mount by its native entity
 * location (Squad or Point, or Trooper N) and its AP flag as well as by item
 * and suit location, through the real BLK writer and importer.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKFile.java:1039-1059`: the squad or point block and each `Trooper N`
 *   block are written separately, and slotless gear is written bare.
 * - `BattleArmor.java:274-276`: `Squad` (IS) and `Point` (Clan) both name
 *   LOC_SQUAD; `Trooper N` is location N.
 * - `BLKBattleArmorFile.java:197-236,278-289`: `:APM` on a weapon line marks
 *   it AP-mounted.
 */
import fs from 'fs';

import type { IUnitContract } from '@/types/contracts';
import type { IBattleArmorMountedEquipment } from '@/types/unit/PersonnelInterfaces';
import type { BattleArmorState } from '@/unit-editor/battleArmorState';

import { exportBattleArmorUnit } from '@/services/conversion/BlkExportBattleArmor';

import { importBLKDefinition } from '../importBLKDefinition';
import { placementCaveats, rewriteCaveats } from '../unitDesignExportReadBack';
import { mapBattleArmorDefinitionToState } from '../unitLoaderService/smallUnitDefinitionMapper';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

/** IS suit: an AP-mounted assault rifle, a Body ECM, slotless jump jets. */
const ACHILEUS =
  'public/data/units/battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json';

function savedSuit(
  edit: (
    mount: IBattleArmorMountedEquipment,
  ) => IBattleArmorMountedEquipment = (mount) => mount,
): BattleArmorState {
  const state = mapBattleArmorDefinitionToState({
    ...JSON.parse(fs.readFileSync(ACHILEUS, 'utf8')),
    family: 'battlearmor',
  } as IUnitContract);
  return { ...state, equipment: state.equipment.map(edit) };
}

const ecmOnTrooper2 = (mount: IBattleArmorMountedEquipment) =>
  mount.equipmentId === 'IS BA ECM'
    ? { ...mount, unitLocation: 'Trooper 2' }
    : mount;

/** Write the suit, optionally alter the file, and read it back as Edit does. */
async function readBack(
  saved: BattleArmorState,
  alter: (content: string) => string = (content) => content,
): Promise<{ content: string; state: BattleArmorState }> {
  const written = exportBattleArmorUnit(saved);
  if (!written.success || !written.content)
    throw new Error(written.errors.join('; '));
  const imported = await importBLKDefinition(alter(written.content));
  if (!imported.success) throw new Error(JSON.stringify(imported.error));
  return {
    content: written.content,
    state: mapBattleArmorDefinitionToState(
      imported.data.definition as unknown as IUnitContract,
    ),
  };
}

/** Move one line out of a `<Tag>` block into the end of another. */
function moveLine(content: string, line: string, from: string, to: string) {
  const without = content.replace(
    new RegExp(`(<${from}>[\\s\\S]*?)\\n${line}(?=\\n)`),
    '$1',
  );
  return without.replace(`</${to}>`, `${line}\n</${to}>`);
}

describe('Battle Armor mount read-back', () => {
  it('passes a faithful file with trooper, AP and slotless mounts', async () => {
    const saved = savedSuit(ecmOnTrooper2);
    const { content, state } = await readBack(saved);
    expect(content).toMatch(/<Trooper 2 Equipment>\n[^<]*ECM/);
    expect(content).toContain('InfantryAssaultRifle:APM:LA');
    expect(content).toMatch(/<slotless_equipment>\nBAJumpJet/);
    expect(placementCaveats(saved, state)).toEqual([]);
  });

  it('uses the same trooper block as the writer despite case and whitespace', async () => {
    const saved = savedSuit((mount) =>
      mount.equipmentId === 'IS BA ECM'
        ? { ...mount, unitLocation: '  trooper   02 ' }
        : mount,
    );
    const { content, state } = await readBack(saved);
    expect(content).toMatch(/<Trooper 2 Equipment>\n[^<]*ECM/);
    expect(placementCaveats(saved, state)).toEqual([]);
  });

  it('distinguishes slotless gear from gear moved into the squad block', async () => {
    const saved = savedSuit();
    const { state } = await readBack(saved, (content) =>
      moveLine(content, 'BAJumpJet', 'slotless_equipment', 'Squad Equipment'),
    );
    expect(
      state.equipment.some(
        (mount) =>
          mount.equipmentId === 'BAJumpJet' && mount.unitLocation === 'Squad',
      ),
    ).toBe(true);
    expect(placementCaveats(saved, state)).toEqual([
      expect.stringMatching(
        /does not place as saved: BAJumpJet .*\(slotless\)/,
      ),
      expect.stringMatching(
        /placed differently when the file is read: BAJumpJet /,
      ),
    ]);
  });

  it('reads Point, Squad and an unset unit location as the same shared block', async () => {
    // An IS suit writes all three into <Squad Equipment> and reads them back
    // as "Squad"; none of them is a difference.
    let index = 0;
    const saved = savedSuit((mount) => {
      if (mount.unitLocation !== 'Squad') return mount;
      index += 1;
      if (index === 1) return { ...mount, unitLocation: 'Point' };
      if (index === 2) {
        const { unitLocation: _unset, ...rest } = mount;
        return rest;
      }
      return mount;
    });
    expect(index).toBeGreaterThan(2);
    const { state } = await readBack(saved);
    expect(placementCaveats(saved, state)).toEqual([]);
  });

  it('names a trooper mount the file reads back in the squad', async () => {
    const saved = savedSuit(ecmOnTrooper2);
    const { state } = await readBack(saved, (content) =>
      moveLine(
        content,
        'IS BA ECM:Body',
        'Trooper 2 Equipment',
        'Squad Equipment',
      ),
    );
    expect(
      state.equipment.find((mount) => mount.name.includes('ECM'))?.unitLocation,
    ).toBe('Squad');
    expect(placementCaveats(saved, state)).toEqual([
      'Equipment the file does not place as saved: IS BA ECM in Body (Trooper 2).',
      'Equipment placed differently when the file is read: IS BA ECM in Body.',
    ]);
  });

  it('names a squad mount the file reads back on one trooper', async () => {
    const saved = savedSuit();
    const { state } = await readBack(saved, (content) =>
      moveLine(
        content.replace(
          '</Squad Equipment>',
          '</Squad Equipment>\n\n<Trooper 3 Equipment>\n</Trooper 3 Equipment>',
        ),
        'IS BA ECM:Body',
        'Squad Equipment',
        'Trooper 3 Equipment',
      ),
    );
    expect(
      state.equipment.find((mount) => mount.name.includes('ECM'))?.unitLocation,
    ).toBe('Trooper 3');
    expect(placementCaveats(saved, state)).toEqual([
      'Equipment the file does not place as saved: IS BA ECM in Body.',
      'Equipment placed differently when the file is read: IS BA ECM in Body (Trooper 3).',
    ]);
  });

  it('names a weapon whose AP mounting the file loses', async () => {
    const saved = savedSuit();
    const { state } = await readBack(saved, (content) =>
      content.replace('InfantryAssaultRifle:APM:LA', 'InfantryAssaultRifle:LA'),
    );
    expect(placementCaveats(saved, state)).toEqual([
      'Equipment the file does not place as saved: InfantryAssaultRifle in Left Arm (AP mount).',
      'Equipment placed differently when the file is read: InfantryAssaultRifle in Left Arm.',
    ]);
  });
});

describe('non-Battle Armor mount read-back', () => {
  it.each(['splitSlots', 'spreadSlots'])(
    'reports a change only in the secondary cells of %s',
    (field) => {
      const design = (slots: number[]) => {
        const part = { location: 'Right Torso', slots };
        return {
          unitType: 'BattleMech',
          equipment: [
            {
              equipmentId: 'ac-20',
              location: 'Right Arm',
              slots: [4, 5, 6, 7, 8, 9, 10, 11],
              [field]: field === 'splitSlots' ? part : [part],
            },
          ],
        };
      };
      const saved = design([1, 2]);
      expect(placementCaveats(saved, design([2, 1]))).toEqual([]);
      expect(placementCaveats(saved, design([1, 3]))).toEqual([
        expect.stringMatching(
          /does not place as saved: ac-20 .*Right Torso slots 1,2/,
        ),
        expect.stringMatching(
          /placed differently .*ac-20 .*Right Torso slots 1,3/,
        ),
      ]);
    },
  );

  it('compares spread cells as a group for each mount', () => {
    const torso = { location: 'Right Torso', slots: [1, 2] };
    const design = (reverse: boolean, swap: boolean) => ({
      unitType: 'BattleMech',
      equipment: [0, 1].map((slot) => {
        const head = {
          location: 'Head',
          slots: [3 + (swap ? 1 - slot : slot)],
        };
        return {
          equipmentId: 'targeting-computer',
          location: 'Right Arm',
          slots: [slot],
          spreadSlots: reverse ? [head, torso] : [torso, head],
        };
      }),
    });
    const saved = design(false, false);
    expect(placementCaveats(saved, design(true, false))).toEqual([]);
    expect(placementCaveats(saved, design(false, true))).toHaveLength(2);
  });

  // Characterization captured before the BA change: mech and vehicle mounts
  // still compare by item spelling, location, rear facing and slots only.
  it('keeps item, location, rear and slot keys, ignoring BA-only fields', () => {
    const saved = {
      unitType: 'BattleMech',
      equipment: [
        { equipmentId: 'medium-laser', location: 'Right Arm', slots: [3, 2] },
        {
          equipmentId: 'LRM 20',
          location: 'Center Torso',
          isRearMounted: true,
        },
        {
          equipmentId: 'small-laser',
          location: 'Head',
          unitLocation: 'Trooper 2',
          isAPMount: true,
        },
      ],
    };
    const readBackState = {
      unitType: 'BattleMech',
      equipment: [
        { equipmentId: 'Medium Laser', location: 'Right Arm', slots: [2, 3] },
        { equipmentId: 'lrm-20', location: 'Center Torso' },
        { equipmentId: 'Small Laser', location: 'Head' },
      ],
    };
    expect(placementCaveats(saved, readBackState)).toEqual([
      'Equipment the file does not place as saved: LRM 20 in Center Torso (rear).',
      'Equipment placed differently when the file is read: lrm-20 in Center Torso.',
    ]);
  });
});

it('says a line moved when the second write only puts it elsewhere', () => {
  const rewritten = { content: 'Sink\nLaser\nCASE', errors: [] };
  expect(
    rewriteCaveats(
      'Laser\nSink\nAmmo',
      rewritten as unknown as Parameters<typeof rewriteCaveats>[1],
    ),
  ).toEqual([
    expect.stringMatching(/ moves "\w+".*loses "Ammo".*gains "CASE"/),
  ]);
});
