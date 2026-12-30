import React from 'react';

/** A control under its drawn caption; the control names itself for readers. */
export function Field({
  ref,
  caption,
  title,
  children,
}: {
  readonly ref?: React.Ref<HTMLDivElement>;
  readonly caption: string;
  readonly title?: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      ref={ref}
      className="flex flex-col gap-1"
      data-flight-field
      title={title}
    >
      <span aria-hidden="true" className="text-tactical-text-secondary text-xs">
        {caption}
      </span>
      {children}
    </div>
  );
}
