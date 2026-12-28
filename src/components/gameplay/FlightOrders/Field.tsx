import React from 'react';

/** A control under its drawn caption; the control names itself for readers. */
export function Field({
  caption,
  children,
}: {
  readonly caption: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-0.5" data-flight-field>
      <span aria-hidden="true" className="text-tactical-text-secondary text-xs">
        {caption}
      </span>
      {children}
    </div>
  );
}
