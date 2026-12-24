/**
 * A unit's quirks print on its record sheet, inside a free region of the sheet,
 * and a unit without quirks prints the sheet it always did.
 *
 * The templates here carry the real region ids and geometry of the v0.3.1
 * record sheets; the units are catalog files read by the editor's own loaders.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { IRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';

import { buildAerospaceUnitObject } from '@/components/customizer/aerospace/buildAerospaceUnitObject';
import { buildBattleArmorUnitObject } from '@/components/customizer/battlearmor/buildBattleArmorUnitObject';
import { buildInfantryUnitObject } from '@/components/customizer/infantry/buildInfantryUnitObject';
import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { buildProtoMechUnitObject } from '@/components/customizer/protomech/buildProtoMechUnitObject';
import { buildVehicleUnitObject } from '@/components/customizer/vehicle/buildVehicleUnitObject';
import { resetMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { UnitContract } from '@/types/contracts';
import { PaperSize } from '@/types/printing';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import {
  pickPersistedAerospaceState,
  pickPersistedVehicleState,
} from '@/unit-editor/unitDraftPersistence';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';

import { initializeEquipment } from './catalogRecordSheets.helpers';
import { serveRecordSheetSVG } from './recordSheetAssets';

beforeAll(initializeEquipment);
beforeEach(() => {
  resetMmDataAssetService();
  // Deterministic font boundary: half the font size per character.
  const context = {
    font: '',
    measureText(text: string) {
      const size = parseFloat(/([\d.]+)px/.exec(this.font)?.[1] ?? '10');
      return {
        width: (text.length * size) / 2,
        fontBoundingBoxAscent: size * 0.8,
        fontBoundingBoxDescent: size * 0.2,
      };
    },
  };
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(
      context as unknown as ReturnType<HTMLCanvasElement['getContext']>,
    );
});
afterEach(() => jest.restoreAllMocks());

const service = new RecordSheetService();

function definition(file: string) {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join('public/data/units', file), 'utf8')),
  );
}

interface IBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const NOTES_BOX: IBox = { x: 233.4, y: 262.952, width: 150.6, height: 89.048 };
const notesTemplate = svg(
  375,
  `<g id="notes"/><rect id="fluffImage" x="233.4" y="262.952" width="150.6" height="89.048"/><rect id="inventory" x="3" y="80" width="218" height="200"/>`,
);
const mechTemplate = svg(
  756,
  `<g transform="translate(231.366,69.857)"><rect id="fluffSinglePilot" x="0" y="88" width="144.60001" height="213.14301"/><g transform="translate(3,18)"><rect id="spas0" x="0" y="52" width="142.60001" height="13.5"/></g></g><text id="type"/><text id="bv"/>`,
);

function svg(height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="576" height="${height}">${body}</svg>`;
}

async function render(
  unit: IRecordSheetUnitInput,
  template: string,
  paper = PaperSize.LETTER,
): Promise<string> {
  resetMmDataAssetService();
  serveRecordSheetSVG((url) =>
    url.includes('biped_pips') ? '<svg/>' : template,
  );
  const data = service.extractData(unit);
  if (data.unitType !== 'mech') return service.getSVGString(data, paper);
  // Pips are another owner's work; this template has no pip regions.
  return service.getSVGString(
    {
      ...data,
      armor: { ...data.armor, locations: [] },
      structure: { ...data.structure, locations: [] },
    },
    paper,
  );
}

function parse(source: string): Document {
  return new DOMParser().parseFromString(source, 'image/svg+xml');
}

function printed(source: string): { text: string; lines: Element[] } {
  const lines = Array.from(
    parse(source).querySelectorAll('#recordSheetQuirks text'),
  );
  // A wrapped line keeps its trailing space.
  const text = lines.map((line) => line.textContent).join(' ');
  return { text: text.replace(/ +/g, ' '), lines };
}

/** Every baseline sits inside the box, and every line is no wider than it. */
function expectInside(lines: readonly Element[], box: IBox): void {
  expect(lines.length).toBeGreaterThan(1);
  let previous = box.y;
  for (const line of lines) {
    const x = Number(line.getAttribute('x'));
    const y = Number(line.getAttribute('y'));
    const size = Number(line.getAttribute('font-size'));
    expect(x).toBeGreaterThanOrEqual(box.x);
    expect(y).toBeGreaterThan(previous);
    expect(y).toBeLessThanOrEqual(box.y + box.height);
    expect(
      x + ((line.textContent ?? '').trimEnd().length * size) / 2,
    ).toBeLessThanOrEqual(box.x + box.width + 0.01);
    previous = y;
  }
}

