/**
 * The mark over a unit the player knows only from the game master, in the 3D
 * battle view (lazy scene chunk only): the same eye, colours and rule as the
 * flat map's `ToldContactsLayer`. Nothing raycasts, so a click still reaches
 * the unit and the ground.
 */

import { useThree } from '@react-three/fiber';
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import type { IFogViewState } from '@/types/gameplay/FogView';

import { iconGlyphs } from '@/components/ui/iconGlyphs';
import { MAP_TOLD_PAINT } from '@/constants/mapOverlays';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IBoard3D } from './battleView3d.model';

import { toldPlaces } from '../HexMapDisplay/toldPlaces';
import { hexToWorld } from './battleView3d.model';

/** World units; a hex is 1 centre to corner. */
const MARK_HEIGHT = 0.75;
/** Over the head of the neutral marker that stands for the unit. */
const MARK_CENTRE = 1.7;
/** The shared icons are drawn on a grid of 24 with strokes of 2. */
const GRID = 28;
const TEXTURE_PX = 112;
const noRaycast = (): null => null;

type Shape = React.ReactElement<{
  readonly d?: string;
  readonly cx?: string;
  readonly cy?: string;
  readonly r?: string;
}>;

/** The eye on its plate, or null where no 2D canvas can be had. */
function markTexture(): THREE.CanvasTexture | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return null;
  canvas.width = TEXTURE_PX;
  canvas.height = TEXTURE_PX;
  const scale = TEXTURE_PX / GRID;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.lineWidth = 1.5;
  context.fillStyle = MAP_TOLD_PAINT.edge;
  context.strokeStyle = MAP_TOLD_PAINT.fill;
  context.beginPath();
  context.roundRect(1, 1, GRID - 2, GRID - 2, 6);
  context.fill();
  context.stroke();
  const inset = (scale * (GRID - 24)) / 2;
  context.setTransform(scale, 0, 0, scale, inset, inset);
  context.lineWidth = 2;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const eye = iconGlyphs.eye.props as { readonly children: readonly Shape[] };
  for (const { props } of eye.children) {
    if (props.d) {
      context.stroke(new Path2D(props.d));
      continue;
    }
    context.beginPath();
    context.arc(Number(props.cx), Number(props.cy), Number(props.r), 0, 7);
    context.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function ToldContactLayer3D({
  board,
  fogView,
}: {
  readonly board: IBoard3D;
  readonly fogView: IFogViewState | undefined;
}): React.ReactElement | null {
  const told = useMemo(() => toldPlaces(fogView), [fogView]);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => invalidate(), [told, board, invalidate]);
  const any = told.length > 0;
  const map = useMemo(() => (any ? markTexture() : null), [any]);
  useEffect(() => () => map?.dispose(), [map]);
  if (!map) return null;
  return (
    <group name="battle-view-3d-told-contacts">
      {told.map(({ unitId, hex }) => {
        const { x, z } = hexToWorld(hex);
        const ground = board.byKey.get(coordToKey(hex))?.topY ?? 0;
        return (
          <sprite
            key={unitId}
            name={`told-contact-${unitId}`}
            position={[x, ground + MARK_CENTRE, z]}
            scale={[MARK_HEIGHT, MARK_HEIGHT, 1]}
            renderOrder={8}
            raycast={noRaycast}
          >
            <spriteMaterial map={map} depthTest={false} depthWrite={false} />
          </sprite>
        );
      })}
    </group>
  );
}
