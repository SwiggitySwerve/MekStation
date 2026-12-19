/** Turn the posed depth buffer into a local SVG image. Only painted spans
 * participate in hit testing. Transparent corners never steal a hex click.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import React, { useMemo, useSyncExternalStore } from 'react';

import { logger } from '@/utils/logger';

import type { IMechPart } from '../mechKitParts';
import type { IMechMaterialPalette } from '../mechMesh';

import {
  placeOnGround,
  type IMechPose,
  type TabletopVertexProjector,
} from '../mechMeshGround';
import { paintMiniature } from './paintMiniature';
import { silhouetteTrace } from './silhouetteTrace';

interface IMiniatureImage {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly href: string;
  readonly outline: string;
}

const ready = () => typeof ImageData !== 'undefined';
const server = () => false;
const subscribe = () => () => {};

export function useMiniatureCanvas(): boolean {
  return useSyncExternalStore(subscribe, ready, server);
}

function draw(
  parts: readonly IMechPart[],
  pose: IMechPose,
  palette: IMechMaterialPalette,
  project: TabletopVertexProjector,
  density: number,
): IMiniatureImage | undefined {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;
    const model = placeOnGround(parts, pose, project);
    const frame = paintMiniature(model, palette, density);
    const { width, height, x, y } = frame;
    canvas.width = width;
    canvas.height = height;
    const data = new ImageData(
      new Uint8ClampedArray(frame.rgba),
      width,
      height,
    );
    context.putImageData(data, 0, 0);
    const href = canvas.toDataURL('image/png');
    if (!href.startsWith('data:image/png')) return;
    return {
      href,
      x,
      y,
      width: width / density,
      height: height / density,
      outline: silhouetteTrace(frame),
    };
  } catch {
    logger.warn('Miniature painting unavailable. Using vector art.');
    return;
  }
}

/** The committed view alone holds a raster. Continuous rotations never add
 * fractional headings to a global image cache. */
export function useMiniatureImage(
  parts: readonly IMechPart[] | undefined,
  pose: IMechPose,
  palette: IMechMaterialPalette,
  project: TabletopVertexProjector,
  density: number,
): IMiniatureImage | undefined {
  const enabled = useMiniatureCanvas();
  const { headingSteps, twistSteps, posture } = pose;
  return useMemo(
    () =>
      enabled && parts?.length
        ? draw(
            parts,
            { headingSteps, twistSteps, posture },
            palette,
            project,
            density,
          )
        : undefined,
    [
      parts,
      enabled,
      headingSteps,
      twistSteps,
      posture,
      palette,
      project,
      density,
    ],
  );
}

export function MiniatureImage({
  image,
}: {
  readonly image: IMiniatureImage;
}): React.ReactElement {
  return (
    <image
      data-miniature-render="smooth"
      x={image.x}
      y={image.y}
      width={image.width}
      height={image.height}
      href={image.href}
      pointerEvents="none"
      aria-hidden="true"
      preserveAspectRatio="none"
    />
  );
}
