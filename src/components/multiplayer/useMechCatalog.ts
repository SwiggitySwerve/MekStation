import { useEffect, useMemo, useState } from 'react';

import type { IUnitIndexEntry } from '@/services/core/types';

import { useCanonicalUnitCatalog } from '@/components/gameplay/UnitPicker.parts';

import type { IMechCatalog } from './MechPickerDialog';

/**
 * The 'Mechs of the catalog with their Battle Value. The list comes first;
 * the server calculates the values and they follow. Without them the list
 * still works, only no value is shown.
 */
export function useMechCatalog(): IMechCatalog {
  const { catalog, isLoading, loadError } = useCanonicalUnitCatalog();
  const [values, setValues] = useState<ReadonlyMap<string, number | undefined>>(
    new Map(),
  );
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch('/api/catalog', { signal: controller.signal });
        const { data = [] } = (await res.json()) as {
          data?: readonly Pick<IUnitIndexEntry, 'id' | 'bv'>[];
        };
        if (!controller.signal.aborted)
          setValues(new Map(data.map(({ id, bv }) => [id, bv])));
      } catch {
        // The list goes on without values.
      }
    })();
    return () => controller.abort();
  }, []);
  const mechs = useMemo(
    () => catalog.map((mech) => ({ ...mech, bv: values.get(mech.id) })),
    [catalog, values],
  );
  return { catalog: mechs, isLoading, loadError };
}
