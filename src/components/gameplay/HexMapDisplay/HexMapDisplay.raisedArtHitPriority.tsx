/**
 * Hit priority between raised miniature artwork and legal destinations.
 *
 * On the tabletop board a standing miniature is drawn above the cells, so
 * its raised body can rise over the centre of the next cell up the screen.
 * A tap there must choose that legal destination, not the unit. This module
 * names the legal centres each visible miniature's raised silhouette box
 * covers, in model-local coordinates. The miniature keeps all of its art
 * visible but stops painted parts taking pointer events; a transparent copy
 * of the silhouette takes them instead, with a small disc cut out over each
 * covered centre. Everywhere else the model and its base still select,
 * inspect or target the unit.
 *
 * The box is the label owner's: fitted parts from the same miniatures
 * provider when loaded, else the procedural kit.
 *
 * Fog: hidden and last-known contacts draw no raised model, so they never
 * yield and neither their live position nor their fitted parts are read.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import type { IBattleMiniature } from '@/components/gameplay/battleMiniatures/types';
import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { useBattleMiniatures } from '@/components/gameplay/battleMiniatures/BattleMiniatureContext';
import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import { tabletopLabelModelBounds } from '@/components/gameplay/tabletop/TabletopLabels.modelBounds';
import { TokenUnitType } from '@/types/gameplay';
import { coordToKey, keyToCoord } from '@/utils/gameplay/hexMath';

import type { ITabletopProjection } from './tabletopProjection';

import { useTabletopProjection, useTabletopSpacing } from './TabletopContext';

/** The raised model group; the model owner draws it. */
export const RAISED_ART_TEST_ID = 'tabletop-mech-model';
/** Transparent silhouette that takes the model's hits while it yields. */
export const RAISED_ART_HIT_PROXY_TEST_ID = 'tabletop-mech-hit-proxy';
/** Radius of the hole over each covered legal centre, in local units. */
export const RAISED_ART_YIELD_DISC_RADIUS = 6;

/** A covered legal destination and its centre relative to the model. */
export interface IRaisedArtCover {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

const NO_COVER: readonly IRaisedArtCover[] = [];
const RaisedArtCoverContext =
  React.createContext<readonly IRaisedArtCover[]>(NO_COVER);

/** Covered centres for the miniature being drawn; empty when it never yields. */
export function useRaisedArtCover(): readonly IRaisedArtCover[] {
  return React.useContext(RaisedArtCoverContext);
}

const precise = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Even-odd clip outline: a rect far larger than any model, then one circle
 * per centre. Hex centres sit a cell apart, so the discs never overlap.
 */
export function raisedArtYieldClipPath(
  covers: readonly IRaisedArtCover[],
): string {
  const r = RAISED_ART_YIELD_DISC_RADIUS;
  const discs = covers.map(({ x, y }) => {
    const left = precise(x - r);
    const cy = precise(y);
    return `M${left} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  });
  return `M-10000 -10000H10000V10000H-10000Z${discs.join('')}`;
}

/** Keys of cells whose projected movement is a legal (reachable) move. */
export function legalDestinationKeys(
  lookup: ReadonlyMap<string, ITacticalMapHexProjection> | undefined,
): readonly string[] {
  if (!lookup) return [];
  const keys: string[] = [];
  for (const [key, projection] of lookup) {
    if (projection.movement?.reachable === true) keys.push(key);
  }
  return keys;
}

/**
 * Legal destinations whose screen centre lies inside the token's raised
 * silhouette (above its lifted centre), with that centre in the model's
 * local frame (screen-aligned, origin at the anchor plus the stagger).
 * Fitted parts in `miniatures` replace the procedural kit's box.
 * Empty outside the tabletop camera, for non-mech artwork, and for any
 * token the viewer cannot see.
 */
export function raisedArtCoveredDestinations(
  token: IUnitToken,
  projection: ITabletopProjection | null,
  shift: number,
  destinationKeys: readonly string[],
  miniatures?: ReadonlyMap<string, IBattleMiniature>,
): readonly IRaisedArtCover[] {
  if (!projection || destinationKeys.length === 0) return NO_COVER;
  if (token.unitType !== TokenUnitType.Mech) return NO_COVER;
  if (!isTokenVisibleToViewer(token)) return NO_COVER;
  const own = coordToKey(token.position);
  const bounds = tabletopLabelModelBounds(
    token,
    projection.rotationStep,
    miniatures?.get(token.unitId)?.parts,
  );
  const anchor = projection.screen(token.position);
  const left = anchor.x + shift - bounds.halfWidth;
  const right = anchor.x + shift + bounds.halfWidth;
  const top = anchor.y + bounds.top;
  const covered: IRaisedArtCover[] = [];
  for (const key of destinationKeys) {
    if (key === own) continue;
    const hex: IHexCoordinate = keyToCoord(key);
    if (!projection.contains(hex)) continue;
    const centre = projection.screen(hex);
    if (
      centre.x >= left &&
      centre.x <= right &&
      centre.y >= top &&
      centre.y < anchor.y
    ) {
      covered.push({
        key,
        x: centre.x - anchor.x - shift,
        y: centre.y - anchor.y,
      });
    }
  }
  return covered.length > 0 ? covered : NO_COVER;
}

/**
 * Per-token covered destinations for the current board. A moving piece is
 * drawn along its path, not at its position, so it never yields.
 */
export function useRaisedArtCoverage(
  lookup: ReadonlyMap<string, ITacticalMapHexProjection> | undefined,
  moving: ReadonlyMap<string, unknown>,
): (token: IUnitToken) => readonly IRaisedArtCover[] {
  const tabletop = useTabletopProjection();
  const spacing = useTabletopSpacing();
  const miniatures = useBattleMiniatures();
  const destinations = React.useMemo(
    () => legalDestinationKeys(lookup),
    [lookup],
  );
  return React.useCallback(
    (token: IUnitToken) =>
      moving.has(token.unitId)
        ? NO_COVER
        : raisedArtCoveredDestinations(
            token,
            tabletop,
            spacing.get(token.unitId) ?? 0,
            destinations,
            miniatures,
          ),
    [moving, tabletop, spacing, destinations, miniatures],
  );
}

/** Hands covered centres to the token's miniature only when there are any. */
export function RaisedArtYield({
  covered,
  children,
}: {
  readonly covered: readonly IRaisedArtCover[];
  readonly children: React.ReactNode;
}): React.ReactElement {
  if (covered.length === 0) return <>{children}</>;
  return (
    <g data-raised-art-yields={covered.map((c) => c.key).join('|')}>
      <RaisedArtCoverContext.Provider value={covered}>
        {children}
      </RaisedArtCoverContext.Provider>
    </g>
  );
}
