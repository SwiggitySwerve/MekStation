/** @spec docs/miniature-weapon-mounts.md */
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import { tri } from '@/components/gameplay/miniatureAssets/__tests__/triangle.test-support';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import { loadModel } from '@/components/gameplay/miniatureAssets/load';
import {
  setMiniatureChoice,
  setMiniaturePaint,
} from '@/components/gameplay/miniatureAssets/preferences';
import { useSelectedModel } from '@/components/gameplay/miniatureAssets/useSelectedModel';
import { miniaturePalette } from '@/components/gameplay/sprites/mechMiniatureProfiles';
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { withMiniatureCanvas } from '@/components/gameplay/tabletop/miniatureRendering/miniatureImage.test-helpers';
import { GameSide } from '@/types/gameplay';

import { ForcePaintPreview } from '../ForcePaintPreview';

jest.mock('@/components/gameplay/miniatureAssets/catalog', () => {
  const catalog = jest.requireActual<
    typeof import('@/components/gameplay/miniatureAssets/catalog')
  >('@/components/gameplay/miniatureAssets/catalog');
  return { ...catalog, stockModel: jest.fn(catalog.stockModel) };
});
jest.mock('@/components/gameplay/miniatureAssets/load', () => ({
  loadModel: jest.fn(),
}));
jest.mock('@/components/gameplay/miniatureAssets/useSelectedModel', () => ({
  useSelectedModel: jest.fn(),
}));

const atlas = {
  sourceUnitId: 'atlas-as7-d',
  name: 'Atlas AS7-D',
  tonnage: 100,
};
const griffin = {
  sourceUnitId: 'griffin-grf-1a',
  name: 'Griffin GRF-1A',
  tonnage: 60,
};
const selected = jest.mocked(useSelectedModel);
const load = jest.mocked(loadModel);

beforeEach(() => {
  localStorage.clear();
  selected
    .mockReset()
    .mockImplementation(
      jest.requireActual<
        typeof import('@/components/gameplay/miniatureAssets/useSelectedModel')
      >('@/components/gameplay/miniatureAssets/useSelectedModel')
        .useSelectedModel,
    );
  load.mockReset().mockImplementation(() => new Promise(() => {}));
});

it('subscribes to just the chosen board model, cancels superseded choices and does not reload for paint', () => {
  withMiniatureCanvas(() => {
    const view = render(<ForcePaintPreview unit={atlas} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(load).toHaveBeenCalledWith(
      stockModel(atlas.sourceUnitId),
      'board',
      expect.any(AbortSignal),
    );
    act(() => setMiniaturePaint({ kind: 'faction', code: 'FS' }));
    act(() => setMiniatureChoice(griffin.sourceUnitId, 'griffin-60t-original'));
    expect(load).toHaveBeenCalledTimes(1);
    act(() => setMiniatureChoice(atlas.sourceUnitId, 'atlas-r3'));
    expect(load.mock.calls[0][2]?.aborted).toBe(true);
    expect(load.mock.calls[1][0].id).toBe('atlas-r3');
    view.rerender(<ForcePaintPreview unit={griffin} />);
    expect(load.mock.calls[1][2]?.aborted).toBe(true);
    expect(load.mock.calls[2][0].id).toBe('griffin-60t-original');
    expect(load.mock.calls.map(([, level]) => level)).toEqual([
      'board',
      'board',
      'board',
    ]);
    view.unmount();
    expect(load.mock.calls[2][2]?.aborted).toBe(true);
  });
});

it('repaints real armor pixels on a single player base, including reset', () => {
  const plate = tri(MechPartGroup.Upper, MechPartMaterial.Armor, 0);
  plate.positions.set([-10, -10, 0, 10, -10, 0, 0, 10, 0]);
  selected.mockReturnValue({
    parts: partsFromSurfaces('atlas-original', [plate]),
    loading: false,
    failed: false,
    retry: jest.fn(),
  });
  withMiniatureCanvas((frames) => {
    const view = render(<ForcePaintPreview unit={atlas} />);
    const preview = screen.getByRole('img', { name: /Atlas AS7-D/ });
    const rim = miniaturePalette({
      side: GameSide.Player,
      isDestroyed: false,
    }).accent;
    const hasGreen = () =>
      frames
        .at(-1)!
        .some(
          (g, i, rgba) =>
            i % 4 === 1 && g > rgba[i - 1] + 80 && g > rgba[i + 1] + 80,
        );
    expect(preview.querySelectorAll('image')).toHaveLength(1);
    const caption = screen.getByText('Preview On ' + atlas.name, {
      selector: 'figcaption',
    });
    expect(caption).toBeVisible();
    expect(caption).toHaveClass('text-sm');
    expect(hasGreen()).toBe(false);
    act(() =>
      setMiniaturePaint({ kind: 'custom', armor: '#00ff00', trim: '#ff0000' }),
    );
    expect(hasGreen()).toBe(true);
    expect(preview.querySelector('[stroke="' + rim + '"]')).toBeInTheDocument();
    act(() => setMiniaturePaint({ kind: 'team' }));
    expect(frames.at(-1)).toEqual(frames[0]);
    view.unmount();
  });
});

it('never guesses another weight, loads without canvas or tints a missing model', () => {
  const view = render(<ForcePaintPreview unit={atlas} />);
  expect(load).not.toHaveBeenCalled();
  withMiniatureCanvas(() => {
    view.rerender(<ForcePaintPreview unit={{ ...griffin, tonnage: 55 }} />);
    expect(load).not.toHaveBeenCalled();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/unavailable/i);
    view.unmount();
  });
});

it('keeps a prepared mount selected without requesting its piece library or a substitute print', () => {
  const wasp = {
    sourceUnitId: 'wasp-wsp-3s',
    name: 'Wasp WSP-3S',
    tonnage: 20,
  };
  const mount = stockModel(wasp.sourceUnitId, 'trial-wasp-3s')!;
  setMiniatureChoice(wasp.sourceUnitId, mount.id);
  const choices = localStorage.getItem('mekstation.miniatures.v1');
  jest.mocked(stockModel).mockReturnValueOnce({
    ...mount,
    mountTrial: {
      ...mount.mountTrial!,
      parts: { body: 'body', pieces: ['barrel'] },
    },
  });
  withMiniatureCanvas(() => {
    const view = render(<ForcePaintPreview unit={wasp} />);
    expect(load).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(/unavailable/i);
    expect(localStorage.getItem('mekstation.miniatures.v1')).toEqual(choices);
    view.unmount();
  });
});

it('does not leave the earlier painted image or caption visible when a new model fails', () => {
  selected.mockReturnValue({
    parts: partsFromSurfaces('atlas-original', [
      tri(MechPartGroup.Upper, MechPartMaterial.Armor, 0),
    ]),
    loading: false,
    failed: false,
    retry: jest.fn(),
  });
  withMiniatureCanvas(() => {
    const view = render(<ForcePaintPreview unit={atlas} />);
    expect(screen.getByRole('img')).toHaveAttribute(
      'data-miniature-asset',
      'atlas-original',
    );
    selected.mockReturnValue({
      parts: undefined,
      loading: false,
      failed: true,
      retry: jest.fn(),
    });
    view.rerender(<ForcePaintPreview unit={griffin} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText('Preview On ' + atlas.name)).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/unavailable/i);
    view.unmount();
  });
});
