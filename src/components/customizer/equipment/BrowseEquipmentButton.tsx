import React from 'react';

import { Button } from '@/components/ui/Button';

/** Opens the equipment catalog from a loadout tray. */
export function BrowseEquipmentButton({
  onClick,
}: {
  onClick: () => void;
}): React.ReactElement {
  return (
    <Button type="button" onClick={onClick} className="mx-2 shrink-0">
      Browse Equipment
    </Button>
  );
}
