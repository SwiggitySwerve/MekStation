/** Light and projectile paths sampled at the current playhead position.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import React, { useId } from 'react';

import type { IDemoShotGeometry, IPoint } from './demoShotGeometry';

import { clampDemoFraction as clamp } from './demoPlaybackModel';
import { DEMO_IMPACT_PROGRESS } from './types';

interface IFlightProps {
  readonly geometry: IDemoShotGeometry;
  readonly progress: number;
  readonly durationMs: number;
}

function interpolate(start: IPoint, end: IPoint, t: number): IPoint {
  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t,
  };
}

/** A continuous strand with a fixed start and a moving wave envelope. */
function arc(from: IPoint, to: IPoint, t: number, offset: number): string {
  const a = Math.atan2(to.y - from.y, to.x - from.x);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const segments = Math.max(4, Math.ceil(length / 9));
  let d = 'M' + from.x + ' ' + from.y;
  for (let j = 1; j <= segments; j++) {
    const k = j / segments;
    const p = interpolate(from, to, k);
    const width = Math.sin(Math.PI * k) * Math.min(length / 6, 9);
    const sway =
      width *
      (Math.sin(10 * k + offset + t * 17) +
        0.41 * Math.cos(23 * j + offset - t * 30));
    d += ' L' + (p.x - Math.sin(a) * sway) + ' ' + (p.y + Math.cos(a) * sway);
  }
  return d;
}

function Lance({ geometry, progress }: IFlightProps): React.ReactElement {
  const { origin, end, effect } = geometry;
  const electric = effect.category === 'energy';
  const phase = clamp((progress - 0.16) / (DEMO_IMPACT_PROGRESS - 0.16));
  const tip = interpolate(origin, end, electric ? phase * phase : phase);
  const tail = interpolate(
    origin,
    end,
    electric ? Math.max(0, phase * phase - 0.41) : 0,
  );
  const fade = 1 - clamp((progress - DEMO_IMPACT_PROGRESS) / 0.14);
  const line = { x1: tail.x, y1: tail.y, x2: tip.x, y2: tip.y };
  return (
    <g data-projectile="0" opacity={fade} strokeLinecap="round" fill="none">
      <line
        {...line}
        stroke={electric ? '#6366f1' : effect.color}
        strokeWidth={electric ? 21 : 13}
        opacity={0.22}
      />
      <line {...line} stroke={effect.color} strokeWidth={electric ? 8 : 5} />
      <line
        {...line}
        stroke={effect.impactColor}
        strokeWidth={electric ? 3 : 1.7}
      />
      {electric && (
        <>
          <path
            d={arc(tail, tip, progress, 0)}
            stroke="#8be8ff"
            strokeWidth="2.7"
          />
          <path
            d={arc(tail, tip, progress, Math.PI)}
            stroke="#dfddff"
            strokeWidth="1.35"
          />
          <circle cx={tip.x} cy={tip.y} r="9" fill="#7297ff" opacity=".72" />
        </>
      )}
      <circle
        cx={tip.x}
        cy={tip.y}
        r={electric ? 4.8 : 3}
        fill={effect.impactColor}
      />
    </g>
  );
}

function Round({
  geometry,
  progress,
  durationMs,
  index,
}: IFlightProps & { readonly index: number }): React.ReactElement | null {
  const { origin, effect } = geometry;
  const end = geometry.destinations[index];
  const missile = effect.primitive === 'missile';
  const count = effect.projectileCount;
  const offset = index - (count - 1) / 2;
  const delay =
    Math.min(effect.staggerMs / durationMs, 0.14 / Math.max(1, count - 1)) *
    index;
  const takeOff = missile ? 0.09 : 0.22;
  const t = (progress - takeOff - delay) / (DEMO_IMPACT_PROGRESS - takeOff);
  if (t < 0 || t > 1.34) return null;

  const cross = Math.atan2(end.y - origin.y, end.x - origin.x) + Math.PI / 2;
  const spread = offset * (missile ? Math.min(10, 72 / count) : 1.8);
  const point = (u: number) => {
    const p = interpolate(origin, end, u);
    const lift = 4 * u * (1 - u);
    // A vertical arc plus a fan perpendicular to the line of sight preserves
    // separation even when the entire salvo travels up the camera column.
    return {
      x: p.x + lift * spread * Math.cos(cross),
      y:
        p.y +
        lift *
          (spread * Math.sin(cross) - (missile ? 35 + 5 * (index % 3) : 0)),
    };
  };
  const head = point(clamp(t));
  const back = point(clamp(t - (missile ? 0.32 : 0.17)));
  const middle = point((clamp(t) + clamp(t - (missile ? 0.32 : 0.17))) / 2);
  const path =
    'M' +
    back.x +
    ' ' +
    back.y +
    ' Q' +
    (middle.x * 2 - (head.x + back.x) / 2) +
    ' ' +
    (middle.y * 2 - (head.y + back.y) / 2) +
    ' ' +
    head.x +
    ' ' +
    head.y;
  const core = point(clamp(t - (missile ? 0.045 : 0.1)));
  return (
    <g
      data-projectile={index}
      opacity={1 - clamp((t - 1) / 0.34)}
      strokeLinecap="round"
      fill="none"
    >
      <path
        d={path}
        stroke={missile ? '#fef3c7' : effect.color}
        strokeWidth={missile ? 4.5 : 8}
        opacity={missile ? 0.3 : 0.32}
      />
      <path d={path} stroke={effect.color} strokeWidth={missile ? 1.45 : 4.2} />
      <line
        x1={core.x}
        y1={core.y}
        x2={head.x}
        y2={head.y}
        stroke={effect.impactColor}
        strokeWidth={missile ? 2.8 : 2}
      />
      <circle
        cx={head.x}
        cy={head.y}
        r={missile ? 2.2 : 3.6}
        fill={missile ? '#ff8a31' : effect.impactColor}
      />
    </g>
  );
}

export function DemoFlight(props: IFlightProps): React.ReactElement | null {
  const { progress, geometry } = props;
  const { origin, effect } = geometry;
  const glowId = useId();
  const beam = effect.primitive === 'laser';
  if (progress < 0.035 || progress >= 0.74) return null;
  const flash =
    clamp((progress - 0.035) / 0.12) *
    (1 - clamp((progress - (beam ? 0.42 : 0.26)) / 0.18));
  return (
    <g data-demo-flight={effect.category}>
      <defs>
        <radialGradient id={glowId}>
          <stop offset="0%" stopColor={effect.impactColor} />
          <stop offset="19%" stopColor={effect.color} />
          <stop offset="100%" stopColor={effect.color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <g
        transform={'translate(' + origin.x + ' ' + origin.y + ')'}
        opacity={flash}
      >
        <circle r={8 + flash * 18} fill={'url(#' + glowId + ')'} />
        <path
          d="M-17 0 -3 -2 0 -11 2 -2 17 0 2 2 0 11 -2 2Z"
          fill={effect.impactColor}
        />
      </g>
      {beam ? (
        <Lance {...props} />
      ) : (
        Array.from({ length: effect.projectileCount }, (_, i) => (
          <Round key={i} {...props} index={i} />
        ))
      )}
    </g>
  );
}
