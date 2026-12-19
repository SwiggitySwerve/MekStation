/**
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import type { IEquippedPart } from '../loadout/equippedModel';

import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { withMiniatureCanvas } from '../../tabletop/miniatureRendering/miniatureImage.test-helpers';
import { workshopItems } from '../catalog';
import { Sculpt } from '../Sculpt';

const index = getNodeCanonicalUnitService().getIndexSync({
  family: 'battlemechs',
  strict: true,
});
const ref = index.find((u) => u.id === 'marauder-mad-3r')!;
const [item] = workshopItems([{ ...ref, variants: [ref.variant] }]);

const ARTIST_PARTS: readonly IEquippedPart[] = [
  {
    id: 'artist-torso',
    assetId: 'marauder-mad-3r',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [0, 0, 22],
    size: [14, 14, 36],
    bevel: 1,
  },
];

const candidate = () => document.querySelector('svg[data-sculpt="candidate"]')!;

it('never renders a blocky procedural robot when no artist parts are provided', () => {
  withMiniatureCanvas(() => {
    render(<Sculpt item={item} angle={143} />);
    expect(candidate()).toHaveAttribute('data-tactical-placeholder', 'true');
    expect(candidate()).toHaveAttribute('data-parts', '0');
    expect(candidate().querySelector('[data-miniature-render]')).toBeNull();
  });
});

it('paints the artist miniature on canvas and hides paint in silhouette mode', () => {
  withMiniatureCanvas((frames) => {
    const { rerender } = render(
      <Sculpt item={item} angle={143} fixed={ARTIST_PARTS} />,
    );
    const image = () =>
      candidate().querySelector('[data-miniature-render="smooth"]');
    expect(candidate()).toHaveAttribute(
      'data-miniature-asset',
      'marauder-mad-3r',
    );
    expect(candidate()).not.toHaveAttribute('data-tactical-placeholder');
    expect(image()).toHaveAttribute('pointer-events', 'none');
    expect(frames).toHaveLength(1);
    const outline = candidate().querySelector('path')!.getAttribute('d');
    expect(outline).toBeTruthy();

    rerender(
      <Sculpt item={item} angle={143} fixed={ARTIST_PARTS} silhouette />,
    );
    expect(image()).toBeNull();
    expect(candidate()).toHaveAttribute('data-silhouette', 'true');
    expect(candidate().querySelector('path')).toHaveAttribute('d', outline);

    rerender(<Sculpt item={item} angle={203} fixed={ARTIST_PARTS} />);
    expect(image()).toBeTruthy();
    expect(frames.length).toBeGreaterThanOrEqual(2);
  });
});
