/** @spec openspec/specs/record-sheet-export/spec.md */
import fs from 'node:fs';
import path from 'node:path';

import { buildBattleArmorUnitObject } from '@/components/customizer/battlearmor/buildBattleArmorUnitObject';
import { buildProtoMechUnitObject } from '@/components/customizer/protomech/buildProtoMechUnitObject';
import { getMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { selectProtoMechTemplate } from '@/services/printing/svgRecordSheetRenderer/protomech/selectTemplate';
import {
  renderBattleArmorTemplated,
  renderProtoMechTemplated,
} from '@/services/printing/svgRecordSheetRenderer/renderTemplated';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { UnitContract } from '@/types/contracts';
import { PaperSize } from '@/types/printing';
import {
  BattleArmorRecordSheetDataSchema,
  ProtoMechRecordSheetDataSchema,
} from '@/types/printing/RecordSheetSchemas';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';

import { initializeEquipment } from './catalogRecordSheets.helpers';
import { recordSheetAssets, serveRecordSheetSVG } from './recordSheetAssets';

beforeAll(initializeEquipment);
afterEach(() => jest.restoreAllMocks());
const service = new RecordSheetService();
function unit(file: string) {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join('public/data/units', file), 'utf8')),
  );
}

function armor() {
  const source = mapBattleArmorDefinitionToState(
    unit('battlearmor/Buraq Fast Battle Armor (Support)(Sqd4).json'),
  );
  return BattleArmorRecordSheetDataSchema.parse(
    service.extractData(buildBattleArmorUnitObject({ ...source, source })),
  );
}

function shedu() {
  return mapBattleArmorDefinitionToState(
    unit('battlearmor/Shedu Assault Battle Armor (Capture Team)(Sqd6).json'),
  );
}

function armorInventory(source: ReturnType<typeof shedu>) {
  return BattleArmorRecordSheetDataSchema.parse(
    service.extractData(buildBattleArmorUnitObject({ ...source, source })),
  );
}

function achileus() {
  return mapBattleArmorDefinitionToState(
    unit('battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json'),
  );
}

// MegaMekLab 62bf1936, PrintBattleArmor.java:91-115,135-137.
// MegaMek 48fcb2f64, BattleArmor.java:1360-1387, MekFileParser.java:710-807.
it('uses the native armor name and actual capability checks across schema validation', () => {
  expect(armorInventory(shedu())).toMatchObject({
    armorType: 'Advanced',
    capabilities: { mechanized: false, swarm: false, leg: false, ap: false },
  });
  expect(armorInventory(achileus())).toMatchObject({
    armorType: 'Stealth (Improved)',
    capabilities: { mechanized: true, swarm: true, leg: true, ap: true },
  });
  expect(armor().capabilities).toEqual({
    mechanized: false,
    swarm: false,
    leg: false,
    ap: false,
  });
});

it('distinguishes riding, swarm, leg and anti-personnel after live edits', () => {
  const state = { ...achileus(), equipment: [], hasAPMount: false };
  const oneArm = { ...state, rightManipulator: ManipulatorType.NONE };
  expect(armorInventory(oneArm).capabilities).toEqual({
    mechanized: true,
    swarm: false,
    leg: false,
    ap: false,
  });
  expect(
    armorInventory({ ...state, motionType: SquadMotionType.UMU }).capabilities,
  ).toEqual({ mechanized: true, swarm: false, leg: true, ap: false });
  expect(
    armorInventory({
      ...oneArm,
      leftManipulator: ManipulatorType.HEAVY_BATTLE_VIBRO,
    }).capabilities,
  ).toEqual({ mechanized: true, swarm: true, leg: true, ap: false });
  expect(
    armorInventory({
      ...state,
      rightManipulator: ManipulatorType.BASIC_MINE_CLEARANCE,
    }).capabilities,
  ).toEqual({ mechanized: true, swarm: true, leg: true, ap: false });
  const gloves = {
    ...state,
    leftManipulator: ManipulatorType.ARMORED_GLOVE,
    rightManipulator: ManipulatorType.ARMORED_GLOVE,
  };
  expect(armorInventory(gloves).capabilities).toMatchObject({
    mechanized: true,
    swarm: true,
    leg: true,
    ap: true,
  });
  expect(
    armorInventory({ ...gloves, weightClass: BattleArmorWeightClass.MEDIUM })
      .capabilities,
  ).toMatchObject({ mechanized: false, swarm: false, leg: false, ap: true });
  expect(
    armorInventory({ ...state, weightClass: BattleArmorWeightClass.HEAVY })
      .capabilities,
  ).toMatchObject({ mechanized: true, swarm: false, leg: false });
  const assault = { ...state, weightClass: BattleArmorWeightClass.ASSAULT };
  expect(armorInventory(assault).capabilities).toMatchObject({
    mechanized: false,
    swarm: false,
    leg: false,
  });
  const equipment = [
    { ...achileus().equipment[0], equipmentId: 'BAMagneticClamp:Body' },
  ];
  expect(armorInventory({ ...assault, equipment }).capabilities).toMatchObject({
    mechanized: true,
    swarm: false,
    leg: false,
  });
  expect(armorInventory({ ...shedu(), equipment }).capabilities).toMatchObject({
    mechanized: false,
    swarm: false,
    leg: false,
  });
});

