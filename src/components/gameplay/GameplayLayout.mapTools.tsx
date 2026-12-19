/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import React from 'react';

/** Framed sessions retain their floating history button. */
export function GameplayMapTools({
  eventLog,
}: {
  readonly eventLog: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      className="bg-surface-deep/75 text-text-theme-primary border-border-theme absolute top-4 left-4 z-10 flex items-center rounded-lg border shadow-sm backdrop-blur-sm"
      data-map-fit-inset
    >
      {eventLog}
    </div>
  );
}
