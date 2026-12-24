import React from 'react';

import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';

import { CustomizerLoadingSkeleton } from '../CustomizerLoadingSkeleton';

/** Mount inside the family's provider so the pending diagram uses its real state. */
export function CustomizerCatalogBoundary({
  family,
  tabs,
  diagram,
  readOnly,
  children,
}: {
  family: string;
  tabs: readonly { id: string; label: string }[];
  diagram: React.ReactNode;
  readOnly?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const { status, error, retry } = useEquipmentRegistry();
  if (status === 'ready') return <>{children}</>;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      {status === 'failed' && (
        <Notice
          className="m-4"
          action={
            <Button type="button" variant="primary" onClick={retry}>
              Retry equipment catalog
            </Button>
          }
        >
          Equipment catalog unavailable: {error?.message}
        </Notice>
      )}
      <CustomizerLoadingSkeleton
        label={
          status === 'failed' ? `${family} unavailable` : `Loading ${family}`
        }
        family={family}
        tabs={tabs}
        diagram={diagram}
        readOnly={readOnly}
      />
    </div>
  );
}
