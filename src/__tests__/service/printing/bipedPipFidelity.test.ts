import fs from 'fs';
import path from 'path';

import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { getMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { fillArmorPips } from '@/services/printing/svgRecordSheetRenderer/armor';
import { fillStructurePips } from '@/services/printing/svgRecordSheetRenderer/structure';
import { parseSVGTemplate } from '@/services/printing/svgRecordSheetRenderer/template';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitContract } from '@/types/contracts';
import { PaperSize } from '@/types/printing';

import { catalog, initializeEquipment } from './catalogRecordSheets.helpers';
/**
 * @spec openspec/specs/record-sheet-export/spec.md
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878
 * PrintMek.java:408-425,541-562,575-604,636-639.
 */
import { recordSheetAssets, serveRecordSheetSVG } from './recordSheetAssets';

const service = new RecordSheetService();
const paths = (n: number) => '<path d="M1 1h1"/>'.repeat(n);
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const region = (id: string) =>
  `<g id="${id}"><rect x="0" y="0" width="45" height="35"/></g>`;
const sheet = () =>
  parseSVGTemplate(
    svg(`
  <g id="canonArmorPips"/><g id="canonStructurePips"/>
  <text id="textArmor_CT"/><text id="textArmor_CTR"/><text id="textIS_LT"/>
  ${region('armorPipsCT')}${region('armorPipsCTR')}${region('armorPipsHD')}${region('armorPipsHD_SH')}
  ${region('isPipsLT')}<g id="isPipsHD">${paths(3)}</g>
  <g id="isPipsHD_SH" visibility="hidden">${paths(4)}</g>
`),
    'biped',
  );
const armor = (current: number, rear = 0) => ({
  type: 'Standard',
  totalPoints: current + rear,
  locations: [
    {
      location: 'Center Torso',
      abbreviation: 'CT',
      current,
      rear,
      maximum: 62,
    },
  ],
});
const structure = (head: number, side = 0) => ({
  type: 'Standard',
  totalPoints: head + side,
  locations: [
    { location: 'Head', abbreviation: 'HD', points: head },
    { location: 'Left Torso', abbreviation: 'LT', points: side },
  ],
});
const response = (body: string, ok = true) =>
  ({ ok, text: async () => body }) as Response;
const pinned = recordSheetAssets;

function fromCatalog(id: string) {
  const entry = catalog('battlemechs').find((x) => x.id === id);
  if (!entry) throw new Error(id);
  const source = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join('public/data/units/battlemechs', entry.path),
        'utf8',
      ),
    ),
  );
  const state = unitLoaderService.mapToUnitState(parseUnit(source), true);
  const data = service.extractData(
    buildBattleMechPreviewProjection(state).unitConfig,
  );
  if (data.unitType !== 'mech') throw new Error(id);
  return data;
}

beforeAll(initializeEquipment);
beforeEach(async () => {
  const assets = getMmDataAssetService();
  assets.clearCache();
  const config = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(response('', false));
  await assets.loadConfig();
  config.mockRestore();
});
afterEach(() => jest.restoreAllMocks());

test('Pillager uses 52 generated front dots and still loads its 10 canon rear dots', async () => {
  const { svgDoc, svgRoot } = sheet();
  const fetchPips = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(response(svg(paths(10))));
  await fillArmorPips(svgDoc, svgRoot, armor(52, 10), 'biped');
  expect(svgDoc.querySelectorAll('#armorPipsCT circle.armor')).toHaveLength(52);
  expect(
    svgDoc.querySelectorAll('#canonArmorPips #pips_CT_R path'),
  ).toHaveLength(10);
  expect(svgDoc.querySelectorAll('#armorPipsCTR circle')).toHaveLength(0);
  expect(svgDoc.getElementById('textArmor_CT')?.textContent).toBe('( 52 )');
  expect(svgDoc.getElementById('textArmor_CTR')?.textContent).toBe('( 10 )');
  expect(fetchPips.mock.calls).toEqual([
    ['/record-sheets/biped_pips/Armor_CT_R_10_Humanoid.svg'],
  ]);
});

test('the last listed front pattern stays intact beside a generated rear', async () => {
  const { svgDoc, svgRoot } = sheet();
  const fetchPips = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(response(svg(paths(51))));
  await fillArmorPips(svgDoc, svgRoot, armor(51, 22), 'biped');
  expect(svgDoc.querySelectorAll('#pips_CT path')).toHaveLength(51);
  expect(svgDoc.querySelectorAll('#armorPipsCT circle')).toHaveLength(0);
  expect(svgDoc.querySelectorAll('#armorPipsCTR circle.rear')).toHaveLength(22);
  expect(fetchPips.mock.calls).toEqual([
    ['/record-sheets/biped_pips/Armor_CT_51_Humanoid.svg'],
  ]);
});

