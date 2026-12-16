/**
 * Map layers place a token only at the hex the viewer may know it by
 * (`viewerKnownTokenPosition`): the live hex of a visible unit, the recorded
 * hex of a last-known contact, and nothing for a hidden contact or a
 * last-known one with no recorded hex. A fogged token's `position` is still
 * its live hex, so no layer may fall back to it.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain, IMechToken, IUnitToken } from '@/types/gameplay';

import { Facing, GameSide, TerrainType, TokenUnitType } from '@/types/gameplay';

import { buildIsometricSceneItems } from '../HexMapDisplay.isometric';
import { SensorRingsLayer } from '../HexMapDisplay.layers';
import { deriveIsometricTerrainOcclusionInfo } from '../projection';

// The live hex (0,0) sits right behind a 3-level ridge at (0,1): any layer
// that reads the live hex reports the unit as occluded there.
const LIVE = { q: 0, r: 0 };
const RECORDED = { q: 4, r: 2 };

function terrain(q: number, r: number, elevation: number): IHexTerrain {
  return {
    coordinate: { q, r },
    elevation,
    features: [{ type: TerrainType.Clear, level: 0 }],
  };
}

const terrainLookup: ReadonlyMap<string, IHexTerrain> = new Map(
  [terrain(0, 0, 0), terrain(0, 1, 3), terrain(4, 2, 0)].map((t) => [
    `${t.coordinate.q},${t.coordinate.r}`,
    t,
  ]),
);

function token(overrides: Partial<IMechToken>): IMechToken {
  return {
    unitId: 'contact',
    name: 'Atlas AS7-D',
    side: GameSide.Opponent,
    position: LIVE,
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'AS7',
    unitType: TokenUnitType.Mech,
    sensorRange: 4,
    ...overrides,
  };
}

const visible = token({ unitId: 'visible', fogStatus: 'visible' });
const ghost = token({
  unitId: 'ghost',
  fogStatus: 'lastKnown',
  lastKnownPosition: RECORDED,
});
const unknownLastKnown = token({ unitId: 'no-record', fogStatus: 'lastKnown' });
const hiddenWithRecord = token({
  unitId: 'hidden-record',
  fogStatus: 'hidden',
  lastKnownPosition: RECORDED,
});
const hidden = token({ unitId: 'hidden', fogStatus: 'hidden' });
const unknownContacts = [unknownLastKnown, hiddenWithRecord, hidden];

describe('isometric terrain occlusion', () => {
  it('reads the live hex of a visible unit and the recorded hex of a ghost', () => {
    const info = deriveIsometricTerrainOcclusionInfo({
      tokens: [visible, ghost],
      terrainLookup,
      rotationStep: 0,
    });
    expect(info.map((entry) => entry.unitId)).toEqual(['visible']);
  });

  it('never occludes a contact with no known hex at its live hex', () => {
    const info = deriveIsometricTerrainOcclusionInfo({
      tokens: unknownContacts,
      terrainLookup,
      rotationStep: 0,
    });
    expect(info).toEqual([]);
  });
});

describe('isometric scene items', () => {
  function tokenItems(tokens: readonly IUnitToken[]) {
    return buildIsometricSceneItems({
      isIsometricView: true,
      renderedHexes: [],
      tokens,
      terrainLookup,
      rotationStep: 0,
      foregroundUnitIds: new Set(),
    });
  }

  it('depth-sorts a ghost by its recorded hex', () => {
    const [atRecorded] = tokenItems([
      token({ unitId: 'ghost', fogStatus: 'visible', position: RECORDED }),
    ]);
    const [ghostItem] = tokenItems([ghost]);
    expect(ghostItem.depthKey).toBe(atRecorded.depthKey);
    expect(tokenItems([visible])[0].depthKey).not.toBe(ghostItem.depthKey);
  });

  it('adds no item for a contact with no known hex', () => {
    expect(tokenItems(unknownContacts)).toEqual([]);
    expect(
      tokenItems([visible, ...unknownContacts]).map((item) => item.key),
    ).toEqual(['token-visible']);
  });
});

describe('sensor rings', () => {
  function rings(tokens: readonly IUnitToken[]) {
    const { container } = render(
      <svg>
        <SensorRingsLayer orderedTokens={tokens} />
      </svg>,
    );
    return Array.from(container.querySelectorAll('circle'));
  }

  it('draws a visible ring at the live hex and a ghost ring at the recorded hex', () => {
    const [live, recorded] = rings([visible, ghost]);
    expect(live).toHaveAttribute('data-sensor-display-position', '0,0');
    expect(live).toHaveAttribute('data-sensor-source-position', '0,0');
    expect(live).toHaveAttribute('data-sensor-position-source', 'current');
    expect(live).toHaveAttribute('data-sensor-fog-status', 'visible');
    expect(recorded).toHaveAttribute('data-sensor-display-position', '4,2');
    expect(recorded).not.toHaveAttribute('data-sensor-source-position');
    expect(recorded).toHaveAttribute(
      'data-sensor-position-source',
      'last-known',
    );
    expect(recorded).toHaveAttribute('data-sensor-fog-status', 'lastKnown');
    expect(recorded.getAttribute('aria-label')).not.toContain('Atlas');
  });

  it('draws no ring for a contact with no known hex', () => {
    expect(rings(unknownContacts)).toEqual([]);
  });
});
