/**
 * A standing miniature's raised body can rise over the centre of the next
 * legal destination up the screen. That centre must stay a destination tap;
 * the unit's base keeps direct taps.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import {
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type {
  IHexCoordinate,
  IHexTerrain,
  IMechToken,
  IMovementRangeHex,
} from '@/types/gameplay';

import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { IBattleMiniature } from '../../battleMiniatures/types';

import { BattleMiniatureContext } from '../../battleMiniatures/BattleMiniatureContext';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { MechPosture } from '../../tabletop/mechMesh';
import { sculptPalette } from '../../tabletop/mechPalette';
import { withMiniatureCanvas } from '../../tabletop/miniatureRendering/miniatureImage.test-helpers';
import { HexMapDisplay } from '../HexMapDisplay';
import {
  RAISED_ART_HIT_PROXY_TEST_ID,
  RAISED_ART_TEST_ID,
  RAISED_ART_YIELD_DISC_RADIUS,
  raisedArtCoveredDestinations,
  useRaisedArtCoverage,
} from '../HexMapDisplay.raisedArtHitPriority';
import { generateHexesInRadius } from '../renderHelpers';
import { TabletopProjectionContext } from '../TabletopContext';
import { createTabletopProjection } from '../tabletopProjection';

const atlas: IMechToken = {
  unitId: 'atlas',
  name: 'Atlas AS7-D',
  designation: 'AS7',
  side: GameSide.Player,
  unitType: TokenUnitType.Mech,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  isSelected: true,
  isValidTarget: false,
  isDestroyed: false,
};
const enemy: IMechToken = {
  ...atlas,
  unitId: 'enemy',
  name: 'Marauder MAD-3R',
  side: GameSide.Opponent,
  isSelected: false,
  position: { q: 2, r: -2 },
};

// The unit stands one level above every neighbour, as Atlas did on sand L1.
const terrain: IHexTerrain[] = [
  { coordinate: atlas.position, elevation: 1, features: [] },
];
const lookup = new Map(terrain.map((t) => [coordToKey(t.coordinate), t]));

function move(hex: IHexCoordinate, reachable = true): IMovementRangeHex {
  return {
    hex,
    mpCost: 1,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 0,
    movementMode: 'walk',
    reachable,
    movementType: MovementType.Walk,
  } as IMovementRangeHex;
}

const neighbours = hexNeighbors(atlas.position);

const ARTIST_MECH_PARTS: readonly IMechPart[] = [
  {
    id: 'artist-atlas-hull',
    assetId: 'atlas-r3',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [0, 0, 34],
    size: [18, 16, 68],
    bevel: 1,
  },
];

const ARTIST_MODELS: ReadonlyMap<string, IBattleMiniature> = new Map([
  [
    'atlas',
    {
      parts: ARTIST_MECH_PARTS,
      pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
      palette: sculptPalette(GameSide.Player, false),
    },
  ],
  [
    'enemy',
    {
      parts: ARTIST_MECH_PARTS,
      pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
      palette: sculptPalette(GameSide.Opponent, false),
    },
  ],
]);

function mount(
  movementRange: readonly IMovementRangeHex[],
  tokens: readonly IMechToken[] = [atlas, enemy],
  models: ReadonlyMap<string, IBattleMiniature> = ARTIST_MODELS,
) {
  const onHexClick = jest.fn(),
    onTokenClick = jest.fn();
  render(
    <BattleMiniatureContext.Provider value={models}>
      <HexMapDisplay
        projectionMode="tabletop"
        radius={3}
        selectedHex={atlas.position}
        tokens={[...tokens]}
        hexTerrain={terrain}
        movementRange={[...movementRange]}
        onHexClick={onHexClick}
        onTokenClick={onTokenClick}
      />
    </BattleMiniatureContext.Provider>,
  );
  return { onHexClick, onTokenClick };
}

function camera() {
  return createTabletopProjection(generateHexesInRadius(3), lookup, 0);
}

describe('raised miniature artwork over legal destinations', () => {
  it('covers exactly the legal centre up the screen from an elevated unit', () => {
    const keys = neighbours.map(coordToKey);
    const covered = raisedArtCoveredDestinations(
      atlas,
      camera(),
      0,
      keys,
      ARTIST_MODELS,
    );
    expect(covered.length).toBeGreaterThan(0);
    const up = camera();
    const anchor = up.screen(atlas.position);
    for (const { key, x, y } of covered) {
      // Every covered centre is above the unit on screen, never its own hex.
      const hex = neighbours.find((n) => coordToKey(n) === key)!;
      expect(up.screen(hex).y).toBeLessThan(anchor.y);
      expect(key).not.toBe(coordToKey(atlas.position));
      // Centres are model-local: relative to the lifted anchor.
      expect(x).toBeCloseTo(up.screen(hex).x - anchor.x);
      expect(y).toBeCloseTo(up.screen(hex).y - anchor.y);
    }
    // A sideways stagger moves the model, so local centres move against it.
    const shifted = raisedArtCoveredDestinations(
      atlas,
      up,
      4,
      keys,
      ARTIST_MODELS,
    );
    expect(shifted.map((c) => c.key)).toEqual(covered.map((c) => c.key));
    shifted.forEach((c, i) => expect(c.x).toBeCloseTo(covered[i].x - 4));
    // Shifting the box far sideways leaves no centre under it.
    expect(
      raisedArtCoveredDestinations(atlas, up, 500, keys, ARTIST_MODELS),
    ).toEqual([]);
    // Outside the tabletop camera nothing is raised.
    expect(
      raisedArtCoveredDestinations(atlas, null, 0, keys, ARTIST_MODELS),
    ).toEqual([]);
  });

  it('keeps all art visible and holes only a proxy over covered legal centres', () => {
    withMiniatureCanvas(() => {
      const keys = neighbours.map(coordToKey);
      const covered = raisedArtCoveredDestinations(
        atlas,
        camera(),
        0,
        keys,
        ARTIST_MODELS,
      );
      const { onTokenClick } = mount(neighbours.map((hex) => move(hex)));

      const token = screen.getByTestId('unit-token-atlas');
      const yielding = token.closest('[data-raised-art-yields]');
      expect(yielding!.getAttribute('data-raised-art-yields')).toBe(
        covered.map((c) => c.key).join('|'),
      );
      const model = within(token).getByTestId(RAISED_ART_TEST_ID);
      // The model group itself keeps pointer events; only painted art yields.
      expect(model.getAttribute('pointer-events')).toBeNull();
      expect(yielding!.getAttribute('class') ?? '').not.toContain(
        'pointer-events-none',
      );
      const proxy = within(model).getByTestId(RAISED_ART_HIT_PROXY_TEST_ID);
      const painted = [...model.children].filter(
        (c) => c !== proxy && c.tagName.toLowerCase() !== 'clippath',
      );
      expect(painted.length).toBeGreaterThan(0);
      for (const part of painted) {
        expect(part.getAttribute('pointer-events')).toBe('none');
        // Painted art is drawn, never hidden.
        expect(part.getAttribute('visibility')).toBeNull();
        expect(part.getAttribute('opacity')).toBeNull();
      }
      // The proxy traces the silhouette with no stroke to widen it.
      const outline = painted[0].getAttribute('d');
      expect(outline).toBeTruthy();
      expect(proxy.getAttribute('d')).toBe(outline);
      expect(proxy.getAttribute('fill')).toBe('transparent');
      expect(proxy.getAttribute('stroke')).toBeNull();
      expect(proxy.getAttribute('pointer-events')).toBe('fill');
      // Clipped to a rect minus one small disc per covered legal centre.
      const ref = /^url\(#(.+)\)$/.exec(proxy.getAttribute('clip-path') ?? '');
      expect(ref).not.toBeNull();
      const clip = document.getElementById(ref![1])!;
      expect(clip.tagName.toLowerCase()).toBe('clippath');
      expect(clip.getAttribute('clipPathUnits')).toBe('userSpaceOnUse');
      const hole = clip.querySelector('path')!;
      expect(hole.getAttribute('clip-rule')).toBe('evenodd');
      const d = hole.getAttribute('d')!;
      const discs = [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)a/g)].map((m) => ({
        x: Number(m[1]) + RAISED_ART_YIELD_DISC_RADIUS,
        y: Number(m[2]),
      }));
      expect(discs).toHaveLength(covered.length);
      discs.forEach((disc, i) => {
        expect(disc.x).toBeCloseTo(covered[i].x, 2);
        expect(disc.y).toBeCloseTo(covered[i].y, 2);
      });
      expect(d).toContain(`a${RAISED_ART_YIELD_DISC_RADIUS} `);
      // Outside the discs the proxy is still the unit's click target.
      fireEvent.click(proxy);
      expect(onTokenClick).toHaveBeenCalledWith('atlas');
      // A distant enemy covers no legal centre: no proxy, outline keeps its hits.
      const enemyModel = within(
        screen.getByTestId('unit-token-enemy'),
      ).getByTestId(RAISED_ART_TEST_ID);
      expect(
        within(enemyModel).queryByTestId(RAISED_ART_HIT_PROXY_TEST_ID),
      ).toBeNull();
      expect(
        enemyModel.querySelector('path')!.getAttribute('pointer-events'),
      ).toBeNull();
    });
  });

  it('keeps full unit hit priority when the covered cell is not a legal move', () => {
    mount(neighbours.map((hex) => move(hex, false)));
    expect(document.querySelector('[data-raised-art-yields]')).toBeNull();
    expect(screen.queryByTestId(RAISED_ART_HIT_PROXY_TEST_ID)).toBeNull();
  });

  it('keeps full unit hit priority with no movement choices (targeting, inspection)', () => {
    mount([]);
    expect(document.querySelector('[data-raised-art-yields]')).toBeNull();
  });

  it('never reads the live position of an unseen contact beside legal destinations', () => {
    // Live position beside the destinations; the viewer only knows a stale
    // hex far away, where only a neutral base is drawn.
    for (const fogStatus of ['hidden', 'lastKnown'] as const) {
      const contact: IMechToken = {
        ...enemy,
        position: atlas.position,
        lastKnownPosition: { q: -3, r: 3 },
        unitId: `contact-${fogStatus}`,
        fogStatus,
      };
      const { unmount } = render(
        <HexMapDisplay
          projectionMode="tabletop"
          radius={3}
          selectedHex={null}
          tokens={[contact]}
          hexTerrain={terrain}
          movementRange={neighbours.map((hex) => move(hex))}
        />,
      );
      expect(document.querySelector('[data-raised-art-yields]')).toBeNull();
      unmount();
    }
  });

  it('still selects the unit from a direct tap on its base', () => {
    const { onTokenClick } = mount(neighbours.map((hex) => move(hex)));
    const token = screen.getByTestId('unit-token-atlas');
    fireEvent.click(within(token).getByTestId('tabletop-mech-base'));
    expect(onTokenClick).toHaveBeenCalledWith('atlas');
  });

  describe('fitted miniature parts', () => {
    // Synthetic fitted geometry: one low plate, far shorter than the
    // procedural Atlas, and the same plate with a tall barrel above it.
    const plate: IMechPart = {
      id: 'hip',
      material: MechPartMaterial.Armor,
      group: MechPartGroup.Lower,
      center: [0, 0, 2],
      size: [4, 4, 4],
      bevel: 0,
    };
    const barrel: IMechPart = { ...plate, id: 'barrel', center: [0, 0, 240] };
    const fitted = (parts: readonly IMechPart[]): IBattleMiniature =>
      ({
        parts,
        pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
        palette: {},
      }) as unknown as IBattleMiniature;
    const keys = neighbours.map(coordToKey);
    const wideKeys = generateHexesInRadius(3).map(coordToKey);

    function coverage(
      models: ReadonlyMap<string, IBattleMiniature>,
      token: IMechToken,
      destinations = keys,
      moving: ReadonlyMap<string, unknown> = new Map(),
    ) {
      const lookup = new Map(
        destinations.map((key) => [key, { movement: { reachable: true } }]),
      ) as unknown as Parameters<typeof useRaisedArtCoverage>[0];
      const projection = camera();
      const { result } = renderHook(
        () => useRaisedArtCoverage(lookup, moving),
        {
          wrapper: ({ children }: { children: React.ReactNode }) => (
            <TabletopProjectionContext.Provider value={projection}>
              <BattleMiniatureContext.Provider value={models}>
                {children}
              </BattleMiniatureContext.Provider>
            </TabletopProjectionContext.Provider>
          ),
        },
      );
      return result.current(token).map((c) => c.key);
    }

    it('measures the artist silhouette and keeps bare tactical markers non-occluding', () => {
      // Without an artist miniature, the low-profile tactical marker never rises over neighboring hexes.
      expect(coverage(new Map(), atlas)).toEqual([]);
      // A low artist body also stays below the next centre up.
      expect(coverage(new Map([['atlas', fitted([plate])]]), atlas)).toEqual(
        [],
      );
      // A tall artist barrel rises over neighboring centres up the screen.
      const tall = coverage(
        new Map([['atlas', fitted([plate, barrel])]]),
        atlas,
        wideKeys,
      );
      expect(tall.length).toBeGreaterThan(0);
    });

    it('keeps tactical-base bounds without artist parts or when only another unit has parts', () => {
      expect(coverage(new Map(), atlas)).toEqual([]);
      expect(coverage(new Map([['enemy', fitted([plate])]]), atlas)).toEqual(
        [],
      );
      expect(
        raisedArtCoveredDestinations(atlas, camera(), 0, keys, new Map()),
      ).toEqual(raisedArtCoveredDestinations(atlas, camera(), 0, keys));
    });

    it('never yields for a moving piece or an unseen contact, fitted or not', () => {
      const models = new Map([['atlas', fitted([plate, barrel])]]);
      expect(
        coverage(models, atlas, wideKeys, new Map([['atlas', true]])),
      ).toEqual([]);
      for (const fogStatus of ['hidden', 'lastKnown'] as const) {
        const contact = { ...atlas, fogStatus };
        const spy = new Map(models);
        const get = jest.spyOn(spy, 'get');
        expect(coverage(spy, contact, wideKeys)).toEqual([]);
        expect(get).not.toHaveBeenCalled();
      }
    });
  });
});
