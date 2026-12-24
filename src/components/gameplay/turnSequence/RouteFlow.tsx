import React from 'react';

import styles from '../effects/boardMotion.module.css';
import { MotionClip } from '../effects/MotionClip';

interface IPoint {
  readonly x: number;
  readonly y: number;
}

const fmt = (n: number) => Number(n.toFixed(2));

/**
 * Dashes running along a route. Each straight leg has its own dashed line,
 * which slides by one dash period behind a clip the size of the leg. The dash
 * phase carries on from leg to leg. boardMotion.module.css says why the line
 * moves and not its dash offset.
 */
export function RouteFlow({
  points,
  dash,
  seconds,
  width,
  trim,
  stroke,
  opacity,
}: {
  readonly points: readonly IPoint[];
  /** Dash and gap lengths, in pairs. */
  readonly dash: readonly number[];
  readonly seconds: number;
  readonly width: number;
  /** Length left out at both ends of the route, where other marks cover it. */
  readonly trim?: number;
  readonly stroke: string;
  readonly opacity?: number;
}): React.ReactElement {
  const period = dash.reduce((sum, n) => sum + n, 0);
  let run = 0;
  const legs = points.slice(1).map((b, i) => {
    const a = points[i];
    const start = run;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    run += length;
    return { a, b, start, length };
  });
  return (
    <g
      data-flow=""
      fill="none"
      stroke={stroke}
      strokeWidth={width}
      strokeLinecap="round"
      strokeDasharray={dash.join(' ')}
      opacity={opacity}
    >
      {legs.map(({ a, b, start, length }, i) => {
        // Untrimmed ends get room for their round caps. Inner ends do not, so
        // that legs do not overlap at a bend.
        const end = trim === undefined ? width / 2 : -trim;
        const before = i === 0 ? end : 0;
        const after = i === legs.length - 1 ? end : 0;
        const visible = fmt(before + length + after);
        if (visible <= 0) return null;
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        return (
          <g
            key={i}
            transform={`translate(${fmt(a.x)} ${fmt(a.y)}) rotate(${fmt(angle)})`}
          >
            <MotionClip
              x={-before}
              y={-width}
              width={visible}
              height={width * 2}
            >
              <line
                className={styles.flow}
                x1={fmt(-(start % period) - period)}
                x2={fmt(length + width)}
                style={
                  {
                    '--flow-period': `${period}px`,
                    '--flow-seconds': `${seconds}s`,
                  } as React.CSSProperties
                }
              />
            </MotionClip>
          </g>
        );
      })}
    </g>
  );
}
