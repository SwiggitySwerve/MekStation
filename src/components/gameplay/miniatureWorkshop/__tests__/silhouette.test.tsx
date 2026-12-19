/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { GameSide } from '@/types/gameplay';

import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { MechPosture } from '../../tabletop/mechMesh';
import { withMiniatureCanvas } from '../../tabletop/miniatureRendering/miniatureImage.test-helpers';
import { workshopItems, workshopRoster } from '../catalog';
import { ModelComparison } from '../ModelComparison';
import { Sculpt } from '../Sculpt';

const MOCK_ARTIST_PARTS: readonly IMechPart[] = [
  {
    id: 'artist-hull',
    assetId: 'atlas-r3',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [0, 0, 20],
    size: [16, 14, 40],
    bevel: 1,
  },
];

jest.mock('../../miniatureAssets/useSelectedModel', () => ({
  useSelectedModel: (asset?: { readonly id: string }) => ({
    parts: asset ? MOCK_ARTIST_PARTS : undefined,
    failed: false,
    retry: () => undefined,
  }),
}));

const units = getNodeCanonicalUnitService().getIndexSync({
  family: 'battlemechs',
  strict: true,
});
const reference = units.find((u) => u.id === 'atlas-as7-d')!;
const [item] = workshopItems([
  {
    id: reference.id,
    chassis: reference.chassis,
    variant: reference.variant,
    tonnage: reference.tonnage,
    variants: [reference.variant],
  },
]);

const region = () => screen.getByRole('region', { name: 'Model comparison' });
const stage = () =>
  Array.from(region().querySelectorAll('svg[data-sculpt]')).filter(
    (svg) => !svg.closest('[aria-label="Map-size sample"]'),
  );
const toggle = () => screen.getByRole('button', { name: 'Silhouette' });

describe('workshop silhouette mode', () => {
  it('keeps the painted artist comparison and toggles map comparison', () => {
    withMiniatureCanvas(() => {
      render(<ModelComparison item={item} />);
      expect(toggle()).toHaveAttribute('aria-pressed', 'false');
      expect(stage()).toHaveLength(1);
      expect(stage().map((svg) => svg.getAttribute('data-sculpt'))).toEqual([
        'candidate',
      ]);
      expect(region().querySelector('[data-silhouette]')).toBeNull();
      expect(screen.queryByLabelText('Map-size sample')).toBeNull();
      fireEvent.click(
        screen.getByRole('button', { name: 'Compare current map' }),
      );
      expect(stage()).toHaveLength(2);
      expect(stage().map((svg) => svg.getAttribute('data-sculpt'))).toEqual([
        'current',
        'candidate',
      ]);
    });
  });

  it('shows the artist model as a flat silhouette plus a map-size sample', () => {
    withMiniatureCanvas(() => {
      render(<ModelComparison item={item} />);
      fireEvent.click(
        screen.getByRole('button', { name: 'Compare current map' }),
      );
      fireEvent.click(toggle());
      expect(toggle()).toHaveAttribute('aria-pressed', 'true');
      expect(stage()).toHaveLength(2);
      for (const svg of stage())
        expect(svg).toHaveAttribute('data-silhouette', 'true');
      const sample = screen.getByLabelText('Map-size sample');
      expect(within(sample).getByText(/Map size/)).toBeInTheDocument();
      const svgs = Array.from(sample.querySelectorAll('svg[data-sculpt]'));
      expect(svgs.map((s) => s.getAttribute('data-sculpt'))).toEqual([
        'candidate',
        'candidate',
      ]);
      // Board camera at its closest default fit: 112 px across an 80-unit hex.
      for (const svg of svgs)
        expect(Number(svg.getAttribute('width'))).toBeCloseTo((76 * 112) / 80);
      expect(svgs[0]).not.toHaveAttribute('data-silhouette');
      expect(svgs[1]).toHaveAttribute('data-silhouette', 'true');
    });
  });

  it('works from the keyboard and leaves with Escape or Reset view', async () => {
    const user = userEvent.setup();
    render(<ModelComparison item={item} />);
    toggle().focus();
    await user.keyboard('{Enter}');
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard('{Escape}');
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByLabelText('Map-size sample')).toBeNull();
    await user.keyboard(' ');
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Reset view' }));
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByLabelText('Map-size sample')).toBeNull();
  });

  it('draws the artist silhouette independent of paint and team colours', () => {
    withMiniatureCanvas(() => {
      const markup = (side: GameSide, silhouette: boolean) =>
        render(
          <Sculpt
            item={item}
            fixed={MOCK_ARTIST_PARTS}
            side={side}
            silhouette={silhouette}
          />,
        ).container.innerHTML;
      expect(markup(GameSide.Player, true)).toBe(
        markup(GameSide.Opponent, true),
      );
      expect(markup(GameSide.Player, false)).not.toBe(
        markup(GameSide.Opponent, false),
      );
      const { container } = render(
        <Sculpt
          item={item}
          fixed={MOCK_ARTIST_PARTS}
          silhouette
          posture={MechPosture.Prone}
        />,
      );
      const fills = Array.from(container.querySelectorAll('[fill]'))
        .map((el) => el.getAttribute('fill'))
        .filter((fill) => fill !== 'none');
      expect(new Set(fills)).toEqual(new Set(['currentColor']));
    });
  });
});