it.each([PaperSize.LETTER, PaperSize.A4])(
  'removes false checkmarks and unused movement labels on %s',
  async (paper) => {
    const dir = paper === PaperSize.LETTER ? 'templates_us' : 'templates_iso';
    const ids = [
      'checkMechanized',
      'checkSwarm',
      'checkLeg',
      'checkAP',
      'movement_mode_2',
      'mp_2',
    ];
    const content = recordSheetAssets
      ? fs.readFileSync(
          path.join(recordSheetAssets, dir, 'battle_armor_squad.svg'),
          'utf8',
        )
      : `<svg xmlns="http://www.w3.org/2000/svg"><rect id="inventory" width="182" height="63"/><text id="armorType">Standard</text>${ids.map((id) => `<text id="${id}">Default</text>`).join('')}</svg>`;
    serveRecordSheetSVG(() => content);
    for (const [source, name, visibility] of [
      [shedu(), 'Advanced', 'hidden'],
      [achileus(), 'Stealth (Improved)', null],
    ] as const) {
      const svg = await renderBattleArmorTemplated(
        armorInventory(source),
        paper,
      );
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(doc.getElementById('armorType')?.textContent).toBe(name);
      for (const id of ids)
        expect([
          id,
          doc.getElementById(id)?.getAttribute('visibility'),
        ]).toEqual([id, visibility]);
    }
  },
);

function proto() {
  const source = mapProtoMechDefinitionToState(unit('protomechs/Centaur.json'));
  return ProtoMechRecordSheetDataSchema.parse(
    service.extractData(buildProtoMechUnitObject({ ...source, source })),
  );
}

it('includes current battle armor mounts and the four-shot bin in the shared sheet model', () => {
  const rows = armor().equipment;
  expect(rows).toHaveLength(4);
  expect(rows?.[1]).toMatchObject({
    name: 'Advanced SRM 2',
    location: 'Body',
    isWeapon: true,
  });
  expect(rows?.[2]).toMatchObject({
    name: 'Advanced SRM 2 Ammo',
    location: 'Body',
    isAmmo: true,
    ammoCount: 4,
  });
});

// InventoryWriter.java:153-170,309-374 at 62bf1936. Combine identical
// assignments only. Keep exact counts per suit, including after edits.
it('reduces 30 mounts to four rows with both the total and who carries them', () => {
  const state = shedu();
  const rows = armorInventory(state).equipment!;
  expect(rows).toHaveLength(4);
  expect(rows.map((r) => r.quantity)).toEqual([1, 5, 12, 12]);
  expect(rows[1]).toMatchObject({ name: 'BA Advanced', location: 'Body' });
  expect(rows[2]).toMatchObject({
    name: 'Detachable Weapon Pack',
    location: 'Troopers 1–6 · Body · 2 each',
    locationAbbr: 'T1–6 Body ×2',
  });
  expect(rows[3]).toMatchObject({
    name: 'Battle Armor Taser',
    location: 'Troopers 1–6 · Detachable Pack · 2 each',
    locationAbbr: 'T1–6 DWP ×2',
  });
  expect(state.equipment).toHaveLength(30);
});

