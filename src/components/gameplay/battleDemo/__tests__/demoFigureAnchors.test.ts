/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import {
  createTabletopProjection,
  projectTabletopVertex,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import {
  DemoFigurePick,
  demoFigureOffset,
  demoFigurePoint,
} from '../demoFigureAnchors';
import { ALPHA, OGRE, SCENARIO } from './demoBoard.fixture';
import {
  MERGED,
  MUZZLE_FACE,
  paintedBox,
  paintedOffset,
  SEGMENTED,
} from './demoFigure.fixture';

const ROTATIONS = [0, 1, 2, 3, 4, 5] as const;
const MARKER = projectTabletopVertex(0, 0, 4, 0);

function expectPoint(
  actual: { x: number; y: number },
  expected: { x: number; y: number },
) {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
}

describe('demo effect anchors on the tactical marker', () => {
  it.each(ROTATIONS)(
    'meets the marker plate for every pick in camera position %i',
    (rotation) => {
      for (const pick of Object.values(DemoFigurePick))
        for (const location of [undefined, 'head', 'left_arm', 'right_leg'])
          expectPoint(
            demoFigureOffset(OGRE, rotation, undefined, pick, location),
            MARKER,
          );
    },
  );

  it('treats an empty or hidden fitted model as the marker', () => {
    expectPoint(demoFigureOffset(OGRE, 0, [], DemoFigurePick.Contact), MARKER);
    expectPoint(
      demoFigureOffset(
        { ...OGRE, fogStatus: 'hidden' },
        0,
        SEGMENTED,
        DemoFigurePick.Contact,
      ),
      MARKER,
    );
  });

  it('adds the raised tile and the column stagger to the plate', () => {
    const projection = createTabletopProjection(
      generateHexesInRadius(SCENARIO.radius),
      new Map(SCENARIO.terrain.map((row) => [coordToKey(row.coordinate), row])),
      1,
    );
    const flat = createTabletopProjection(
      generateHexesInRadius(SCENARIO.radius),
      new Map(),
      1,
    );
    const point = demoFigurePoint(
      OGRE,
      projection,
      new Map([[OGRE.unitId, 7]]),
      new Map(),
      DemoFigurePick.Contact,
    );
    const ground = projection.screen(OGRE.position);
    expectPoint(point, { x: ground.x + 7 + MARKER.x, y: ground.y + MARKER.y });
    // The Ogre stands two levels up: the plate rises with its tile.
    expect(flat.screen(OGRE.position).y - ground.y).toBeGreaterThan(10);
  });
});

describe('demo effect anchors on a fitted artist model', () => {
  it.each(ROTATIONS)(
    'hits each sectioned region at its painted centre in camera position %i',
    (rotation) => {
      for (const [location, partId] of [
        [undefined, 'torso'],
        ['center_torso_rear', 'torso'],
        ['left_arm', 'arm-l'],
        ['left_leg', 'leg-l'],
        ['right_leg', 'leg-r'],
      ] as const)
        expectPoint(
          demoFigureOffset(
            OGRE,
            rotation,
            SEGMENTED,
            DemoFigurePick.Contact,
            location,
          ),
          paintedOffset(SEGMENTED, OGRE, rotation, partId),
        );
    },
  );

  it.each(ROTATIONS)(
    'fires from the forward face of the fitted weapon in camera position %i',
    (rotation) => {
      for (const parts of [SEGMENTED, MERGED])
        expectPoint(
          demoFigureOffset(ALPHA, rotation, parts, DemoFigurePick.Muzzle),
          paintedOffset(parts, ALPHA, rotation, 'gun', MUZZLE_FACE),
        );
    },
  );

  it('turns the muzzle and upper body with the torso twist but not the legs', () => {
    const twisted = { ...ALPHA, secondaryFacing: Facing.South };
    const muzzle = demoFigureOffset(
      twisted,
      0,
      SEGMENTED,
      DemoFigurePick.Muzzle,
    );
    expectPoint(
      muzzle,
      paintedOffset(SEGMENTED, twisted, 0, 'gun', MUZZLE_FACE),
    );
    const square = demoFigureOffset(ALPHA, 0, SEGMENTED, DemoFigurePick.Muzzle);
    expect(
      Math.hypot(muzzle.x - square.x, muzzle.y - square.y),
    ).toBeGreaterThan(3);
    expectPoint(
      demoFigureOffset(
        twisted,
        0,
        SEGMENTED,
        DemoFigurePick.Contact,
        'left_leg',
      ),
      paintedOffset(SEGMENTED, ALPHA, 0, 'leg-l'),
    );
  });

  it('falls back from a missing weapon to the centre torso', () => {
    const unarmed = SEGMENTED.filter((p) => p.id !== 'gun');
    expectPoint(
      demoFigureOffset(OGRE, 2, unarmed, DemoFigurePick.Muzzle),
      paintedOffset(unarmed, OGRE, 2, 'torso'),
    );
  });

  it.each(ROTATIONS)(
    'finds regions of a merged whole-body surface by its measured box (camera %i)',
    (rotation) => {
      // The left arm and the visor are whole parts inside their bands.
      expectPoint(
        demoFigureOffset(
          OGRE,
          rotation,
          MERGED,
          DemoFigurePick.Contact,
          'left_arm',
        ),
        paintedOffset(MERGED, OGRE, rotation, 'arm-l'),
      );
      expectPoint(
        demoFigureOffset(
          OGRE,
          rotation,
          MERGED,
          DemoFigurePick.Contact,
          'head',
        ),
        paintedOffset(MERGED, OGRE, rotation, 'visor'),
      );
      // The torso band covers part of the torso box; the point stays on it.
      const torso = demoFigureOffset(
        OGRE,
        rotation,
        MERGED,
        DemoFigurePick.Contact,
      );
      const box = paintedBox(MERGED, OGRE, rotation, 'torso');
      expect(torso.x).toBeGreaterThanOrEqual(box.minX - 1e-6);
      expect(torso.x).toBeLessThanOrEqual(box.maxX + 1e-6);
      expect(torso.y).toBeGreaterThanOrEqual(box.minY - 1e-6);
      expect(torso.y).toBeLessThanOrEqual(box.maxY + 1e-6);
    },
  );
});
