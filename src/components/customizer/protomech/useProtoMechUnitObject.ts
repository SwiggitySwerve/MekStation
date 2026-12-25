import { useMemo } from 'react';

import type { IProtoMechRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';

import { useProtoMechStore } from '@/stores/useProtoMechStore';

import { buildProtoMechUnitObject } from './buildProtoMechUnitObject';

/** The active ProtoMech store as the unit object the record sheet draws. */
export function useProtoMechUnitObject(): IProtoMechRecordSheetUnitInput {
  const source = useProtoMechStore((s) => s);
  return useMemo(
    () => buildProtoMechUnitObject({ ...source, source }),
    [source],
  );
}