it('preserves assignments when one suit loses a pack and one carries a different mount', () => {
  const source = shedu();
  const equipment = source.equipment
    .filter((_, i) => i !== 6)
    .map((item, i) =>
      i === 10 ? { ...item, equipmentId: 'ISBATaser', isAPMount: true } : item,
    );
  const rows = armorInventory({ ...source, equipment }).equipment!;
  expect(rows.reduce((sum, r) => sum + r.quantity, 0)).toBe(29);
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'Detachable Weapon Pack',
        quantity: 1,
        location: 'Trooper 1 · Body',
      }),
      expect.objectContaining({
        name: 'Detachable Weapon Pack',
        quantity: 10,
        location: 'Troopers 2–6 · Body · 2 each',
      }),
      expect.objectContaining({
        name: 'Battle Armor Taser',
        quantity: 1,
        location: 'Trooper 2 · Anti-Personnel Mount',
      }),
      expect.objectContaining({
        name: 'Battle Armor Taser',
        quantity: 1,
        location: 'Trooper 2 · Detachable Pack',
      }),
      expect.objectContaining({
        name: 'Battle Armor Taser',
        quantity: 10,
        location: 'Troopers 1, 3–6 · Detachable Pack · 2 each',
      }),
    ]),
  );
});

it('does not pool ammunition, variable sizes, or support and standard mounts', () => {
  const state = mapBattleArmorDefinitionToState(
    unit('battlearmor/Buraq Fast Battle Armor (Support)(Sqd4).json'),
  );
  const ammo = state.equipment[2];
  const equipment = [
    '',
    ':Shots0#',
    ':Shots4#',
    ':Shots4#:SSWM',
    ':Shots4#:SIZE:2',
  ].map((suffix, i) => ({
    ...ammo,
    id: 'test-' + i,
    equipmentId: ammo.name + suffix,
  }));
  const rows = armorInventory({ ...state, equipment }).equipment!;
  expect(rows.map((r) => r.ammoCount)).toEqual([undefined, 0, 4, 4, 4]);
  expect(rows.map((r) => r.location)).toEqual([
    'Body',
    'Body',
    'Body',
    'Body · Squad Support',
    'Body · Size 2',
  ]);
  expect(rows.map((r) => r.quantity)).toEqual([1, 1, 1, 1, 1]);
});

it.each([PaperSize.LETTER, PaperSize.A4])(
  'fits repeated mounts and keeps suit assignments in the %s squad block',
  async (paper) => {
    const dir = paper === PaperSize.LETTER ? 'templates_us' : 'templates_iso';
    const source = recordSheetAssets
      ? fs.readFileSync(
          path.join(recordSheetAssets, dir, 'battle_armor_squad.svg'),
          'utf8',
        )
      : `<svg xmlns="http://www.w3.org/2000/svg"><rect id="inventory" width="182" height="63" x="3" y="45.966"/>${Array.from({ length: 6 }, (_, i) => `<g id="suit${i}"><rect id="pips_${i}" x="24" y="3" width="161" height="10"/></g>`).join('')}</svg>`;
    serveRecordSheetSVG(() => source);
    const svg = await renderBattleArmorTemplated(
      armorInventory(shedu()),
      paper,
    );
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const rows = doc.querySelectorAll('#equipment-rows > g');
    expect(rows).toHaveLength(4);
    for (let suit = 0; suit < 6; suit++) {
      const marks = doc.querySelectorAll(`#suit${suit} circle.ba-armor`);
      expect(marks).toHaveLength(16);
      expect(marks[0].getAttribute('fill')).toBe('#3f3f3f');
      for (const mark of marks)
        expect(mark.getAttribute('stroke')).toBe('#000000');
    }
    expect(rows[2].textContent).toContain(
      '12Detachable Weapon PackT1–6 Body ×2',
    );
    expect(rows[3].textContent).toContain('12Battle Armor TaserT1–6 DWP ×2');
    for (const el of doc.querySelectorAll('#equipment-rows text'))
      expect(el.getAttribute('font-size')).toBe('6px');
  },
);

it('keeps assignments in the fallback drawing when the squad template is missing', async () => {
  jest
    .spyOn(getMmDataAssetService(), 'loadParsedSVG')
    .mockRejectedValue(new Error('missing'));
  const svg = await renderBattleArmorTemplated(armorInventory(shedu()));
  expect(svg).toContain('Armor: Advanced');
  expect(svg).toContain('Detachable Weapon Pack');
  expect(svg).toContain('T1–6 DWP ×2');
  expect(svg).toContain('>12</text>');
});

it('uses readable equipment names and native ProtoMech locations', () => {
  const { equipment } = proto();
  expect(equipment[0]).toMatchObject({
    name: 'SRM 2 (Clan)',
    locationAbbr: 'T',
  });
  expect(equipment[5]).toMatchObject({
    name: 'ER Micro Laser (Clan)',
    locationAbbr: 'MG',
  });
});