test('listed head structure hides both template variants and leaves no duplicate dots', async () => {
  const { svgDoc, svgRoot } = sheet();
  const fetchPips = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(response(svg(paths(3))));
  await fillStructurePips(svgDoc, svgRoot, structure(3), 100, 'biped');
  expect(svgDoc.querySelectorAll('#canonStructurePips path')).toHaveLength(3);
  for (const id of ['isPipsHD', 'isPipsHD_SH'])
    expect(svgDoc.getElementById(id)?.getAttribute('visibility')).toBe(
      'hidden',
    );
  expect(fetchPips).toHaveBeenCalledTimes(1);
});

test.each([
  [200, 4, 'isPipsHD_SH'],
  [101, 4, 'isPipsHD_SH'],
  [97, 4, 'isPipsHD_SH'],
  [97, 3, 'isPipsHD'],
] as const)(
  'unlisted %i t structure uses its %i live head anchors and all torso points',
  async (tons, head, id) => {
    const { svgDoc, svgRoot } = sheet();
    const fetchPips = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(response('', false));
    await fillStructurePips(
      svgDoc,
      svgRoot,
      structure(head, 42),
      tons,
      'biped',
    );
    expect(fetchPips).not.toHaveBeenCalled();
    expect(svgDoc.querySelectorAll('#isPipsLT circle.structure')).toHaveLength(
      42,
    );
    expect(svgDoc.getElementById('textIS_LT')?.textContent).toBe('( 42 )');
    expect(svgDoc.getElementById(id)?.getAttribute('visibility')).toBe(
      'visible',
    );
    const other = id === 'isPipsHD' ? 'isPipsHD_SH' : 'isPipsHD';
    expect(svgDoc.getElementById(other)?.getAttribute('visibility')).toBe(
      'hidden',
    );
    const visible = svgDoc.querySelectorAll(`#${id} path.pip.structure`);
    expect(visible).toHaveLength(head);
    visible.forEach((p) => expect(p.getAttribute('stroke')).toBe('#000000'));
  },
);

test.each([response('', false), response(svg('')), response(svg(paths(2)))])(
  'a broken listed asset fails clearly without replacing it with another pattern %#',
  async (res) => {
    const { svgDoc, svgRoot } = sheet();
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(res);
    await expect(
      fillArmorPips(svgDoc, svgRoot, armor(51), 'biped'),
    ).rejects.toMatchObject({
      code: res.ok ? 'DIAGRAM_INVALID' : 'DIAGRAM_UNAVAILABLE',
      details: { diagram: 'armor' },
    });
    expect(
      svgDoc.querySelectorAll('#armorPipsCT circle, #pips_CT path'),
    ).toHaveLength(0);
  },
);

test('a bad number of embedded head marks is a non-retryable template error', async () => {
  const { svgDoc, svgRoot } = sheet();
  svgDoc.querySelector('#isPipsHD_SH path')?.remove();
  await expect(
    fillStructurePips(svgDoc, svgRoot, structure(4), 200, 'biped'),
  ).rejects.toMatchObject({
    code: 'DIAGRAM_INVALID',
    details: { diagram: 'structure' },
  });
});

test('the browser tries only allowed sources on a missing pattern', async () => {
  const requested = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(response('', false));
  const { svgDoc, svgRoot } = sheet();
  await expect(
    fillArmorPips(svgDoc, svgRoot, armor(51), 'biped'),
  ).rejects.toMatchObject({ code: 'DIAGRAM_UNAVAILABLE' });
  expect(requested.mock.calls).toEqual([
    ['/record-sheets/biped_pips/Armor_CT_51_Humanoid.svg'],
  ]);
});

test.each(['<html/>', '<svg xmlns="http://www.w3.org/2000/svg"><path'])(
  'a non-SVG or truncated download can be retried without switching drawing mode (%s)',
  async (body) => {
    const requested = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(response(body))
      .mockResolvedValue(response(svg(paths(51))));
    const { svgDoc, svgRoot } = sheet();
    await expect(
      fillArmorPips(svgDoc, svgRoot, armor(51), 'biped'),
    ).rejects.toMatchObject({ code: 'DIAGRAM_UNAVAILABLE' });
    expect(svgDoc.querySelectorAll('circle.armor')).toHaveLength(0);
    expect(requested).toHaveBeenCalledTimes(1);
    await fillArmorPips(svgDoc, svgRoot, armor(51), 'biped');
    expect(svgDoc.querySelectorAll('#pips_CT path')).toHaveLength(51);
  },
);

