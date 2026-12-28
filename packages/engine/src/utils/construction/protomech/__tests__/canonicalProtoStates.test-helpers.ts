import * as fs from 'fs';
import * as path from 'path';

import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';

const DIR = path.join(process.cwd(), 'public/data/units/protomechs');

/** Every canonical ProtoMech as editor state, keyed by `chassis|model`. */
export function loadCanonicalProtoStates() {
  return fs
    .readdirSync(DIR)
    .filter((file) => file !== 'index.json')
    .map((file) => {
      const definition = JSON.parse(
        fs.readFileSync(path.join(DIR, file), 'utf8').replace(/^\uFEFF/, ''),
      );
      return {
        key: `${definition.chassis}|${definition.model ?? ''}`,
        state: mapProtoMechDefinitionToState(definition),
      };
    });
}
