/** The melee contact layer: the contact stroke, impacts and incoming
 * chevrons with the other effects, and the loss badges in the foreground.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import React, { useContext } from 'react';

import {
  TabletopFootprintsContext,
  useTabletopProjection,
  useTabletopScale,
  useTabletopSpacing,
  useTabletopVisibleRect,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatureContext';
import {
  demoContactPoint,
  demoLossBadges,
  type IDemoLossBadge,
  type IDemoLossTarget,
} from './demoContactLayout';
import { DemoImpactArt } from './DemoImpactArt';
import { demoMeleeLosses } from './demoInspectorModel';
import {
  DemoImpact,
  DEMO_IMPACT_PROGRESS,
  type IDemoClock,
  type IDemoStep,
} from './types';
import { useDemoProgress, useDemoResult } from './useDemoPlayback';

export interface IDemoContactProps {
  readonly step: IDemoStep;
  readonly clock: IDemoClock;
  readonly reducedMotion: boolean;
}

/** The units in contact, where the blow lands on each, and every unit
 * that loses armor there (a charging or landing attacker included). */
function useContact(step: IDemoStep) {
  const projection = useTabletopProjection();
  const spacing = useTabletopSpacing();
  const miniatures = useBattleMiniatures();
  const targetId = step.declaration?.targetId ?? step.melee?.targetId;
  const actor = step.before.find((u) => u.token.unitId === step.actorId)?.token;
  const target = step.before.find((u) => u.token.unitId === targetId)?.token;
  if (!actor || !target) return null;
  const from = demoContactPoint(actor, projection, spacing, miniatures);
  const to = demoContactPoint(target, projection, spacing, miniatures);
  const losses = demoMeleeLosses(step).map((loss): IDemoLossTarget => {
    const self = loss.unitId === actor.unitId;
    return {
      token: self ? actor : target,
      amount: loss.amount,
      at: self ? from : to,
      other: self ? to : from,
    };
  });
  return { projection, spacing, miniatures, target, from, to, losses };
}

/** A declaration marks its target without firing. Melee gets a short
 * contact stroke and the same armor impact used in the shot breakdown.
 * At contact every unit that loses armor gets an incoming chevron; its
 * loss badge is drawn by DemoLossBadges above the name plates. */
export function ContactCue({
  step,
  clock,
  reducedMotion,
}: IDemoContactProps): React.ReactElement | null {
  const contact = useContact(step);
  const progress = useDemoProgress(clock);
  if (!contact) return null;
  const { projection, target, from, to, losses } = contact;
  const melee = !!step.melee;
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const distance = Math.max(0, length - 38);
  const fraction = reducedMotion
    ? 1
    : Math.min(
        1,
        Math.max(0, (progress - 0.16) / (DEMO_IMPACT_PROGRESS - 0.16)),
      );
  return (
    <g
      data-testid={melee ? 'demo-melee' : 'demo-target'}
      data-unit-id={target.unitId}
      transform={projection?.upright}
      pointerEvents="none"
      aria-hidden="true"
      className={melee ? 'text-tactical-warning' : 'text-tactical-primary'}
    >
      <g
        stroke="currentColor"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g
          transform={`translate(${from.x},${from.y}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
        >
          <path
            d={`M 18 0 h ${distance}`}
            strokeDasharray={melee ? undefined : '5 7'}
            opacity="0.8"
          />
          {melee && (
            <path
              d="M -6 -6 L 0 0 L -6 6"
              strokeWidth="4"
              transform={'translate(' + (18 + fraction * distance) + ',0)'}
            />
          )}
        </g>
        <g transform={`translate(${to.x},${to.y})`}>
          {[0, 90, 180, 270].map((a) => (
            <path key={a} d="M 10 -20 H 20 V -10" transform={`rotate(${a})`} />
          ))}
        </g>
      </g>
      {losses.map(({ token, at, other }) => (
        // The impact art hides itself before contact; keeping it mounted
        // keeps a rewound frame identical to the first pass.
        <g key={token.unitId}>
          {!reducedMotion && (
            <DemoImpactArt
              impact={DemoImpact.Armor}
              progress={progress}
              at={at}
            />
          )}
          {progress >= DEMO_IMPACT_PROGRESS && (
            <Incoming unitId={token.unitId} at={at} from={other} />
          )}
        </g>
      ))}
    </g>
  );
}

/**
 * Melee armor losses at contact, for the map foreground: drawn above the
 * name plates and placed clear of every plate, model and HUD control the
 * map published (TabletopFootprintsContext), so none is covered. A loss
 * with no free spot gets no badge; the caption states it.
 */
export function DemoLossBadges({
  step,
  clock,
}: {
  readonly step: IDemoStep;
  readonly clock: IDemoClock;
}): React.ReactElement | null {
  const contact = useContact(step);
  const scale = useTabletopScale();
  const viewport = useTabletopVisibleRect();
  const drawn = useContext(TabletopFootprintsContext)?.occupied;
  const landed = useDemoResult(clock, step);
  if (!contact || !landed || !step.melee?.attack) return null;
  const { projection, spacing, miniatures, losses } = contact;
  const badges = demoLossBadges(
    losses,
    step.before.map((unit) => unit.token),
    { projection, spacing, miniatures, scale, viewport, drawn },
  );
  if (!badges.length) return null;
  return (
    <g
      data-demo-loss-layer=""
      transform={projection?.upright}
      pointerEvents="none"
      aria-hidden="true"
      className="text-tactical-warning"
    >
      {badges.map((badge) => (
        <LossBadge key={badge.unitId} badge={badge} />
      ))}
    </g>
  );
}

type Point = { readonly x: number; readonly y: number };

/** A chevron just outside `at`, pointing into it from the side the blow came from. */
function Incoming({
  unitId,
  at,
  from,
}: {
  readonly unitId: string;
  readonly at: Point;
  readonly from: Point;
}): React.ReactElement {
  const angle = (Math.atan2(at.y - from.y, at.x - from.x) * 180) / Math.PI;
  return (
    <path
      data-demo-incoming=""
      data-unit-id={unitId}
      d="M -32 -8 L -24 0 L -32 8"
      transform={`translate(${at.x},${at.y}) rotate(${angle})`}
      stroke="currentColor"
      strokeWidth="3"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

/** Armor lost by one unit, as placed by demoLossBadges: beside the figure,
 * clear of every silhouette, drawn plate and control, inside the visible map. */
function LossBadge({
  badge: { unitId, label, centre, halfWidth, halfHeight, font, corner },
}: {
  readonly badge: IDemoLossBadge;
}): React.ReactElement {
  return (
    <g
      data-demo-loss=""
      data-unit-id={unitId}
      transform={`translate(${centre.x},${centre.y})`}
    >
      <rect
        x={-halfWidth}
        y={-halfHeight}
        width={halfWidth * 2}
        height={halfHeight * 2}
        rx={corner}
        fill="currentColor"
      />
      <text
        className="fill-tactical-surface"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={font}
        fontWeight="700"
      >
        {label}
      </text>
    </g>
  );
}