/** The same unit with every quirk removed. */
function withoutQuirks<T extends IRecordSheetUnitInput>(unit: T): T {
  const { quirks: _quirks, weaponQuirks: _weaponQuirks, ...plain } = unit;
  return plain as T;
}

async function expectUnchangedWithoutQuirks(
  unit: IRecordSheetUnitInput,
  template: string,
): Promise<void> {
  const plain = await render(withoutQuirks(unit), template);
  expect(plain).not.toContain('recordSheetQuirks');
  expect(
    await render({ ...unit, quirks: [], weaponQuirks: {} }, template),
  ).toBe(plain);
}

function mech() {
  const state = unitLoaderService.mapToUnitState(
    parseUnit(
      definition(
        'battlemechs/2-star-league/advanced/Dragoon AEM-04.json',
      ) as Parameters<typeof parseUnit>[0],
    ),
    true,
  );
  return buildBattleMechPreviewProjection(state).unitConfig;
}

function vehicle() {
  return mapToVehicleState(definition('vehicles/Red Kite Attack VTOL.json'));
}

function aerospace() {
  const source = definition('aerospace/Starfire SF-1X.json');
  if (!isDefinitionForFamily('aerospace', source))
    throw new Error('Not an aerospace unit');
  return mapAerospaceDefinitionToState(source);
}

