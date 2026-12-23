/** @spec openspec/specs/multi-unit-tabs/spec.md */
import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import { Button } from '@/components/ui';
import { isReadOnlyUnitDefinition } from '@/services/units/unitLoaderService/definitionTypes';

import { EditIcon } from './detail.icons';
import { findLibraryEntry } from './findLibraryEntry';

type DesignToOpen =
  | {
      readonly source: 'canonical';
      readonly id: string;
      readonly family: UnitFamily;
      readonly unitType?: string;
    }
  | {
      readonly source: 'custom';
      readonly id: string;
      readonly family?: unknown;
      readonly unitType: string;
    };

export function OpenDesignButton(design: DesignToOpen): React.ReactElement {
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  // Leaving the page while the loader chunk downloads must not open a tab.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const readOnly = isReadOnlyUnitDefinition(design);
  // Edit and Open read-only share the library load; the entry must still be
  // the family this page offered, so Edit never opens a read-only record.
  const openFromLibrary = () => {
    setOpenError(null);
    setOpening(true);
    void findLibraryEntry(design)
      .then(async (entry) => {
        if (!entry || isReadOnlyUnitDefinition(entry) !== readOnly)
          throw new Error('The selected unit is no longer available.');
        const [{ loadUnitIntoTab }, { useTabManagerStore }] = await Promise.all(
          [
            import('@/components/customizer/tabs/useMultiUnitTabsController.helpers'),
            import('@/stores/useTabManagerStore'),
          ],
        );
        return loadUnitIntoTab({
          unit: entry,
          source: design.source,
          createTab: useTabManagerStore.getState().createTab,
          navigateToTab: (tabId) => {
            void router.push(`/customizer/${tabId}/overview`);
          },
          setIsLoadDialogOpen: () => undefined,
          setIsLoadingUnit: setOpening,
          isCurrent: () => mounted.current,
          showToast: (config) => {
            if (config.variant === 'error') setOpenError(config.message);
          },
        });
      })
      .catch(() => {
        if (!mounted.current) return;
        setOpenError(
          design.source === 'canonical'
            ? 'Could not open this unit from the catalog. Reload the page and try again.'
            : 'Could not open this unit from the library. Reload the page and try again.',
        );
        setOpening(false);
      });
  };

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={opening}
        aria-busy={opening}
        onClick={openFromLibrary}
      >
        {opening ? (
          'Opening…'
        ) : readOnly ? (
          'Open read-only'
        ) : (
          <>
            <EditIcon className="mr-1 h-4 w-4" />
            {design.source === 'canonical' ? 'Customize' : 'Edit'}
          </>
        )}
      </Button>
      {openError && (
        <p role="alert" className="text-warning w-full">
          {openError}
        </p>
      )}
    </>
  );
}
