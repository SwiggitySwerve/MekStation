/** Turn the posed depth buffer into a local SVG image. Only painted spans
 * participate in hit testing. Transparent corners never steal a hex click.
 */
import React, { useMemo, useSyncExternalStore } from 'react';

import type { MapIsometricRotationStep } from '@/types/gameplay';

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

interface IBoardCamera {
  readonly step: MapIsometricRotationStep;
  readonly scale: number;
}

/** The board turns at the previous scale before fitting the new view.
 * Remember each of its six headings at the three board densities for this
 * mounted model, pose and paint. Studio and animated views keep one image. */
export function useMiniatureImage(
  parts: readonly IMechPart[] | undefined,
  pose: IMechPose,
  palette: IMechMaterialPalette,
  project: TabletopVertexProjector,
  sampling: number | IBoardCamera,
): IMiniatureImage | undefined {
  const enabled = useMiniatureCanvas();
  const { headingSteps, twistSteps, posture } = pose;
  const facing =
    typeof sampling === 'number' ? undefined : headingSteps - sampling.step;
  const density =
    typeof sampling === 'number'
      ? sampling
      : sampling.scale > 2.5
        ? 5
        : sampling.scale > 1.15
          ? 3
          : 2;
  const paint = useMemo(() => {
    if (!enabled || !parts?.length) return;
    // For a fixed facing the six camera steps give six exact headings.
    // Wrapping before projection can change floating-point raster edges.
    const turns =
      Number.isInteger(facing) && Number.isInteger(twistSteps)
        ? new Map<string, IMiniatureImage>()
        : undefined;
    return (heading: number, density: number) => {
      const key = `${heading}:${density}`;
      const cached = turns?.get(key);
      if (cached) return cached;
      const image = draw(
        parts,
        { headingSteps: heading, twistSteps, posture },
        palette,
        project,
        density,
      );
      if (image) turns?.set(key, image);
      return image;
    };
  }, [parts, enabled, facing, twistSteps, posture, palette, project]);
  return useMemo(
    () => paint?.(headingSteps, density),
    [paint, headingSteps, density],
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
