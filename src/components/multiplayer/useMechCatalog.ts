/**
 * The units a hosted match is set up with: the catalog of the family being
 * browsed with the library's own designs first, and the name, weight and
 * Battle Value of each unit already at a seat.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { IUnitIndexEntry } from '@/services/core/types';

import { quickGameTonnage } from '@/lib/battle-session/quickGameTonnage';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import {
  formatUnitReference,
  parseUnitReference,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { isAtHomeDoor } from '@/utils/browserPage';

import type { IMechCatalog } from './MechPickerDialog';

/** What a seat shows of its unit. */
export interface ISeatUnit {
  readonly tonnage: number;
  readonly bv?: number;
}

export interface IMatchUnits extends IMechCatalog {
  /** The weight and Battle Value of a seat's unit, once they are known. */
  readonly unitOf: (unitRef: string) => ISeatUnit | undefined;
  /** The name of a seat's unit; never its reference. */
  readonly unitName: (unitRef: string) => string;
}

/** Reading a design needs the equipment catalog, so it is fetched on first use. */
const savedDesigns = () => import('@/services/units/quickGameSavedDesigns');

const familyOf = (unitRef: string): UnitFamily =>
  parseUnitReference(unitRef).family ?? 'battlemechs';

/** Marks a design of the library apart from a catalog unit. */
const asCustom = (name: string): string => `${name} (Custom)`;

/**
 * Returns a function that runs each named read once while the page is open.
 * A read that failed may be asked for again.
 */
function useReadOnce(): <T>(
  key: string,
  read: () => Promise<T>,
  done: (value: T) => void,
  failed: (error: unknown) => void,
) => void {
  const asked = useRef(new Set<string>());
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  return useCallback((key, read, done, failed) => {
    if (asked.current.has(key)) return;
    asked.current.add(key);
    read().then(
      (value) => {
        if (open.current) done(value);
      },
      (error: unknown) => {
        asked.current.delete(key);
        if (open.current) failed(error);
      },
    );
  }, []);
}

