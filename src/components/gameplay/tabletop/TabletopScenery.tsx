/**
 * Original faceted scenery for tabletop hexes: little settlements, tiered
 * woods, weathered stones, rubble and minor industrial details. Drawn at the
 * tile's local origin as the tile's final element, screen-upright under the
 * projection's inverse linear transform, and never interactive. The tile owns
 * ground, rims, roads and hazards; tokens and labels belong to other layers.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import { TABLETOP_DEPTH } from '@/components/gameplay/HexMapDisplay/projection';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';

import type { ITabletopTileProps } from './TabletopTile';

import {
  blockFaces,
  buildingFaces,
  footprintShadow,
  isBoxProp,
  sceneryDepth,
  type ISceneryFace,
} from './sceneryMesh';
import {
  buildSceneryPlan,
  SceneryPropKind,
  type ISceneryProp,
} from './sceneryModel';
import { SCENERY_SHADOW, SCENERY_TANK_BAND } from './sceneryPalette';
import {
  SCENERY_SHADOW_ID,
  SCENERY_TANK_TOPS,
  SCENERY_TREE_SYMBOL_HEIGHT,
  sceneryCylinderGradientId,
  sceneryRockId,
  sceneryTreeId,
} from './TabletopScenery.defs';

export { TabletopSceneryDefs } from './TabletopScenery.defs';

export interface ITabletopSceneryProps extends ITabletopTileProps {
  /** Quieter, thinner dressing for the non-playable apron. */
  readonly subdued?: boolean;
}

const SUBDUED_OPACITY = 0.62;
const EDGE_INK = 'rgba(24, 28, 34, 0.38)';

function n(value: number): string {
  return value.toFixed(2);
}

function Faces({
  faces,
}: {
  faces: readonly ISceneryFace[];
}): React.ReactElement {
  return (
    <>
      {faces.map((face, index) => (
        <polygon
          key={index}
          points={face.points}
          fill={face.fill}
          stroke={face.kind === 'window' ? 'none' : undefined}
        />
      ))}
    </>
  );
}

function ContactShadow({
  prop,
  step,
}: {
  prop: ISceneryProp;
  step: number;
}): React.ReactElement {
  const at = projectTabletopVertex(prop.x, prop.y, 0, step);
  const r = prop.radius * (isBoxProp(prop) ? 1.08 : 1.12);
  return (
    <use
      href={`#${SCENERY_SHADOW_ID}`}
      transform={`translate(${n(at.x + prop.radius * 0.22)} ${n(at.y + prop.radius * 0.1)}) scale(${n(r)} ${n(r * TABLETOP_DEPTH)})`}
    />
  );
}

function Tank({
  prop,
  step,
}: {
  prop: ISceneryProp;
  step: number;
}): React.ReactElement {
  const at = projectTabletopVertex(prop.x, prop.y, 0, step);
  const top = projectTabletopVertex(prop.x, prop.y, prop.height, step);
  const r = prop.radius;
  const ry = r * TABLETOP_DEPTH;
  const variant = prop.variant % SCENERY_TANK_TOPS.length;
  const band = top.y + (at.y - top.y) * 0.42;
  return (
    <g>
      <path
        d={`M${n(at.x - r)} ${n(top.y)}L${n(at.x - r)} ${n(at.y)}A${n(r)} ${n(ry)} 0 0 0 ${n(at.x + r)} ${n(at.y)}L${n(at.x + r)} ${n(top.y)}Z`}
        fill={`url(#${sceneryCylinderGradientId(variant)})`}
      />
      <path
        d={`M${n(at.x - r)} ${n(band)}A${n(r)} ${n(ry)} 0 0 0 ${n(at.x + r)} ${n(band)}`}
        fill="none"
        stroke={SCENERY_TANK_BAND}
        strokeWidth={0.7}
      />
      <ellipse
        cx={n(at.x)}
        cy={n(top.y)}
        rx={n(r)}
        ry={n(ry)}
        fill={SCENERY_TANK_TOPS[variant]}
      />
    </g>
  );
}

function Prop({
  prop,
  step,
}: {
  prop: ISceneryProp;
  step: number;
}): React.ReactElement {
  switch (prop.kind) {
    case SceneryPropKind.Building:
      return (
        <g>
          <Faces faces={buildingFaces(prop, step)} />
        </g>
      );
    case SceneryPropKind.Block:
      return (
        <g>
          <Faces faces={blockFaces(prop, step)} />
        </g>
      );
    case SceneryPropKind.Tank:
      return <Tank prop={prop} step={step} />;
    case SceneryPropKind.Tree: {
      const at = projectTabletopVertex(prop.x, prop.y, 0, step);
      const scale = (prop.height * 0.8) / SCENERY_TREE_SYMBOL_HEIGHT;
      // Never mirror: symbols are lit from the screen's upper left.
      // Groves vary by species, height and spacing instead.
      return (
        <use
          href={`#${sceneryTreeId(prop.variant)}`}
          transform={`translate(${n(at.x)} ${n(at.y)}) scale(${n(scale)})`}
          stroke="none"
        />
      );
    }
    case SceneryPropKind.Rock: {
      const at = projectTabletopVertex(prop.x, prop.y, 0, step);
      return (
        <use
          href={`#${sceneryRockId(prop.variant)}`}
          transform={`translate(${n(at.x)} ${n(at.y)}) scale(${n(prop.radius)} ${n(prop.height)})`}
          stroke="none"
        />
      );
    }
  }
}

export const TabletopScenery = React.memo(function TabletopScenery({
  hex,
  terrain,
  projection,
  occupied,
  subdued = false,
}: ITabletopSceneryProps): React.ReactElement | null {
  const step = projection.rotationStep;
  const plan = React.useMemo(
    () => buildSceneryPlan({ hex, terrain, occupied, subdued }),
    [hex, terrain, occupied, subdued],
  );
  const ordered = React.useMemo(
    () =>
      [...plan.props].sort(
        (a, b) => sceneryDepth(a, step) - sceneryDepth(b, step),
      ),
    [plan, step],
  );
  if (ordered.length === 0) return null;
  return (
    <g
      data-testid="tabletop-scenery"
      pointerEvents="none"
      aria-hidden="true"
      opacity={plan.subdued ? SUBDUED_OPACITY : undefined}
    >
      <g
        transform={projection.upright}
        stroke={EDGE_INK}
        strokeWidth={0.3}
        strokeLinejoin="round"
      >
        <g stroke="none">
          {ordered.map((prop, index) =>
            isBoxProp(prop) ? (
              <polygon
                key={`cast-${index}`}
                points={footprintShadow(prop, step)}
                fill={SCENERY_SHADOW}
                fillOpacity={0.24}
              />
            ) : null,
          )}
          {ordered.map((prop, index) => (
            <ContactShadow key={`contact-${index}`} prop={prop} step={step} />
          ))}
        </g>
        {ordered.map((prop, index) => (
          <Prop key={index} prop={prop} step={step} />
        ))}
      </g>
    </g>
  );
});
