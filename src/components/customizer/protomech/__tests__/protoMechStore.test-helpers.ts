import fs from 'node:fs';
import path from 'node:path';

import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createProtoMechStore } from '@/stores/useProtoMechStore';

/** Editor state the production mapper builds from a catalog ProtoMech file. */
export function readProtoState(file: string) {
  const text = fs.readFileSync(
    path.join(process.cwd(), 'public/data/units/protomechs', file),
    'utf8',
  );
  return mapProtoMechDefinitionToState(JSON.parse(text.replace(/^\uFEFF/, '')));
}

/** A new ProtoMech store holding that catalog unit. */
export function open(file: string) {
  return createProtoMechStore(readProtoState(file));
}
