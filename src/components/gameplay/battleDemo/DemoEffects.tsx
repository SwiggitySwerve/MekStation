/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import React, { useMemo } from 'react';

import {
  useTabletopProjection,
  useTabletopSpacing,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatureContext';
import { ContactCue } from './DemoContact';
import { DemoFlight } from './DemoFlight';
import { DemoImpactArt } from './DemoImpactArt';
import { demoShotGeometry, type IDemoShotGeometry } from './demoShotGeometry';
import { demoVolleyLayout, RESULT_RADIUS } from './demoVolleyLayout';
import {
  DemoImpact,
  DEMO_IMPACT_PROGRESS,
  demoResultProgress,
  type IDemoClock,
  type IDemoStep,
} from './types';
import { useDemoProgress } from './useDemoPlayback';

export { DemoLossBadges } from './DemoContact';

interface IDemoEffectsProps {
  readonly step: IDemoStep;
  readonly clock: IDemoClock;
  readonly reducedMotion: boolean;
}

export function DemoEffects(
  props: IDemoEffectsProps,
): React.ReactElement | null {
  const projection = useTabletopProjection();
  const spacing = useTabletopSpacing();
  const miniatures = useBattleMiniatures();
  const geometry = useMemo(
    () =>
      demoShotGeometry(
        props.step,
        projection,
        spacing,
        props.step.shot,
        miniatures,
      ),
    [props.step, projection, spacing, miniatures],
  );
  if (props.step.declaration || props.step.melee?.attack)
    return <ContactCue {...props} />;
  if (!geometry && !props.step.volley) return null;
  return (
    <g
      data-demo-effects=""
      pointerEvents="none"
      aria-hidden="true"
      transform={projection?.upright}
    >
      {geometry ? (
        <ShotFrame {...props} geometry={geometry} />
      ) : (
        <VolleyFrame {...props} />
      )}
    </g>
  );
}

// The lock settles all shots together. Keep the paths visible until the
// viewer advances, without replaying any individual impact or damage twice.
function VolleyFrame({ step, clock }: IDemoEffectsProps) {
  const projection = useTabletopProjection();
  const spacing = useTabletopSpacing();
  const miniatures = useBattleMiniatures();
  const traces = useMemo(
    () => demoVolleyLayout(step, projection, spacing, miniatures),
    [projection, spacing, step, miniatures],
  );
  const progress = useDemoProgress(clock);
  if (progress < demoResultProgress(step)) return null;
  return (
    <g>
      {traces.map(({ geometry, shot, lane, mark, leader }) => {
        const { attackerId, targetId, weaponId, hit } = shot.payload;
        return (
          <g
            key={attackerId + '/' + weaponId}
            data-volley-shot=""
            data-attacker-id={attackerId}
            data-target-id={targetId}
            data-weapon-id={weaponId}
          >
            <g data-volley-lane="" transform={`translate(${lane.x} ${lane.y})`}>
              <ShotTrace geometry={geometry} dashed={!hit} />
            </g>
            {leader && (
              <path
                d={`M${mark.x} ${mark.y}L${leader.x} ${leader.y}`}
                stroke={geometry.effect.color}
                strokeWidth={1.5}
                fill="none"
              />
            )}
            <g
              data-volley-outcome={hit ? 'hit' : 'miss'}
              transform={`translate(${mark.x} ${mark.y})`}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle
                r={RESULT_RADIUS}
                fill="#081321"
                stroke={geometry.effect.color}
              />
              <path
                d={RESULT_MARKS[shot.impact]}
                fill="none"
                stroke="#f8fafc"
                transform="scale(.78)"
              />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Leave an outlined, directional path even on green ground. The chevron
 * sits back from the endpoint to clear the explosion or static glyph. */
function ShotTrace({
  geometry: { origin, end, effect },
  dashed,
}: {
  readonly geometry: IDemoShotGeometry;
  readonly dashed?: boolean;
}) {
  const dx = end.x - origin.x;
  const dy = end.y - origin.y;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const inset = Math.min(38, Math.hypot(dx, dy) * 0.28);
  const line = {
    x1: origin.x,
    y1: origin.y,
    x2: end.x,
    y2: end.y,
    vectorEffect: 'non-scaling-stroke',
  };
  return (
    <g data-shot-trace="" fill="none">
      <line {...line} stroke="#081321" strokeWidth={4} opacity={0.85} />
      <line
        {...line}
        stroke={effect.color}
        strokeWidth={1.8}
        strokeDasharray={dashed ? '6 5' : undefined}
      />
      <path
        data-shot-head=""
        transform={`translate(${end.x} ${end.y}) rotate(${angle})`}
        d={`M${-inset} 0l-12 -6 3 6 -3 6Z`}
        fill={effect.color}
        stroke="#081321"
        strokeLinejoin="round"
        strokeWidth={2}
      />
    </g>
  );
}

function ShotFrame({
  step,
  clock,
  reducedMotion,
  geometry,
}: IDemoEffectsProps & {
  readonly geometry: IDemoShotGeometry;
}): React.ReactElement | null {
  const progress = useDemoProgress(clock);
  if (!step.shot) return null;
  const landed = progress >= DEMO_IMPACT_PROGRESS;
  const { end, effect } = geometry;
  return (
    <>
      {(landed || reducedMotion) && (
        <ShotTrace geometry={geometry} dashed={reducedMotion} />
      )}
      {reducedMotion ? (
        landed && (
          <g stroke={effect.color} strokeWidth="2.5">
            <circle
              cx={end.x}
              cy={end.y}
              r="13"
              fill="#0b1623"
              fillOpacity="0.8"
            />
            <g
              data-static-result={step.shot.impact}
              transform={`translate(${end.x} ${end.y})`}
              fill="none"
              stroke="#f8fafc"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={RESULT_MARKS[step.shot.impact]} />
            </g>
          </g>
        )
      ) : (
        <>
          <DemoFlight
            geometry={geometry}
            progress={progress}
            durationMs={step.durationMs}
          />
          <DemoImpactArt
            impact={step.shot.impact}
            progress={progress}
            at={end}
          />
        </>
      )}
    </>
  );
}

// A passing round, intact armor, a fracture and a destroyed target.
const RESULT_MARKS: Readonly<Record<DemoImpact, string>> = {
  [DemoImpact.Miss]: 'M-7 0H7 M2 -5L7 0L2 5',
  [DemoImpact.Armor]: 'M0 -7L6 -4V0Q6 5 0 8Q-6 5 -6 0V-4Z',
  [DemoImpact.Internal]: 'M3 -8L-4 0H4L-3 8',
  [DemoImpact.Engine]: 'M-6 -6L6 6M-6 6L6 -6',
};