test('an absent local pattern can use a same-origin mirror and reuses only validated content', async () => {
  const assets = getMmDataAssetService();
  assets.clearCache();
  const requests = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) => {
      if (String(url) === '/config/mm-data-assets.json')
        return {
          ok: true,
          json: async () => ({ cdnBase: '/sheet-mirror' }),
        } as Response;
      return String(url).startsWith('/sheet-mirror/')
        ? response(svg(paths(51)))
        : response('', false);
    });
  for (let i = 0; i < 2; i++) {
    const { svgDoc, svgRoot } = sheet();
    await fillArmorPips(svgDoc, svgRoot, armor(51), 'biped');
    expect(svgDoc.querySelectorAll('#pips_CT path')).toHaveLength(51);
    expect(svgDoc.querySelectorAll('circle.armor')).toHaveLength(0);
  }
  expect(requests.mock.calls.map(([path]) => String(path))).toEqual([
    '/config/mm-data-assets.json',
    '/record-sheets/biped_pips/Armor_CT_51_Humanoid.svg',
    expect.stringMatching(
      /^\/sheet-mirror\/MegaMek\/mm-data@.+\/biped_pips\/Armor_CT_51_Humanoid\.svg$/,
    ),
  ]);
});

test('a partial response never poisons the next read, even if a preload cached it', async () => {
  const fetchPips = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(response(svg(paths(2))))
    .mockResolvedValue(response(svg(paths(51))));
  await getMmDataAssetService().loadSVG(
    '/record-sheets/biped_pips/Armor_CT_51_Humanoid.svg',
  );
  const first = sheet();
  await expect(
    fillArmorPips(first.svgDoc, first.svgRoot, armor(51), 'biped'),
  ).rejects.toMatchObject({ code: 'DIAGRAM_INVALID' });
  const second = sheet();
  await fillArmorPips(second.svgDoc, second.svgRoot, armor(51), 'biped');
  expect(second.svgDoc.querySelectorAll('#pips_CT path')).toHaveLength(51);
  expect(fetchPips).toHaveBeenCalledTimes(2);
});

test('only path geometry and paint enter the print document', async () => {
  const { svgDoc, svgRoot } = sheet();
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      response(
        svg(
          '<path id="foreign" d="M0,1 L1,1" stroke-width="0.504" fill="none" stroke="#000000" data-source="remote"><title>unused metadata</title></path>',
        ),
      ),
    );
  await fillArmorPips(svgDoc, svgRoot, armor(1), 'biped');
  const mark = svgDoc.querySelector('#pips_CT path')!;
  expect(mark.getAttribute('stroke-width')).toBe('0.504');
  expect(mark.getAttribute('fill')).toBe('none');
  expect(mark.getAttribute('data-source')).toBeNull();
  expect(mark.children).toHaveLength(0);
});

test('a missing drawing region cannot silently produce a blank torso', async () => {
  const { svgDoc, svgRoot } = sheet();
  svgDoc.getElementById('armorPipsCT')?.remove();
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(response('', false));
  await expect(
    fillArmorPips(svgDoc, svgRoot, armor(52), 'biped'),
  ).rejects.toThrow(/armor.*CT/i);
});

test('the superheavy head uses the construction limit in the preview payload', () => {
  expect(
    fromCatalog('orca-oc-1x').armor.locations.find(
      (l) => l.abbreviation === 'HD',
    ),
  ).toMatchObject({ current: 12, maximum: 12 });
  expect(
    fromCatalog('pillager-plg-3z').armor.locations.find(
      (l) => l.abbreviation === 'HD',
    )?.maximum,
  ).toBe(9);
});

/** Base sheets come from the pinned checkout; pip patterns still use fetch. */
function pinnedBaseSheet(url: string): string | undefined {
  if (!url.startsWith('/record-sheets/templates_')) return undefined;
  return fs.readFileSync(
    path.join(pinned!, url.replace('/record-sheets/', '')),
    'utf8',
  );
}