describe('quirks on printed record sheets', () => {
  it('prints a BattleMech below its abilities, naming each quirked weapon', async () => {
    const unit = mech();
    const source = await render(unit, mechTemplate);
    const { text, lines } = printed(source);
    expect(text).toContain('Quirks');
    expect(text).toContain('Easy to Maintain');
    expect(text).toContain('Obsolete (2780)');
    expect(text).toContain('Modular Weapon: ER PPC — Left Arm;');
    expect(text).toContain('Gauss Rifle — Right Arm');
    // Local coordinates of the fluff region.
    expectInside(lines, { x: 0, y: 88, width: 144.6, height: 213.15 });
    await expectUnchangedWithoutQuirks(unit, mechTemplate);
  });

  it('starts below a long ability list on a BattleMech', async () => {
    const data = service.extractData(mech());
    if (data.unitType !== 'mech') throw new Error('Wrong sheet family');
    serveRecordSheetSVG(() => mechTemplate);
    const output = await service.getSVGString({
      ...data,
      armor: { ...data.armor, locations: [] },
      structure: { ...data.structure, locations: [] },
      specialAbilities: Array.from({ length: 20 }, (_, index) => ({
        abilityId: `ability-${index}`,
        displayName: `Ability ${index}`,
        category: 'gunnery',
        headline: `Very Long Special Ability Number ${index}`,
        truncatedDescription: '',
      })),
    });
    const abilities = Array.from(
      parse(output).querySelectorAll('#specialAbilitiesBlock text'),
    );
    const last = Number(abilities[abilities.length - 1].getAttribute('y'));
    // The ability list sits in a group 18 lower than the fluff region.
    expect(Number(printed(output).lines[0].getAttribute('y'))).toBeGreaterThan(
      last + 18,
    );
  });

  it('prints a vehicle in the notes block', async () => {
    const state = vehicle();
    const unit = buildVehicleUnitObject(state);
    const { text, lines } = printed(await render(unit, notesTemplate));
    expect(text).toContain('Dual VTOL Rotor');
    expect(text).toContain('Ammo Feed Problem: ');
    expect(text).toContain('Medium Chemical Laser — Turret (x4)');
    expectInside(lines, NOTES_BOX);
    await expectUnchangedWithoutQuirks(unit, notesTemplate);
    expect(pickPersistedVehicleState(state)).toMatchObject({
      quirks: state.quirks,
      weaponQuirks: state.weaponQuirks,
    });
  });

  it('stops naming a weapon that is no longer mounted', async () => {
    const unit = buildVehicleUnitObject({ ...vehicle(), equipment: [] });
    const { text } = printed(await render(unit, notesTemplate));
    expect(text).toContain('Dual VTOL Rotor');
    expect(text).not.toContain('Chemical Laser');
  });

  it('prints an aerospace fighter in the notes block', async () => {
    const state = aerospace();
    const unit = buildAerospaceUnitObject(state);
    const { text, lines } = printed(await render(unit, notesTemplate));
    expect(text).toContain('Obsolete (3045)');
    expect(text).toContain('Modular Weapon: ');
    expect(text).toContain('Medium Laser — Left Wing (x2)');
    expectInside(lines, NOTES_BOX);
    await expectUnchangedWithoutQuirks(unit, notesTemplate);
    expect(pickPersistedAerospaceState(state)).toMatchObject({
      quirks: state.quirks,
      weaponQuirks: state.weaponQuirks,
    });
  });

  it('prints battle armor on the free page below its block', async () => {
    const state = mapBattleArmorDefinitionToState(
      definition('battlearmor/Shen Long Battle Armor [MG](Sqd6).json'),
    );
    const unit = buildBattleArmorUnitObject({ ...state, source: state });
    const template = svg(
      136.2,
      `<rect id="inventory" x="3" y="45.966" width="182" height="63"/>`,
    );
    const { text, lines } = printed(await render(unit, template));
    expect(text).toContain('Modular Weapon: ');
    expect(text).toContain('Squad (x4)');
    expectInside(lines, { x: 0, y: 136.2, width: 576, height: 200 });
    await expectUnchangedWithoutQuirks(unit, template);
  });

  it('prints a ProtoMech on the free page below its block', async () => {
    const state = mapProtoMechDefinitionToState(
      definition('protomechs/Minotaur XP.json'),
    );
    const unit = buildProtoMechUnitObject({ ...state, source: state });
    const template = svg(
      139.2,
      `<rect id="inventory" width="173.5" height="63" x="2" y="14.25"/>`,
    );
    const { text, lines } = printed(await render(unit, template));
    expect(text).toContain('Distracting');
    expectInside(lines, { x: 0, y: 139.2, width: 576, height: 200 });
    await expectUnchangedWithoutQuirks(unit, template);
  });

  it('adds an infantry platoon’s quirks to its notes block', async () => {
    const source = definition(
      'infantry/clan-field-gun-point-motorized-ac5-basic.json',
    );
    const mapped = mapInfantryDefinition(source);
    const state = {
      ...createDefaultInfantryState(mapped),
      ...mapped,
      librarySource: { ...source, quirks: ['distracting', 'easy_maintain'] },
    };
    const unit = buildInfantryUnitObject({ ...state, source: state });
    const template = svg(
      174,
      `<rect id="notes" x="3.46" y="100.441" width="110.14" height="42.345"/>`,
    );
    const output = await render(unit, template);
    expect(parse(output).documentElement.textContent).toContain(
      'Quirks: Distracting; Easy to Maintain',
    );
    const plain = await render(withoutQuirks(unit), template);
    expect(plain).not.toContain('Quirks');
  });

  it('prints a capital ship in the notes block of its first page', async () => {
    const source = definition('capital/Nagasawa.json');
    serveRecordSheetSVG(() =>
      svg(
        756,
        `<rect id="inventory" x="3" y="80" width="218" height="400"/><g id="notes"/><rect id="fluffImage" x="3.966" y="494.4" width="224.4" height="84.72"/>`,
      ),
    );
    const [first, ...rest] = await service.getSVGPages(
      service.extractCapitalData(source),
    );
    const { text, lines } = printed(first);
    expect(text).toContain('Easy to Maintain');
    expect(text).toContain('Modular Weapon: PPC Bay — Nose;');
    expectInside(lines, { x: 3.966, y: 494.4, width: 224.4, height: 84.72 });
    for (const page of rest) expect(page).not.toContain('recordSheetQuirks');
  });
});
