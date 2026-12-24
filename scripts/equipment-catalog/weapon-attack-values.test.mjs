import assert from 'node:assert/strict';
import { test } from 'node:test';

import { generate } from './weapon-attack-values.mjs';

const revision = '48fcb2f64a1b3f2d575707ce5653dad64927b587';
const row = (name, tech, short) => ({
  name,
  internalName: `${tech}${name}`,
  aliases: [name],
  tech,
  values: [short, short, short, 0],
  artemis: [0, 0, 0],
  munitions: '',
});
const item = (id, name, techBase) => ({ id, name, techBase });

test('a shared name takes its own side, and an uncertain one is reported', () => {
  const weapons = {
    ISERPPC: row('ER PPC', 'INNER_SPHERE', 10),
    CLERPPC: row('ER PPC', 'CLAN', 15),
    ISOdd: row('Odd', 'INNER_SPHERE', 1),
    CLOdd: row('Odd', 'CLAN', 2),
  };
  const { source, unmapped } = generate({ revision, weapons }, [
    item('er-ppc', 'ER PPC', 'BOTH'),
    item('clan-er-ppc', 'ER PPC (Clan)', 'CLAN'),
    item('odd', 'Odd', 'BOTH'),
  ]);
  assert.match(source, /clan-er-ppc:15\/15\/15\/0\S* er-ppc:10\/10\/10\/0/);
  assert.deepEqual(
    unmapped.map(({ id }) => id),
    ['odd'],
  );
});

test('facts of another revision are refused', () => {
  assert.throws(() => generate({ revision: 'other', weapons: {} }, []));
});
