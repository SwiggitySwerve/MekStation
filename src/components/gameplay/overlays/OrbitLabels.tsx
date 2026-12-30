/** Crisp screen-space plates and prices. Orbit only projects the anchors;
 * the normal board owns the words, side marks, headings and movement cost. */
import React from 'react';

import type { IMovementBandCell } from '@/lib/battle-session/planning/movementBands';
import type { GameSide, IUnitToken, IMovementRangeHex } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type {
  IBoard3D,
  IBoardHex3D,
  IToken3D,
} from '../BattleView3D/battleView3d.model';

import { useBattleViewer } from '../battleSidesContext';
import { isTokenVisibleToViewer } from '../fogVisibility';
import {
  compactMovementChip,
  type ICompactMovementChip,
} from '../HexMapDisplay/HexCell.compactMovementChip';
import { MovementReachFace } from '../HexMapDisplay/HexCell.movementReachBadge';
import { LABEL_PLATE_COMPACT, plateWidth } from '../tabletop/labelMetrics';
import { deriveLabelNames, type ILabelName } from '../tabletop/labelNames';
import {
  LabelDetail,
  LabelSlot,
  type LabelTextMeasure,
} from '../tabletop/labelTypes';
import {
  TabletopTag,
  liesProne,
  PRONE_WORD,
} from '../tabletop/TabletopLabels.tag';
import {
  feedbackText,
  statusWidth,
  type Feedback,
} from '../tabletop/TagFeedback';

const plate = LABEL_PLATE_COMPACT;
const origin = { x: 0, y: 0 };

interface IOrbitLabels {
  readonly tags: readonly {
    readonly piece: IToken3D;
    readonly token: IUnitToken;
    readonly name: ILabelName;
    readonly width: number;
    readonly focused: boolean;
    readonly ref: React.RefObject<SVGSVGElement | null>;
  }[];
  readonly prices: readonly {
    readonly key: string;
    readonly tile: IBoardHex3D;
    readonly chip: ICompactMovementChip;
    readonly movement: IMovementRangeHex;
    readonly ref: React.RefObject<SVGSVGElement | null>;
  }[];
}

export function orbitLabels(
  tokens: readonly IUnitToken[],
  pieces: readonly IToken3D[],
  focus: IToken3D | undefined,
  board: IBoard3D,
  measure: LabelTextMeasure | null,
  bands?: readonly IMovementBandCell[],
  feedback?: Feedback,
): IOrbitLabels {
  const visible = tokens.filter(isTokenVisibleToViewer);
  const names = deriveLabelNames(visible);
  const units = new Map(visible.map((t) => [t.unitId, t]));
  const tags = pieces
    .flatMap((piece) => {
      const token = units.get(piece.unitId);
      const name = names.get(piece.unitId);
      if (!name || !token || piece.dimmed) return [];
      const reading = feedback?.get(piece.unitId);
      const text =
        name.full +
        (liesProne(token) ? PRONE_WORD : '') +
        feedbackText(reading);
      const width = plateWidth(text, plate, measure) + statusWidth(reading);
      return [
        {
          piece,
          token,
          name,
          width,
          focused: piece === focus,
          ref: React.createRef<SVGSVGElement>(),
        },
      ];
    })
    .sort((a, b) => Number(b.focused) - Number(a.focused));
  const prices =
    bands?.flatMap(({ movement, hex }) => {
      const key = coordToKey(hex);
      const tile = board.byKey.get(key);
      const chip = movement?.reachable && compactMovementChip(movement, 0, 0);
      if (!movement || !chip || !tile) return [];
      return [
        { key, tile, movement, chip, ref: React.createRef<SVGSVGElement>() },
      ];
    }) ?? [];
  return { tags, prices };
}

export interface IOrbitLabelsProps {
  readonly labels: IOrbitLabels;
}

export function OrbitLabels({
  labels,
  viewerSide,
}: IOrbitLabelsProps & {
  readonly viewerSide?: GameSide | null;
}): React.ReactElement {
  const viewer = useBattleViewer(viewerSide);
  return (
    <>
      {labels.tags.map(({ piece, token, name, width, focused, ref }) => (
        <svg
          key={piece.unitId}
          ref={ref}
          data-testid={focused ? 'orbit-unit-name' : 'orbit-other-name'}
          data-unit-id={piece.unitId}
          width={width}
          height={plate.height}
          className="pointer-events-none absolute top-0 left-0 overflow-visible"
          style={{ visibility: 'hidden' }}
        >
          <TabletopTag
            orbit
            token={token}
            viewerSide={viewer}
            name={name}
            anchor={origin}
            moving={false}
            chosenTarget={false}
            headingDegrees={0}
            placement={{
              id: piece.unitId,
              detail: LabelDetail.Full,
              slot: LabelSlot.Above,
              rect: { ...origin, width, height: plate.height },
              wellSize: plate.wellPx,
              plate,
              leader: null,
              overlapped: false,
            }}
          />
        </svg>
      ))}
      {labels.prices.map(({ key, chip, movement, ref }) => (
        <svg
          key={key}
          ref={ref}
          width={chip.rect.width}
          height={chip.rect.height}
          className="pointer-events-none absolute top-0 left-0"
          style={{ visibility: 'hidden' }}
          viewBox={`${chip.rect.x} ${chip.rect.y} ${chip.rect.width} ${chip.rect.height}`}
        >
          <MovementReachFace
            chip={chip}
            testId="orbit-cost"
            x={0}
            y={0}
            movementInfo={movement}
            hex={movement.hex}
          />
        </svg>
      ))}
    </>
  );
}
