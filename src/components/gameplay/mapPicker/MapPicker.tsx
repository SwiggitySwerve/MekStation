/**
 * The map picker: the picture of a generated map, as the battle builds it, and
 * beside it (under it on a narrow screen) what the page adds and the choices.
 * It holds nothing of the map that is not in `value`.
 */
import React, { useMemo } from 'react';

import type { IBattlefield } from '@/types/battlefield/Battlefield';

import {
  DeploymentZonePreview,
  type DeploymentZonePreviewProps,
} from '@/components/gameplay/DeploymentZonePreview';
import { Button, LoadingState, Notice } from '@/components/ui';
import { TerrainPreset } from '@/types/encounter';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { type MapShape, shapeOf } from '@/utils/gameplay/mapRadii';

import type { IDrawnMap } from './useBattlefield';

import { type IMapSiteFormProps, MapSiteForm } from './MapSiteForm';

/**
 * The widest map and settings together: as broad as the picture of the shape is
 * at the window's height.
 */
const WIDEST: Readonly<Record<MapShape, string>> = {
  hexagon: 'max-w-[min(64rem,calc((100dvh_-_15rem)*0.87_+_25rem))]',
  long: 'max-w-[calc((100dvh_-_15rem)*1.45_+_25rem)]',
  wide: 'max-w-[calc((100dvh_-_15rem)*1.22_+_25rem)]',
};

export function MapPicker({
  battlefield: { result, drawing, shown, retry },
  beside,
  battle,
  ...form
}: IMapSiteFormProps & {
  /** `useBattlefield` of the value: the page has it, as Fight waits for it. */
  readonly battlefield: Omit<IDrawnMap, 'shown'> & {
    readonly shown?: Pick<IBattlefield, 'recipe' | 'hexes' | 'works'>;
  };
  /** Stands over the choices. */
  readonly beside?: React.ReactNode;
  /** An encounter's battle, for its start marks; absent: the sandbox's. */
  readonly battle?: Pick<
    DeploymentZonePreviewProps,
    'startsOn' | 'hiddenInformation' | 'mission' | 'serverStarts'
  >;
}): React.ReactElement {
  const board = useMemo(
    () =>
      shown &&
      asImportedBoard(shown.hexes, sizeOf(shown.recipe), 'Generated Map'),
    [shown],
  );
  const failed = !drawing && result && !result.ok ? result : undefined;
  // One that fails its checks fails again; only one that broke is tried again.
  const broke = failed?.faults.length === 0;
  const { seed } = form.value.recipe;
  const notice = failed && (board || broke) && (
    <Notice
      tone={broke ? 'error' : 'warning'}
      action={
        broke && (
          <Button type="button" variant="secondary" onClick={retry}>
            Try Again
          </Button>
        )
      }
    >
      {broke
        ? `Map ${seed} could not be drawn.`
        : `Map ${seed} is not playable.`}
      {shown && ' The last map stays in view.'}
    </Notice>
  );
  const column = (
    <>
      {notice}
      {beside}
      <MapSiteForm {...form} />
    </>
  );

  // Before the first map there is no picture to stand beside.
  if (!board)
    return (
      // The container is the card's width, so a wide screen keeps its settings.
      <div className="@container">
        <div className="flex max-w-md flex-col gap-3">
          {!result && <LoadingState message="Drawing the map..." />}
          {/* The first map makes the choices anew beside its picture: a list
              opened before it would close under the player's hand. */}
          <div className="flex flex-col gap-3" inert={!result}>
            {column}
          </div>
        </div>
      </div>
    );
  return (
    // No wider than a map that fits the window's height, and its column.
    <div className={`max-md:max-w-none ${WIDEST[shapeOf(board)]}`}>
      <DeploymentZonePreview
        size={sizeOf(board)}
        preset={TerrainPreset.Clear}
        board={board}
        ramparts={shown!.works?.ramparts}
        beside={column}
        foldKey
        sandbox={!battle}
        {...battle}
        stale={drawing || !!failed}
        // The site of the map drawn, not of the choice still being drawn.
        ground={previewGround(shown!.recipe.site)}
        note={
          shown!.recipe.site.airless
            ? 'The battle is fought in normal air.'
            : undefined
        }
      />
    </div>
  );
}
