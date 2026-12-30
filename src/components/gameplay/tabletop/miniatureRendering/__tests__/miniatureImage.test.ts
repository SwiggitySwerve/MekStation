/** @spec docs/miniature-weapon-mounts.md */
import { renderHook } from '@testing-library/react';

import { GameSide, type MapIsometricRotationStep } from '@/types/gameplay';

import { projectTabletopVertex } from '../../../HexMapDisplay/tabletopProjection';
import {
  type IMechPart,
  MechPartGroup,
  MechPartMaterial,
} from '../../mechKitParts';
import { MechPosture } from '../../mechMeshGround';
import { sculptPalette } from '../../mechPalette';
import { useMiniatureImage } from '../miniatureImage';
import { withMiniatureCanvas } from '../miniatureImage.test-helpers';
import { studioCamera } from '../studioCamera';

const parts: readonly IMechPart[] = [
  {
    id: 'arm',
    group: MechPartGroup.Upper,
    material: MechPartMaterial.Armor,
    size: [6, 9, 5],
    center: [4, 2, 7],
    bevel: 0,
  },
];
const palette = sculptPalette(GameSide.Player, false);
const board = {
  parts: parts as readonly IMechPart[] | undefined,
  palette,
  project: projectTabletopVertex,
  facing: 4,
  twistSteps: 0,
  posture: MechPosture.Standing,
  camera: 0 as MapIsometricRotationStep | undefined,
};

function useView(view: typeof board) {
  const { facing, twistSteps, posture, camera } = view;
  return useMiniatureImage(
    view.parts,
    { headingSteps: facing + (camera ?? 0), twistSteps, posture },
    view.palette,
    view.project,
    camera === undefined ? 2 : { step: camera, scale: 1 },
  );
}

it('paints six board views once and reuses each exact image, outline and bounds on the next turn', () => {
  withMiniatureCanvas((frames) => {
    const { result, rerender } = renderHook(useView, { initialProps: board });
    const turns = [0, 1, 2, 3, 4, 5] as const;
    const images = turns.map((camera) => {
      rerender({ ...board, camera });
      return result.current;
    });
    expect(frames).toHaveLength(6);
    for (const camera of turns) {
      rerender({ ...board, camera });
      expect(result.current).toBe(images[camera]);
    }
    expect(frames).toHaveLength(6);

    // Compare even headings over 5 with the uncached projection, without wrapping.
    for (const camera of turns) {
      rerender({ ...board, camera: undefined, facing: board.facing + camera });
      expect(frames[6 + camera]).toEqual(frames[camera]);
      expect(result.current).toEqual({
        ...images[camera],
        href: expect.any(String),
      });
    }
  });
});

it.each<[string, Partial<typeof board>]>([
  ['facing', { facing: 2 }],
  ['twist', { twistSteps: 1 }],
  ['posture', { posture: MechPosture.Prone }],
  ['paint', { palette: { ...palette, [MechPartMaterial.Armor]: '#ff0000' } }],
  ['projector', { project: studioCamera }],
  ['parts', { parts: [...parts] }],
])('drops all old turns when %s changes', (_, change) => {
  withMiniatureCanvas((frames) => {
    const { rerender } = renderHook(useView, { initialProps: board });
    rerender({ ...board, camera: 1 });
    rerender({ ...board, ...change });
    expect(frames).toHaveLength(3);
    rerender(board);
    expect(frames).toHaveLength(4);
  });
});

it.each<[string, Partial<typeof board>]>([
  ['fractional facing', { facing: 0.25 }],
  ['animated twist', { twistSteps: 0.5 }],
  ['workshop preview', { camera: undefined }],
  ['studio', { camera: undefined, project: studioCamera }],
])('does not retain earlier views for %s', (_, change) => {
  withMiniatureCanvas((frames) => {
    const initialProps = { ...board, ...change };
    const { rerender } = renderHook(useView, { initialProps });
    rerender(
      initialProps.camera === undefined
        ? { ...initialProps, facing: 1 }
        : { ...initialProps, camera: 1 },
    );
    rerender(initialProps);
    expect(frames).toHaveLength(3);
  });
});

it('withdraws the image immediately and forgets previous turns when parts are revoked', () => {
  withMiniatureCanvas((frames) => {
    const { result, rerender } = renderHook(useView, { initialProps: board });
    rerender({ ...board, parts: undefined });
    expect(result.current).toBeUndefined();
    expect(frames).toHaveLength(1);
    rerender(board);
    expect(frames).toHaveLength(2);
  });
});