(pinned ? describe : describe.skip)(
  'full sheets with original pinned assets',
  () => {
    test.each([PaperSize.LETTER, PaperSize.A4])(
      'drawn mode uses one base sheet per paper without changing the published service on %s',
      async (paper) => {
        const base = serveRecordSheetSVG(pinnedBaseSheet);
        const requests = jest
          .spyOn(globalThis, 'fetch')
          .mockResolvedValue(response('', false));
        const local = new RecordSheetService('drawn');
        for (const id of [
          'atlas-as7-d',
          'pillager-plg-3z',
          'malice-mal-y-sh-risc',
          'orca-oc-1x',
          'locust-lct-1v',
        ]) {
          const data = fromCatalog(id);
          const svg = await local.getSVGString(data, paper);
          const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
          expect(doc.querySelector('parsererror')).toBeNull();
          expect(
            doc.querySelectorAll(
              '#canonArmorPips path,#canonStructurePips path,#isPipsHD path,#isPipsHD_SH path',
            ),
          ).toHaveLength(0);
          expect(doc.querySelectorAll('circle.armor')).toHaveLength(
            data.armor.totalPoints,
          );
          expect(doc.querySelectorAll('circle.structure')).toHaveLength(
            data.structure.totalPoints,
          );
          for (const { abbreviation, points } of data.structure.locations) {
            const group =
              'isPips' +
              abbreviation +
              (abbreviation === 'HD' && points > 3 ? '_SH' : '');
            expect(
              doc.querySelectorAll('#' + group + ' circle.structure'),
            ).toHaveLength(points);
            expect(
              doc.getElementById(group)?.closest('[visibility="hidden"]'),
            ).toBeNull();
          }
          for (const { abbreviation, current, rear } of data.armor.locations) {
            const group =
              'armorPips' +
              abbreviation +
              (abbreviation === 'HD' && data.header.tonnage > 100 ? '_SH' : '');
            expect(
              doc.querySelectorAll('#' + group + ' circle.armor'),
            ).toHaveLength(current);
            if (rear)
              expect(
                doc.querySelectorAll('#' + group + 'R circle.armor.rear'),
              ).toHaveLength(rear);
          }
        }
        expect(requests).not.toHaveBeenCalled();
        expect(new Set(base.mock.calls.map(([url]) => url)).size).toBe(1);
        await expect(
          service.getSVGString(fromCatalog('atlas-as7-d'), paper),
        ).rejects.toMatchObject({ code: 'DIAGRAM_UNAVAILABLE' });
        expect(requests).toHaveBeenCalled();
      },
    );
    test.each([PaperSize.LETTER, PaperSize.A4])(
      'canon, mixed and fully generated biped marks match every location on %s',
      async (paper) => {
        serveRecordSheetSVG(pinnedBaseSheet);
        const fetchPips = jest
          .spyOn(globalThis, 'fetch')
          .mockImplementation(async (url) =>
            response(
              fs.readFileSync(
                path.join(pinned!, String(url).replace('/record-sheets/', '')),
                'utf8',
              ),
            ),
          );
        for (const id of [
          'atlas-as7-d',
          'pillager-plg-3z',
          'behemoth-6',
          'malice-mal-y-sh-risc',
          'omega-shp-4x',
          'orca-oc-1x',
        ]) {
          const data = fromCatalog(id);
          fetchPips.mockClear();
          const doc = new DOMParser().parseFromString(
            await service.getSVGString(data, paper),
            'image/svg+xml',
          );
          const superheavy = data.header.tonnage > 100;
          if (superheavy) expect(fetchPips).not.toHaveBeenCalled();
          const drawn = doc.querySelectorAll(
            '#canonArmorPips path,circle.armor',
          ).length;
          expect([id, drawn]).toEqual([id, data.armor.totalPoints]);
          if (id === 'pillager-plg-3z') expect(drawn).toBe(307);
          if (superheavy)
            expect(
              doc.querySelectorAll('#armorPipsHD_SH circle.armor'),
            ).toHaveLength(12);
          for (const { abbreviation, points } of data.structure.locations) {
            const active =
              abbreviation === 'HD'
                ? '#isPipsHD:not([visibility="hidden"]) path,#isPipsHD_SH:not([visibility="hidden"]) path'
                : `#isPips${abbreviation} circle.structure`;
            expect([
              id,
              abbreviation,
              doc.querySelectorAll(`#is_pips_${abbreviation} path,${active}`)
                .length,
            ]).toEqual([id, abbreviation, points]);
          }
        }
      },
    );
  },
);
