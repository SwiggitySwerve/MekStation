import { render } from '@testing-library/react';
import React from 'react';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import type { IEquippedPart } from '../loadout/equippedModel';
import type { VoxelDetail } from '../loadout/types';

import {
  fitted,
  MAD_3R,
} from '../../miniatureSwaps/__tests__/weaponFiles.test-support';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { MechPosture, placeOnGround } from '../../tabletop/mechMeshGround';
import { withMiniatureCanvas } from '../../tabletop/miniatureRendering/miniatureImage.test-helpers';
import { studioCamera } from '../../tabletop/miniatureRendering/studioCamera';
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

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
it('samples three distinct studio resolutions without changing the map or default pixels', () => {
  withMiniatureCanvas((frames) => {
    const draw = (detail: VoxelDetail, mapScale?: number) => (
      <Sculpt
        item={item}
        fixed={ARTIST_PARTS}
        loadout={{ equipment: [], detail }}
        mapScale={mapScale}
      />
    );
    const { rerender } = render(draw(4));
    const last = () => frames[frames.length - 1];
    const original = last();
    rerender(draw(1));
    const low = last();
    rerender(draw(2));
    expect(low.length).toBeLessThan(last().length);
    expect(last().length).toBeLessThan(original.length);
    rerender(draw(4));
    expect(Buffer.from(last()).equals(Buffer.from(original))).toBe(true);
    rerender(draw(1, 1));
    const map = last();
    rerender(draw(4, 1));
    expect(Buffer.from(last()).equals(Buffer.from(map))).toBe(true);
  });
});

it('projects the selected seat like a part at its center in every pose and never marks a silhouette', () => {
  withMiniatureCanvas(() => {
    const [gun] = fitted(MAD_3R);
    const parts = [{ ...ARTIST_PARTS[0], center: gun.seat.origin }];
    const fit = { weapons: [gun], leftOff: [] };
    const props = {
      item,
      fixed: parts,
      drawnFit: fit,
      loadout: {
        equipment: MAD_3R,
        detail: 4 as const,
        selectedInstanceId: gun.mount.instanceId,
      },
    };
    const { rerender } = render(<Sculpt {...props} />);
    for (const posture of [
      MechPosture.Standing,
      MechPosture.Prone,
      MechPosture.Wrecked,
    ]) {
      for (const angle of [0, 113, 240]) {
        rerender(<Sculpt {...props} angle={angle} posture={posture} />);
        const ground = placeOnGround(
          parts,
          { headingSteps: angle / 60, twistSteps: 0, posture },
          studioCamera,
        );
        const [x, y] = ground.toScreen(ground.parts[0].centre);
        const ring = candidate().querySelector('[data-highlighted] circle');
        expect(ring).toBeInTheDocument();
        expect(Number(ring?.getAttribute('cx'))).toBeCloseTo(x, 5);
        expect(Number(ring?.getAttribute('cy'))).toBeCloseTo(y, 5);
      }
    }
    for (const mode of [
      { silhouette: true },
      { mapScale: 1 },
      { drawnFit: undefined },
      { fixed: undefined },
    ]) {
      rerender(<Sculpt {...props} {...mode} />);
      expect(candidate().querySelector('[data-highlighted]')).toBeNull();
    }
  });
});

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
