/**
 * With a gallery body in the pack the Workshop draws a stock version as the
 * battle map does: its own guns on the bare body, or the artist's print when
 * the body cannot be loaded. Synthetic body, no model files.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TextDecoder } from 'node:util';
import React from 'react';

import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { logger } from '@/utils/logger';

import {
  DAMAGE,
  id,
  packed,
  print,
  serve,
} from '../../miniatureAssets/__tests__/packedBody.test-support';
import { AppearanceSelect } from '../../miniatureAssets/AppearanceSelect';
import { stockModel } from '../../miniatureAssets/catalog';
import { workshopItems } from '../catalog';
import { ModelComparison } from '../ModelComparison';

jest.mock('../../miniatureAssets/catalog', () => ({
  ...jest.requireActual('../../miniatureAssets/catalog'),
  mountBodyForBase: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  const { MechPartGroup, MechPartMaterial } = jest.requireActual<
    typeof import('../../tabletop/mechKitParts')
  >('../../tabletop/mechKitParts');
  return {
    ...actual,
    loadModel: jest.fn(async (asset: { id: string }) => [
      {
        id: 'print-hull',
        assetId: asset.id,
        material: MechPartMaterial.Armor,
        group: MechPartGroup.Upper,
        center: [0, 0, 20],
        size: [16, 14, 40],
        bevel: 1,
      },
    ]),
  };
});
jest.mock('../../tabletop/miniatureRendering/miniatureImage', () => ({
  ...jest.requireActual('../../tabletop/miniatureRendering/miniatureImage'),
  useMiniatureCanvas: () => true,
  useMiniatureImage: (parts?: readonly unknown[]) =>
    parts?.length
      ? {
          href: 'data:image/png;base64,AA==',
          x: -10,
          y: -48,
          width: 20,
          height: 48,
          outline: 'M0 0H10V10Z',
        }
      : undefined,
}));

const original = Object.getOwnPropertyDescriptor(window, 'TextDecoder');
const originalFetch = global.fetch;
beforeAll(() =>
  Object.defineProperty(window, 'TextDecoder', {
    configurable: true,
    value: TextDecoder,
  }),
);
afterAll(() => {
  global.fetch = originalFetch;
  if (original) Object.defineProperty(window, 'TextDecoder', original);
  else Reflect.deleteProperty(window, 'TextDecoder');
});

const item = workshopItems(workshopEntries()).find((i) => i.id === print)!;
const guns = async () => [
  {
    instanceId: 'one',
    equipmentId: 'lrm-15',
    name: 'LRM 15',
    location: MechLocation.LEFT_TORSO,
  },
];
const shown = () =>
  Array.from(
    document.querySelectorAll('svg[data-sculpt][data-miniature-asset]'),
    (svg) => [
      svg.getAttribute('data-sculpt'),
      svg.getAttribute('data-miniature-asset'),
    ],
  );
function compare() {
  render(
    <ModelComparison item={item} variantId="orion-on1-m" loadStock={guns} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Compare current map' }));
}

it('draws a stock version without its own print on the bare body', async () => {
  serve(packed());
  compare();
  await waitFor(() =>
    expect(shown()).toEqual([
      ['current', id],
      ['candidate', id],
    ]),
  );
});

it('shows the print in both panels when the body cannot be loaded', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  serve(packed(undefined, 'comparison'), DAMAGE.missing);
  compare();
  await waitFor(() =>
    expect(shown()).toEqual([
      ['current', print],
      ['candidate', print],
    ]),
  );
  expect(global.fetch).toHaveBeenCalled();
  expect(screen.queryByText('3D model unavailable.')).toBeNull();
  warn.mockRestore();
});

it('does not name a print under Automatic for a version drawn with its own guns', () => {
  const automatic = () =>
    (screen.getByRole('option', { name: /^Automatic/ }) as HTMLOptionElement)
      .textContent;
  serve(packed());
  const { unmount } = render(<AppearanceSelect designId="orion-on1-m" />);
  expect(automatic()).toBe('Automatic · Stock Weapons');
  unmount();
  // The version the artist printed keeps that print.
  render(<AppearanceSelect designId={print} />);
  expect(automatic()).toBe('Automatic · ' + stockModel(print)!.name);
});
