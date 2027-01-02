import React, { useRef } from 'react';

import { ModelRotation } from './ModelRotation';

interface IComparisonPanel {
  readonly id: string;
  readonly label: string;
  readonly model: React.ReactNode;
}

/** The original, map and studio views share a drag surface and rotation. */
export function ComparisonStage({
  pinnedDesign,
  angle,
  rotate,
  reference,
  candidate,
  children,
}: {
  /** On phones, keep a single loaded design and its controls together while scrolling. */
  readonly pinnedDesign?: string;
  readonly angle: number;
  readonly rotate: (value: number) => void;
  readonly reference?: IComparisonPanel;
  readonly candidate: IComparisonPanel;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const drag = useRef<{ x: number; initial: number; pointer: number } | null>(
    null,
  );
  const panels = reference ? [reference, candidate] : [candidate];
  return (
    <div
      className={
        pinnedDesign
          ? 'max-sm:not-short-screen:sticky max-sm:top-0 max-sm:z-10'
          : undefined
      }
    >
      <div
        className={[
          'border-tactical-border bg-surface-deep grid cursor-grab touch-pan-y border-t px-1 select-none active:cursor-grabbing',
          reference ? 'grid-cols-2 pb-3' : 'grid-cols-1 pb-1 sm:pb-3',
        ].join(' ')}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            x: event.clientX,
            initial: angle,
            pointer: event.pointerId,
          };
        }}
        onPointerMove={(event) => {
          const data = drag.current;
          if (data?.pointer === event.pointerId)
            rotate(
              data.initial +
                (360 * (event.clientX - data.x)) /
                  event.currentTarget.clientWidth,
            );
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        {panels.map((panel) => (
          <figure
            key={panel.id}
            className="relative flex min-w-0 flex-col items-center"
          >
            <div
              className={
                (reference
                  ? 'h-[clamp(10rem,39vw,21rem)]'
                  : 'h-[var(--studio-height)]') +
                ' w-full sm:h-[clamp(15rem,34vw,24rem)] lg:h-[clamp(15rem,39vh,26rem)]'
              }
            >
              {panel.model}
            </div>
            <figcaption
              className={`text-tactical-text-secondary mt-1 max-w-full text-center text-sm break-words ${reference ? '' : 'order-first sm:order-last'}`}
            >
              {pinnedDesign && (
                <span className="text-text-theme-primary font-semibold sm:hidden">
                  {pinnedDesign}
                </span>
              )}
              <span className={pinnedDesign ? 'hidden sm:inline' : undefined}>
                {panel.label}
              </span>
            </figcaption>
          </figure>
        ))}
        {children}
      </div>
      <div className="bg-surface-deep border-tactical-border border-b px-3 pb-1 sm:px-4 sm:pb-3">
        <ModelRotation
          angle={angle}
          step={60}
          label="Rotate Models"
          rotate={rotate}
        />
      </div>
    </div>
  );
}
