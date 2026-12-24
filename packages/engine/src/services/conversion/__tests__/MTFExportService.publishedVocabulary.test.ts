import archer1A from '../../../../../../public/data/units/battlemechs/1-age-of-war/standard/Archer ARC-1A.json';
import shadowHawkLam from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Shadow Hawk LAM SHD-X1.json';
import axman1N from '../../../../../../public/data/units/battlemechs/3-succession-wars/advanced/Axman AXM-1N.json';
import shadowHawkC from '../../../../../../public/data/units/battlemechs/3-succession-wars/advanced/Shadow Hawk C.json';
import atlasC from '../../../../../../public/data/units/battlemechs/3-succession-wars/experimental/Atlas C.json';
import devastator from '../../../../../../public/data/units/battlemechs/3-succession-wars/experimental/Devastator DVS-2-EC.json';
import highlander from '../../../../../../public/data/units/battlemechs/5-civil-war/advanced/Highlander IIC 2.json';
/**
 * Published 'Mechs whose MTF file states more than one technology, a heat sink
 * kind with a side, a LAM kind, a RISC heat sink kit, full head ejection or the
 * Unofficial level:
 * exported and read back they keep all of it.
 */
import battleAxeRisc from '../../../../../../public/data/units/battlemechs/6-dark-age/standard/BattleAxe BKX-RISC.json';
import { MTFExportService } from '../MTFExportService';
import { MTFParserService } from '../MTFParserService';

const FIELDS = [
  'techBase',
  'componentTechBases',
  'rulesLevel',
  'engine',
  'heatSinks',
  'armor',
  'lamType',
  'riscHeatSinkOverrideKit',
  'fullHeadEjection',
] as const;

type Stated = Partial<Record<(typeof FIELDS)[number], unknown>>;

const stated = (unit: Stated) =>
  Object.fromEntries(FIELDS.map((field) => [field, unit[field]]));

it.each([
  ['Mixed, Inner Sphere chassis and Clan engine', shadowHawkC],
  ['Mixed, Clan chassis and engine', atlasC],
  ['Mixed, Clan chassis and Inner Sphere engine', devastator],
  ['laser heat sinks', highlander],
  ['a bimodal LAM', shadowHawkLam],
  ['a RISC heat sink kit', battleAxeRisc],
  ['full head ejection', axman1N],
  ['the Unofficial level', archer1A],
] as const)('keeps %s through export and import', (_, unit) => {
  const exported = new MTFExportService().export(
    unit as Parameters<MTFExportService['export']>[0],
  );
  expect(exported.errors).toEqual([]);
  const imported = new MTFParserService().parse(exported.content ?? '');
  expect(imported.errors).toEqual([]);
  expect(stated(imported.unit as Stated)).toEqual(stated(unit as Stated));
});

it('writes full head ejection as MegaMek does and reads only that text', () => {
  const content = new MTFExportService().export(
    axman1N as unknown as Parameters<MTFExportService['export']>[0],
  ).content!;
  expect(content).toContain('\nejection:Full Head Ejection System\n');
  const seat = content.replace('Full Head Ejection System', 'Ejection Seat');
  const imported = new MTFParserService().parse(seat).unit as Stated;
  expect(imported.fullHeadEjection).toBeUndefined();
});
