import React from 'react';

/** @spec openspec/specs/multi-unit-tabs/spec.md */
export function BrowseEquipmentButton({
  onClick,
}: {
  onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className="bg-surface-base text-accent border-accent/50 hover:bg-accent/10 focus-visible:outline-accent h-[45px] shrink-0 border-t border-l !px-2 text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 md:rounded-md md:border md:!px-3"
    >
      Browse Equipment
    </button>
  );
}