it('retains the quad hull and missing main gun across schema validation', () => {
  const source = mapProtoMechDefinitionToState(
    unit('protomechs/Basilisk ProtoMech (Quad).json'),
  );
  const sheet = ProtoMechRecordSheetDataSchema.parse(
    service.extractData(buildProtoMechUnitObject({ ...source, source })),
  );
  expect(selectProtoMechTemplate(sheet)).toBe('protomek_quad');
  expect(sheet).toMatchObject({ isQuad: true, hasMainGun: false });
});

// MegaMekLab 62bf1936, PrintProtoMek.java:91-108. The main gun's
// diagram label belongs to the template, and the weapon name to the inventory.
it.each([true, false])(
  'honors main-gun topology (%s) and blanks an unassigned pilot',
  async (hasMainGun) => {
    const content = `<svg xmlns="http://www.w3.org/2000/svg" width="576" height="139.2">
    <text id="protomekIndex">PROTOMECH #</text>
    <text id="gunnerySkill0">0</text>
    <g id="armor_MG"/><g id="shadow_MG"/><text id="text_MG"><tspan>Main Gun</tspan></text>
    <rect id="inventory" width="173.5" height="63" x="2" y="14.25"/>
  </svg>`;
    serveRecordSheetSVG(() => content);
    const output = await renderProtoMechTemplated({
      ...proto(),
      hasMainGun,
      mainGun: 'CLERMicroLaser',
    });
    const doc = new DOMParser().parseFromString(output, 'image/svg+xml');
    expect(doc.getElementById('protomekIndex')?.textContent).toBe('PROTOMEK 1');
    expect(doc.getElementById('gunnerySkill0')?.textContent).toBe('');
    expect(doc.querySelector('#text_MG tspan')?.textContent).toBe('Main Gun');
    for (const id of ['armor_MG', 'shadow_MG', 'text_MG']) {
      expect(doc.getElementById(id)?.getAttribute('visibility')).toBe(
        hasMainGun ? null : 'hidden',
      );
    }
  },
);

// MegaMekLab 62bf1936, PrintEntity.java:249-258,779-784. Both unit blocks
// have their own inventory rectangle, substantially narrower than a full sheet.
for (const paper of [PaperSize.LETTER, PaperSize.A4]) {
  it.each(['protomech', 'battlearmor'] as const)(
    'draws %s equipment within its ' + paper + ' inventory',
    async (family) => {
      const dir = paper === PaperSize.LETTER ? 'templates_us' : 'templates_iso';
      const key =
        family === 'protomech' ? 'protomek_biped' : 'battle_armor_squad';
      const source = recordSheetAssets
        ? fs.readFileSync(
            path.join(recordSheetAssets, dir, key + '.svg'),
            'utf8',
          )
        : '<svg xmlns="http://www.w3.org/2000/svg"><rect id="inventory" width="173.5" height="63" x="2" y="14.25"/></svg>';
      const load = serveRecordSheetSVG(() => source);
      const output =
        family === 'protomech'
          ? await renderProtoMechTemplated(proto(), paper)
          : await renderBattleArmorTemplated(armor(), paper);
      expect(load).toHaveBeenCalledWith(
        '/record-sheets/' + dir + '/' + key + '.svg',
        expect.any(Function),
      );
      const doc = new DOMParser().parseFromString(output, 'image/svg+xml');
      if (recordSheetAssets) {
        expect(doc.documentElement.getAttribute('viewBox')).toBe(
          paper === PaperSize.LETTER ? '-18 -18 612 792' : '-18 -18 595 842',
        );
      }
      const rows = doc.querySelectorAll('#equipment-rows > g');
      expect(rows).toHaveLength(family === 'protomech' ? 6 : 4);
      expect(rows[2].textContent).toContain(
        family === 'protomech' ? '(10)' : '(4)',
      );
      if (family === 'protomech') expect(rows[3].textContent).toContain('(8)');
      const box = doc.getElementById('inventory')!;
      const right =
        Number(box.getAttribute('x')) + Number(box.getAttribute('width'));
      const bottom =
        Number(box.getAttribute('y')) + Number(box.getAttribute('height'));
      for (const cell of doc.querySelectorAll('#equipment-rows text')) {
        expect(Number(cell.getAttribute('x'))).toBeLessThan(right - 6);
        expect(Number(cell.getAttribute('y'))).toBeLessThan(bottom);
      }
    },
  );
}
