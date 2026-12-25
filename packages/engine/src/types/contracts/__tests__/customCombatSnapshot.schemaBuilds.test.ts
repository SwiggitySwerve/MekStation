import { z } from 'zod';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { projectCustomCombatSnapshot } from '../CustomCombatSnapshot';

it('compiles no schema again when it reads another saved design', () => {
  const read = () => {
    const saved = { ...atlas, id: 'custom-schema-count' };
    const accepted = projectCustomCombatSnapshot({ ...saved, note: 'extra' });
    expect(accepted).toMatchObject({ id: 'custom-schema-count' });
    expect(accepted).not.toHaveProperty('note');
    expect(projectCustomCombatSnapshot({ ...saved, armor: 1 })).toBeNull();
  };
  read();

  // Zod compiles an object schema with `new Function` on its first use.
  const compile = jest.spyOn(globalThis, 'Function');
  try {
    read();
    expect(compile).toHaveBeenCalledTimes(0);

    // Proves that the spy sees a schema being compiled.
    z.object({ id: z.string() }).parse({ id: 'custom-new-schema' });
    expect(compile).toHaveBeenCalled();
  } finally {
    compile.mockRestore();
  }
});
