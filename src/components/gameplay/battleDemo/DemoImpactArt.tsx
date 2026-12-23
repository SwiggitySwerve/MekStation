/** Seekable contact art. Each spark follows a fixed launch vector, gravity
 * and fade. No timers, animation queues, random seeds or external assets.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import React, { useId } from 'react';

import type { IPoint } from './demoShotGeometry';

import { clampDemoFraction as clamp } from './demoPlaybackModel';
import { DEMO_IMPACT_PROGRESS, DemoImpact } from './types';

interface IImpactProps {
  readonly impact: DemoImpact;
  readonly at: IPoint;
  readonly progress: number;
}

function Sparks({
  age,
  engine,
}: {
  readonly age: number;
  readonly engine: boolean;
}): React.ReactElement {
  return (
    <g strokeLinecap="round">
      {Array.from({ length: engine ? 26 : 14 }, (_, i) => {
        const angle = i * 2.39996;
        const speed = (engine ? 100 : 59) * (0.67 + 0.39 * Math.sin(i * 37.13));
        const vx = Math.cos(angle) * speed;
        const vy = Math.sin(angle) * speed * 0.72 - speed * 0.43;
        const time = age * (1 + 0.24 * Math.cos(angle));
        const past = Math.max(0, time - 0.09);
        const y = (t: number) => t * (vy + (engine ? 74 : 44) * t);
        const debris = engine && i % 3 === 0;
        return (
          <g key={i} data-spark={i} opacity={1 - clamp((time - 0.34) / 0.57)}>
            <line
              x1={vx * past}
              y1={y(past)}
              x2={vx * time}
              y2={y(time)}
              stroke={i % 2 ? '#ffa43a' : '#fff5be'}
              strokeWidth={debris ? 2.6 : 1.6}
            />
            {debris && (
              <path
                d="M-3 -2 2 -3 4 0 1 2 -3 1Z"
                fill="#312d34"
                stroke="#ffbd60"
                strokeWidth=".9"
                transform={
                  'translate(' +
                  vx * time +
                  ' ' +
                  y(time) +
                  ') rotate(' +
                  (i * 40 + time * 315) +
                  ')'
                }
              />
            )}
          </g>
        );
      })}
    </g>
  );
}

function Discharge({ age }: { readonly age: number }): React.ReactElement {
  return (
    <g data-discharge="" opacity={1 - clamp((age - 0.55) / 0.45)} fill="none">
      {[0, 72, 144, 216, 288].map((angle, i) => {
        const tail = 14 + age * 18 + 3 * Math.sin(i * 9 + age * 18);
        const d =
          'M0 0 L' +
          tail * 0.42 +
          ' -4 ' +
          tail * 0.33 +
          ' 3 ' +
          tail * 0.76 +
          ' 0 ' +
          tail * 0.69 +
          ' 5 ' +
          tail +
          ' -2';
        return (
          <g key={angle} transform={'rotate(' + (angle + age * 20) + ')'}>
            <path d={d} stroke="#5854ee" strokeWidth="4.2" />
            <path d={d} stroke="#b7faff" strokeWidth="1.7" />
          </g>
        );
      })}
    </g>
  );
}

function ReactorBloom({
  age,
  fire,
  smoke,
}: {
  readonly age: number;
  readonly fire: string;
  readonly smoke: string;
}): React.ReactElement {
  const wave = 1 - (1 - age) ** 3;
  const extent = 8 + wave * 75;
  return (
    <>
      <g
        data-shockwave=""
        fill="none"
        opacity={1 - clamp(age * 1.5)}
        transform="translate(0 17)"
      >
        <ellipse
          rx={extent}
          ry={extent * 0.56}
          stroke="#ffd888"
          strokeWidth={6 - 5 * age}
        />
        <ellipse
          rx={extent * 0.85}
          ry={extent * 0.48}
          stroke="#fffce0"
          strokeWidth="1.4"
        />
      </g>
      <g opacity={clamp(age * 5) * (1 - clamp((age - 0.69) / 0.31))}>
        {Array.from({ length: 8 }, (_, i) => {
          const spread = 21 * Math.sin(2.4 * i);
          const rise = age * (31 + (i % 4) * 12);
          return (
            <circle
              key={i}
              cx={spread * wave + age * 9}
              cy={5 - rise}
              r={8 + age * (19 + i)}
              fill={smoke}
            />
          );
        })}
      </g>
      <g opacity={1 - clamp((age - 0.25) / 0.53)}>
        {Array.from({ length: 7 }, (_, i) => {
          const angle = (i * Math.PI * 2) / 7;
          const expansion = clamp(age * 4);
          return (
            <circle
              key={i}
              cx={Math.cos(angle) * 22 * expansion}
              cy={(Math.sin(angle) * 17 - 11) * expansion}
              r={expansion * (19 + 6 * Math.sin(i * 13))}
              fill={fire}
            />
          );
        })}
      </g>
    </>
  );
}

export function DemoImpactArt({
  impact,
  at,
  progress,
}: IImpactProps): React.ReactElement | null {
  const prefix = useId();
  const engine = impact === DemoImpact.Engine;
  const internal = impact === DemoImpact.Internal;
  const age =
    (progress - DEMO_IMPACT_PROGRESS) /
    (engine ? 1 - DEMO_IMPACT_PROGRESS : internal ? 0.4 : 0.28);
  if (impact === DemoImpact.Miss || age < 0 || age >= 1) return null;
  const fade = 1 - clamp(age * 1.43);
  const flash = 1 - clamp(age * 3.5);
  const fire = 'url(#' + prefix + '-fire)';
  return (
    <g
      data-demo-impact={impact}
      transform={'translate(' + at.x + ' ' + at.y + ')'}
    >
      <defs>
        <radialGradient id={prefix + '-fire'} cx="48%" cy="45%" r="55%">
          <stop offset="0" stopColor="#ffffed" />
          <stop offset=".27" stopColor="#ffeb80" />
          <stop offset=".64" stopColor="#ff7c21" stopOpacity=".95" />
          <stop offset=".86" stopColor="#ef3617" stopOpacity=".61" />
          <stop offset="1" stopColor="#9c2310" stopOpacity="0" />
        </radialGradient>
        {engine && (
          <radialGradient id={prefix + '-smoke'} fx=".28" fy=".2">
            <stop offset="0" stopColor="#baa08b" stopOpacity=".89" />
            <stop offset=".59" stopColor="#424450" stopOpacity=".81" />
            <stop offset="1" stopColor="#141a25" stopOpacity="0" />
          </radialGradient>
        )}
      </defs>
      {engine && (
        <ReactorBloom
          age={age}
          fire={fire}
          smoke={'url(#' + prefix + '-smoke)'}
        />
      )}
      <circle
        r={engine ? 14 + 27 * (1 - fade) : 10 + 15 * (1 - fade)}
        fill={fire}
        opacity={fade}
      />
      {internal && <Discharge age={age} />}
      <path
        d="M-36 0 -6 -3 -13 -15 -2 -5 2 -26 5 -5 18 -12 7 -2 34 0 6 3 10 12 2 4 -1 18 -4 4 -16 9 -7 2Z"
        fill="#fffde6"
        transform={'scale(' + (engine ? 1.3 : 0.83) + ')'}
        opacity={flash}
      />
      <Sparks age={age} engine={engine} />
    </g>
  );
}
