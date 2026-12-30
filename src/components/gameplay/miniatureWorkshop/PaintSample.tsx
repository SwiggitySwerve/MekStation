import React, { useId } from 'react';

import { GameSide } from '@/types/gameplay';

import { miniaturePalette } from '../sprites/mechMiniatureProfiles';
import { MiniatureImage } from '../tabletop/miniatureRendering/miniatureImage';
import {
  TabletopBaseShape,
  TabletopMechBase,
} from '../tabletop/TabletopMech.base';
import { BASE_RADIUS } from '../tabletop/tabletopMiniature';

/** Frame the painted board image and keep the player's identifying rim visible. */
export function PaintSample({
  image,
  name,
  assetId,
}: {
  readonly image: React.ComponentProps<typeof MiniatureImage>['image'];
  readonly name: string;
  readonly assetId?: string;
}): React.ReactElement {
  const clipId = useId();
  const team = miniaturePalette({ side: GameSide.Player, isDestroyed: false });
  const half = Math.max(BASE_RADIUS, -image.x, image.x + image.width) + 2;
  const top = Math.min(image.y, -BASE_RADIUS) - 2;
  const bottom = Math.max(BASE_RADIUS, image.y + image.height) + 2;
  return (
    <figure className="flex w-22 shrink-0 flex-col items-center sm:w-32">
      <svg
        role="img"
        aria-label={'Your Force Paint On ' + name}
        data-miniature-asset={assetId}
        className="block size-22 sm:size-24"
        viewBox={[-half, top, half * 2, bottom - top].join(' ')}
      >
        <TabletopMechBase
          clipId={clipId}
          clearance={bottom}
          radius={BASE_RADIUS}
          shape={TabletopBaseShape.Round}
          cameraSteps={0}
          rim={team.accent}
          fill={team.base}
          keyline={team.keyline}
          selected={false}
        />
        <MiniatureImage image={image} />
      </svg>
      <figcaption className="text-text-theme-secondary text-center text-sm wrap-anywhere">
        Preview On {name}
      </figcaption>
    </figure>
  );
}
