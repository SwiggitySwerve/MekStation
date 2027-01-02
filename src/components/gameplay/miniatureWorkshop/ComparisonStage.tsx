import React from 'react';

import type { IMiniatureLoadout } from './loadout/types';

import { ModelEnlargement, useModelDrag } from './ModelEnlargement';
import { ModelRotation } from './ModelRotation';

export function useStudioClearance(pinOnPhone: boolean): {
  frame: React.RefObject<HTMLDivElement | null>;
  comparisonRegion: React.RefObject<HTMLElement | null>;
} {
  const frame = React.useRef<HTMLDivElement>(null);
  const comparisonRegion = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const panel = comparisonRegion.current;
    const studioFrame = frame.current;
    if (
      !pinOnPhone ||
      !panel ||
      !studioFrame ||
      typeof ResizeObserver === 'undefined'
    )
      return;
    // Captions wrap as the design, font and screen width change. Leave the
    // same clearance for keyboard focus, Paint and the stock controls.
    const measure = () =>
      panel.style.setProperty(
        '--measured-studio',
        studioFrame.offsetHeight + 'px',
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(studioFrame);
    return () => {
      observer.disconnect();
      panel.style.removeProperty('--measured-studio');
    };
  }, [pinOnPhone]);
  return { frame, comparisonRegion };
}

interface IComparisonPanel {
  readonly id: string;
  readonly label: string;
  readonly model: React.ReactNode;
}

/** The original, map and studio views share a drag surface and rotation. */
export function ComparisonStage({
  frameRef,
  notice,
  design,
  loaded,
  loadout,
  angle,
  rotate,
  reference,
  candidate,
  children,
}: {
  readonly frameRef: React.Ref<HTMLDivElement>;
  readonly notice?: React.ReactNode;
  /** Only a single studio view offers enlargement. */
  readonly design?: string;
  readonly loaded: boolean;
  readonly loadout: IMiniatureLoadout;
  readonly angle: number;
  readonly rotate: (value: number) => void;
  readonly reference?: IComparisonPanel;
  readonly candidate: IComparisonPanel;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const rotation = { angle, rotate, step: 60 };
  const drag = useModelDrag(angle, rotate);
  const panels = reference ? [reference, candidate] : [candidate];
  const pinnedDesign = loaded ? design : undefined;
  return (
    <div
      ref={frameRef}
      className={
        pinnedDesign
          ? 'max-sm:not-short-screen:sticky relative max-sm:top-0 max-sm:z-10'
          : 'relative'
      }
    >
      <div
        className={[
          'border-tactical-border bg-surface-deep grid cursor-grab touch-pan-y border-t px-1 select-none active:cursor-grabbing',
          reference ? 'grid-cols-2 pb-3' : 'grid-cols-1 pb-1 sm:pb-3',
        ].join(' ')}
        {...drag}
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
              className={`text-tactical-text-secondary mt-1 max-w-full text-center text-sm break-words ${reference ? '' : 'order-first sm:order-last'} ${pinnedDesign ? 'max-sm:max-w-[calc(100%-6rem)]' : ''}`}
            >
              {pinnedDesign && (
                <span className="flex flex-wrap items-baseline justify-center gap-x-2 sm:hidden">
                  <span className="border-edge-press border-r pr-2">
                    Workshop
                  </span>
                  <span className="text-text-theme-primary font-semibold">
                    {pinnedDesign}
                  </span>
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
      {design && (
        <div className="absolute top-1 right-1 sm:top-3 sm:right-3">
          <ModelEnlargement
            key={design}
            title={design}
            available={loaded}
            notice={notice}
            loadout={loadout}
            {...rotation}
          >
            {candidate.model}
          </ModelEnlargement>
        </div>
      )}
      <div className="bg-surface-deep border-tactical-border border-b px-3 pb-1 sm:px-4 sm:pb-3">
        <ModelRotation {...rotation} label="Rotate Models" />
      </div>
    </div>
  );
}
