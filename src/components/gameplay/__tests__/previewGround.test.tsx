/** @spec docs/features/playing-a-battle.md */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { IImportedBoard } from '@/types/encounter';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { SITE_CLIMATES } from '@/types/battlefield/SiteProfile';
import { TerrainPreset } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { TRIAL_SITES } from '@/utils/gameplay/battlefield/trialSites';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import { pictureOf } from '../battlefieldPicture.model';
import { DeploymentZonePreview } from '../DeploymentZonePreview';

const GROUNDS = ['grass', 'sand', 'snow', 'rock'] as const;

/** Every terrain on every level from -3 to 4, one row for each level. */
const board: IImportedBoard = {
  name: 'Every ground',
  radius: 12,
  width: 25,
  height: 25,
  hexesOutside: 0,
  leftOut: [],
  simplified: [],
  hexes: Object.values(TerrainType).flatMap((type, at) =>
    Array.from({ length: 8 }, (_, row) => ({
      coordinate: { q: at - 10, r: row - 4 },
      elevation: row - 3,
      features: [{ type, level: 1 }],
    })),
  ),
};
const grid = createEncounterGrid({
  radius: 12,
  terrain: TerrainPreset.Clear,
  board,
});

const fillAt = (ground: (typeof GROUNDS)[number], terrain: TerrainType) =>
  pictureOf(grid, ground).hexes.find(
    (hex) => hex.terrain === terrain && hex.level === 0,
  )!.fill;

it('takes the ground of a site from its air and climate', () => {
  const site = TRIAL_SITES.plain!.none!;
  const of = (change: Partial<ISiteProfile>) =>
    previewGround({ ...site, ...change });
  expect(
    Object.fromEntries(SITE_CLIMATES.map((c) => [c, of({ climate: c })])),
  ).toEqual({
    temperate: 'grass',
    wet: 'grass',
    tropical: 'grass',
    dry: 'grass',
    desert: 'sand',
    scorched: 'sand',
    cold: 'grass',
    frozen: 'snow',
    airless: 'rock',
    toxic: 'grass',
    volcanic: 'rock',
  });
  expect(of({ airless: true, climate: 'frozen' })).toBe('rock');
  expect(previewGround(TRIAL_SITES.crater_field!.none!)).toBe('rock');
});

// The hash is of the picture as it was before grounds could be chosen.
it('draws the picture as before without the option, and with grass', () => {
  const picture = pictureOf(grid);
  expect(identitySeed(JSON.stringify(picture))).toBe(632714236);
  expect(pictureOf(grid, 'grass')).toEqual(picture);
});

it('paints clear ground, and marked ground with it, in its own colour', () => {
  const fills = GROUNDS.map((ground) => fillAt(ground, TerrainType.Clear));
  expect(new Set(fills).size).toBe(GROUNDS.length);
  for (const [at, ground] of GROUNDS.entries()) {
    expect(fillAt(ground, TerrainType.Rough)).toBe(fills[at]);
    expect(fillAt(ground, TerrainType.Snow)).toBe(fills[at]);
    // Painted terrain keeps its colour and stays apart from the ground.
    for (const terrain of [
      TerrainType.Sand,
      TerrainType.LightWoods,
      TerrainType.HeavyWoods,
    ]) {
      expect(fillAt(ground, terrain)).toBe(TERRAIN_COLORS[terrain]);
      expect(fills[at]).not.toBe(TERRAIN_COLORS[terrain]);
    }
  }
});

it('keeps each level of a ground apart from the next', () => {
  for (const ground of GROUNDS) {
    const levels = pictureOf(grid, ground).levels.map(({ fill }) => fill);
    expect(new Set(levels).size).toBe(levels.length);
  }
});

it('keys and draws rock, and grass when not told', () => {
  const at = (ground?: 'rock') => {
    const view = render(
      <DeploymentZonePreview
        radius={12}
        preset={TerrainPreset.Clear}
        board={board}
        ground={ground}
      />,
    );
    const keyFill = (id: string) =>
      screen.getByTestId(id).querySelector('polygon')!.getAttribute('fill');
    const found = {
      clear: keyFill(`legend-terrain-${TerrainType.Clear}`),
      step: keyFill('legend-edge-1'),
    };
    view.unmount();
    return found;
  };
  const grass = TERRAIN_COLORS[TerrainType.Clear];
  expect(at()).toEqual({ clear: grass, step: grass });
  const rock = fillAt('rock', TerrainType.Clear);
  expect(rock).not.toBe(grass);
  expect(at('rock')).toEqual({ clear: rock, step: rock });
});

/*
 * Grass and sand once shaded toward one brown and met at the top level. Below
 * level 0 every ground fades into one dark grey, and a generated map has no dry
 * ground there.
 */
it('keeps the grounds apart at every level from 0 up', () => {
  const rgb = (fill: string) =>
    [1, 3, 5].map((at) => parseInt(fill.slice(at, at + 2), 16));
  const shades = GROUNDS.map((ground) =>
    pictureOf(grid, ground)
      .levels.filter(({ level }) => level >= 0)
      .map(({ fill }) => rgb(fill)),
  );
  shades.forEach((one, a) =>
    shades.slice(a + 1).forEach((other) =>
      one.forEach((colour, level) => {
        const apart = colour.reduce(
          (sum, value, at) => sum + Math.abs(value - other[level]![at]!),
          0,
        );
        expect(apart).toBeGreaterThanOrEqual(30);
      }),
    ),
  );
});
