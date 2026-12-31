/** The two views of the generated map part: one map, or a sheet of many. */
import React from 'react';

export type MapView = 'one' | 'many';

const VIEWS = [
  ['one', 'One Map'],
  ['many', 'Many Maps'],
] as const;

export function MapViewSwitch({
  view,
  onChange,
  className = '',
}: {
  readonly view: MapView;
  readonly onChange: (view: MapView) => void;
  readonly className?: string;
}): React.ReactElement {
  return (
    <div
      role="group"
      aria-label="Maps Shown"
      className={`ring-edge-press rounded-control inline-flex ring-1 ring-inset ${className}`}
    >
      {VIEWS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          onClick={() => onChange(id)}
          className="focus-visible:ring-accent rounded-control text-text-theme-secondary hover:text-text-theme-primary aria-pressed:border-accent aria-pressed:bg-accent/15 aria-pressed:text-accent min-h-8 border border-transparent px-3 text-sm whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11"
        >
          {label}
        </button>
      ))}
    </div>
  );
}
