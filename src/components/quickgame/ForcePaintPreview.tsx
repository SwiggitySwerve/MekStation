import React, { useMemo } from 'react';

import type { IQuickGameUnit } from '@/types/quickgame';

import { boardScale } from '@/components/gameplay/battleMiniatures/boardScale';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import {
  useEffectiveMiniatureChoices,
  useMiniaturePaint,
} from '@/components/gameplay/miniatureAssets/preferences';
import { useSelectedModel } from '@/components/gameplay/miniatureAssets/useSelectedModel';
import { PaintSample } from '@/components/gameplay/miniatureWorkshop/PaintSample';
import { MechPosture } from '@/components/gameplay/tabletop/mechMeshGround';
import { paintedPalette } from '@/components/gameplay/tabletop/mechPalette';
import {
  useMiniatureCanvas,
  useMiniatureImage,
} from '@/components/gameplay/tabletop/miniatureRendering/miniatureImage';
import { GameSide } from '@/types/gameplay';

/** Mounted only for the open paint editor. Never request a second file
 * to assemble a mount or substitute a different appearance. */
export function ForcePaintPreview({
  unit: { sourceUnitId, tonnage, name },
}: {
  readonly unit: Pick<IQuickGameUnit, 'sourceUnitId' | 'tonnage' | 'name'>;
}): React.ReactElement {
  const choice = useEffectiveMiniatureChoices().get(sourceUnitId);
  const asset = stockModel(sourceUnitId, choice, tonnage);
  const available = useMiniatureCanvas();
  const { parts, loading } = useSelectedModel(
    available && !asset?.mountTrial?.parts ? asset : undefined,
    'board',
  );
  const body = useMemo(
    () => (parts?.length ? boardScale(parts, tonnage) : undefined),
    [parts, tonnage],
  );
  const paint = useMiniaturePaint();
  const image = useMiniatureImage(
    body,
    { headingSteps: 2.5, twistSteps: 0, posture: MechPosture.Standing },
    paintedPalette(GameSide.Player, false, paint),
    projectTabletopVertex,
    3,
  );
  if (!image) {
    return (
      <span
        role="status"
        className="text-text-theme-secondary grid w-22 shrink-0 place-items-center text-center text-sm sm:w-32"
      >
        {loading
          ? 'Loading preview…'
          : 'Paint preview unavailable for this miniature.'}
      </span>
    );
  }

  return <PaintSample image={image} name={name} assetId={asset?.id} />;
}