/** The Battle Values the server calculates for one family, by reference. */
async function readValues(
  family: UnitFamily,
): Promise<Readonly<Record<string, number>>> {
  const query = family === 'battlemechs' ? '' : `family=${family}&`;
  const res = await fetch(`/api/catalog?${query}bvOnly=true`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { data = {} } = (await res.json()) as {
    data?: Readonly<Record<string, number>>;
  };
  return data;
}

/**
 * The library's designs a battle accepts, as picker rows marked "(Custom)".
 * Which ones those are is Quick Game's list; a refused design is not offered.
 */
async function readOwnDesigns(): Promise<readonly IUnitIndexEntry[]> {
  const [accepted, saved] = await Promise.all([
    savedDesigns().then((service) => service.listQuickGameSavedDesigns()),
    customUnitApiService.list(),
  ]);
  const rows = new Map(saved.map((row) => [row.id, row]));
  return accepted.flatMap(({ id: unitRef }) => {
    const { id, family } = parseUnitReference(unitRef);
    const row = rows.get(id);
    if (!row) return [];
    const entry = mapCustomUnitIndexEntry({ ...row, family });
    return [
      {
        ...entry,
        variant: asCustom(entry.variant),
        name: asCustom(entry.name),
      },
    ];
  });
}

/**
 * Reads what `browsed` (the family open in the picker) and the seats' `refs`
 * need. The list comes first; Battle Values follow, and without them the list
 * still works, only no value is shown.
 */
export function useMechCatalog(
  browsed: UnitFamily | null,
  refs: readonly string[],
): IMatchUnits {
  const readOnce = useReadOnce();
  const [indexes, setIndexes] = useState<
    Partial<Record<UnitFamily, readonly IUnitIndexEntry[]>>
  >({});
  const [errors, setErrors] = useState<Partial<Record<UnitFamily, string>>>({});
  const [values, setValues] = useState<Readonly<Record<string, number>>>({});
  const [own, setOwn] = useState<readonly IUnitIndexEntry[]>([]);
  const [ownFailed, setOwnFailed] = useState(false);
  // A saved design at a seat; null when it can no longer be read.
  const [designs, setDesigns] = useState<
    Readonly<Record<string, (ISeatUnit & { readonly name: string }) | null>>
  >({});

  const designRefs = refs.filter(isCustomCombatReference);
  const families = [
    ...refs.filter((ref) => !isCustomCombatReference(ref)).map(familyOf),
    ...(browsed ? [browsed] : []),
  ];
  const familyKey = Array.from(new Set(families)).sort().join();
  const designKey = Array.from(new Set(designRefs)).sort().join();
  const browsing = browsed !== null;

  useEffect(() => {
    for (const family of familyKey.split(',').filter(Boolean) as UnitFamily[]) {
      readOnce(
        `index:${family}`,
        () => {
          const service = getCanonicalUnitService();
          return family === 'battlemechs'
            ? service.getIndex()
            : service.getIndex({ family });
        },
        (index) => setIndexes((now) => ({ ...now, [family]: index })),
        (error) =>
          setErrors((now) => ({
            ...now,
            [family]:
              error instanceof Error
                ? error.message
                : 'Failed to load unit catalog',
          })),
      );
      readOnce(
        `values:${family}`,
        () => readValues(family),
        (data) => setValues((now) => ({ ...now, ...data })),
        // The list goes on without values.
        () => undefined,
      );
    }
    for (const unitRef of designKey.split(',').filter(Boolean)) {
      readOnce(
        `design:${unitRef}`,
        async () => (await savedDesigns()).loadQuickGameSavedDesign(unitRef),
        ({ name, tonnage, bv }) =>
          setDesigns((now) => ({
            ...now,
            [unitRef]: { name: asCustom(name), tonnage, bv },
          })),
        () => setDesigns((now) => ({ ...now, [unitRef]: null })),
      );
    }
    // The guest page offers the stock catalog without a personal library.
    if (browsing && !isAtHomeDoor())
      readOnce(
        'own',
        readOwnDesigns,
        (entries) => {
          setOwn(entries);
          setOwnFailed(false);
        },
        () => setOwnFailed(true),
      );
  }, [familyKey, designKey, browsing, readOnce]);

  /** A catalog row with the Battle Value the server gave, if any. */
  const valued = (entry: IUnitIndexEntry): IUnitIndexEntry => ({
    ...entry,
    bv: values[formatUnitReference(entry.id, entry.family)],
  });
  /** The catalog row of a reference, once its family is read. */
  const catalogEntry = (unitRef: string): IUnitIndexEntry | undefined => {
    const { id } = parseUnitReference(unitRef);
    return indexes[familyOf(unitRef)]?.find((entry) => entry.id === id);
  };

  const family = browsed ?? 'battlemechs';
  return {
    catalog: [
      ...own.filter((entry) => (entry.family ?? 'battlemechs') === family),
      ...(indexes[family] ?? []).map(valued),
    ],
    isLoading: !indexes[family] && !errors[family],
    loadError: indexes[family] ? null : (errors[family] ?? null),
    ownFailed,
    unitOf: (unitRef) => {
      if (isCustomCombatReference(unitRef))
        return designs[unitRef] ?? undefined;
      const entry = catalogEntry(unitRef);
      return (
        entry && {
          tonnage: quickGameTonnage(unitRef, entry.tonnage),
          bv: values[unitRef],
        }
      );
    },
    unitName: (unitRef) => {
      if (isCustomCombatReference(unitRef)) {
        const design = designs[unitRef];
        if (design === undefined) return 'Loading…';
        return design?.name ?? 'Unavailable Design';
      }
      const family = familyOf(unitRef);
      return (
        catalogEntry(unitRef)?.name ??
        (indexes[family] || errors[family] ? 'Unknown Unit' : 'Loading…')
      );
    },
  };
}
