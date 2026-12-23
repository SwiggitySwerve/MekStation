/**
 * The battle loader cuts a released print without a table with its fitted
 * boxes, and leaves a prepared table in charge of its print. A fitted section
 * is not on the list of sections that are left unrepaired.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureSurface } from '../../miniatureAssets/format';
import type { ISectionCut } from '../../miniatureHierarchy/hardpoints';
import type { IBodyRequest } from '../requests';

import { stockModel } from '../../miniatureAssets/catalog';
import { partsFromSurfaces } from '../../miniatureAssets/decode';
import { loadAssetSurfaces } from '../../miniatureAssets/load';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '../../miniatureAssets/weaponGeometry';
import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '../../miniatureHierarchy/bodySegmentation';
import committed from '../../miniatureHierarchy/data/fittedLossCuts.json';
import { fittedLossCuts } from '../../miniatureHierarchy/fittedLossCuts';
import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { boardScale } from '../boardScale';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts, UNREPAIRED } from '../omittedParts';
import { resolveBody, resolveCustomBody } from '../resolveBody';

jest.mock('../resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => ({
  loadAssetSurfaces: jest.fn(),
  loadBodySurfaces: jest.fn(),
  loadModel: jest.fn(),
}));
jest.mock('../../miniatureHierarchy/fittedLossCuts', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureHierarchy/fittedLossCuts')
  >('../../miniatureHierarchy/fittedLossCuts');
  return { ...actual, fittedLossCuts: jest.fn(actual.fittedLossCuts) };
});

const HEAD = [SectionId.HEAD];
const signal = new AbortController().signal;

const raw: IMiniatureSurface[] = surfaces(
  sculpt(MountLevel.Board, (f) => {
    f.block('ct', MechPartMaterial.Armor, [0, 0, 40], [36, 16, 24], 0.4, 0.1);
  }),
  MechPartGroup.Upper,
);

const request = (reference: string, tonnage: number): IBodyRequest =>
  ({
    reference,
    tonnage,
    sectionLoss: true,
    weapons: [{ id: 'w', name: 'Medium Laser', location: 'Center Torso' }],
  }) as IBodyRequest;

/** `referenceId` is the body that the print hangs on. */
function resolveTo(id: string, tonnage: number, referenceId = id) {
  const recipe = { referenceId, stance: 'biped' } as never;
  jest.mocked(resolveBody).mockResolvedValue({ id, tonnage, recipe });
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
}

/** What a head loss leaves when these cuts are used. */
const headless = (
  id: string,
  tonnage: number,
  cuts: readonly ISectionCut[] | undefined,
) =>
  boardScale(
    partsFromSurfaces(id, segmentBodySurfaces(raw, HEAD, cuts).surfaces),
    tonnage,
  );

describe('fitted loss cuts in the battle loader', () => {
  const print = 'blackjack-bj2-o';
  const asset = stockModel(print, undefined, 50, print)!;
  const fitted = () => {
    const { fittedLossCuts: real } = jest.requireActual<
      typeof import('../../miniatureHierarchy/fittedLossCuts')
    >('../../miniatureHierarchy/fittedLossCuts');
    return real(asset, raw);
  };

  beforeEach(() => {
    jest.mocked(loadAssetSurfaces).mockResolvedValue(raw);
  });

  it.each([
    ['a released unit', request(print, 50)],
    [
      'a custom unit',
      {
        custom: {
          chassis: 'Blackjack',
          tonnage: 50,
          configuration: MechConfiguration.BIPED,
          equipment: [],
        },
      } as unknown as IBodyRequest,
    ],
  ])('cuts the print of %s with its fitted boxes', async (_, asked) => {
    resolveTo(print, 50);
    expect(asset.id).toBe(print);
    const parts = await loadBattleParts(asked, signal);
    const lost = omittedParts(parts!, HEAD);

    expect(fitted()).toBeDefined();
    expect(lost).toEqual(headless(print, 50, fitted()));
    expect(lost).not.toEqual(headless(print, 50, defaultBipedSectionCuts(raw)));
  });

  it.each(['catapult-cplt-c3', 'catapult-cplt-k3'])(
    'cuts %s, whose table has no cuts, with its fitted boxes',
    async (id) => {
      const table = PREPARED_HARDPOINTS.table(id);
      expect(table).toBeDefined();
      expect(table!.sectionCuts).toBeUndefined();
      resolveTo(id, 65, 'catapult-cplt-c1');
      jest.mocked(fittedLossCuts).mockReturnValueOnce(fitted());
      const parts = await loadBattleParts(request(id, 65), signal);
      const lost = omittedParts(parts!, HEAD);

      expect(lost).toEqual(headless(id, 65, fitted()));
      expect(lost).not.toEqual(headless(id, 65, defaultBipedSectionCuts(raw)));
    },
  );

  it('takes a table with an empty list of cuts for one without cuts', async () => {
    const id = 'catapult-cplt-c3';
    const table = { ...PREPARED_HARDPOINTS.table(id)!, sectionCuts: [] };
    const read = jest.spyOn(PREPARED_HARDPOINTS, 'table');
    read.mockReturnValue(table);
    resolveTo(id, 65, 'catapult-cplt-c1');
    jest.mocked(fittedLossCuts).mockReturnValueOnce(fitted());
    const parts = await loadBattleParts(request(id, 65), signal);
    read.mockRestore();

    expect(omittedParts(parts!, HEAD)).toEqual(headless(id, 65, fitted()));
  });

  it('keeps the table of a prepared print, even against a fit', async () => {
    const id = 'catapult-cplt-c1';
    const table = PREPARED_HARDPOINTS.table(id)!;
    resolveTo(id, 65);
    jest.mocked(fittedLossCuts).mockReturnValue(defaultBipedSectionCuts(raw));
    const parts = await loadBattleParts(request(id, 65), signal);

    expect(omittedParts(parts!, HEAD)).toEqual(
      headless(id, 65, table.sectionCuts),
    );
    expect(headless(id, 65, table.sectionCuts)).not.toEqual(
      headless(id, 65, defaultBipedSectionCuts(raw)),
    );
  });
});

describe('the sections that are left unrepaired', () => {
  it('do not include a section with a fitted box', () => {
    const fitted = committed as Record<string, { cuts: object }>;
    const both = Object.entries(UNREPAIRED).flatMap(([id, sections]) =>
      (sections ?? [])
        .filter((section) => section in (fitted[id]?.cuts ?? {}))
        .map((section) => `${id} ${section}`),
    );
    expect(both).toEqual([]);
  });
});
