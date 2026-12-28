import fixtures from '../../../../../../scripts/__tests__/fixtures/protomechs.pinned.json';
import fighters from '../handlers/__tests__/fixtures/aerospace-capital-validity.json';
import { importBLKDefinition } from '../importBLKDefinition';
import capitals from './fixtures/capital-blk.pinned.json';

const stockBlk = (name: string): string => {
  const row = [...capitals.fixtures, ...fighters.rows].find((entry) =>
    entry.path.includes(name),
  );
  const text = row && ('blk' in row ? row.blk : row.content);
  if (!text) throw new Error(`No pinned BLK for ${name}`);
  return text;
};

it.each([
  ['Scout JumpShip', 'grav_decks', 'Invalid BLK grav_decks: "bogus"'],
  ['BattleSat', 'grav_decks', 'Invalid BLK grav_decks: "bogus"'],
  [
    'Tomahawk THK-63-EC',
    'Nose_armor_type',
    'Invalid aerospace armor type: Nose_armor_type',
  ],
])(
  'returns a failed import for %s with a damaged %s block',
  async (name, block, message) => {
    await expect(
      importBLKDefinition(
        `${stockBlk(name)}\n<${block}>\nbogus\n</${block}>\n`,
      ),
    ).resolves.toMatchObject({
      success: false,
      error: { validationErrors: [message] },
    });
  },
);

it('returns a failed import for a damaged type block', async () => {
  await expect(
    importBLKDefinition(
      stockBlk('Tomahawk THK-63-EC').replace(
        /<type>[^<]*<\/type>/i,
        '<type>\nbogus\n</type>',
      ),
    ),
  ).resolves.toMatchObject({
    success: false,
    error: { validationErrors: ['Unsupported BLK tech type: "bogus"'] },
  });
});

it('retains a structurally loadable construction-invalid source and its diagnostics', async () => {
  const text = fixtures[0].blk.replace(
    /<cruiseMP>[\s\S]*?<\/cruiseMP>/,
    '<cruiseMP>\n0\n</cruiseMP>',
  );
  const result = await importBLKDefinition(text);
  expect(result).toMatchObject({
    success: true,
    data: {
      definition: {
        family: 'protomechs',
        isValid: false,
        movement: { cruiseMP: 0 },
        validationErrors: expect.arrayContaining([
          expect.stringMatching(/cruise MP/i),
        ]),
        blkSource: { text, diagnostics: { isValid: false } },
      },
    },
  });
});

it('returns handler diagnostics rather than substituting invalid source motion', async () => {
  const result = await importBLKDefinition(
    fixtures[0].blk.replace('Biped', 'Tracked'),
  );
  expect(result).toMatchObject({
    success: false,
    error: {
      validationErrors: expect.arrayContaining([
        expect.stringContaining('motion_type'),
      ]),
    },
  });
});

it.each([
  ['BattleMech', /Mek designs use MTF files/],
  ['IndustrialMech', /Mek designs use MTF files/],
])(
  'names the reason and the next step when refusing BLK type %s',
  async (unitType, reason) => {
    const result = await importBLKDefinition(
      fixtures[0].blk.replace('ProtoMek', unitType),
    );
    expect(result.success).toBe(false);
    const message = result.success ? '' : result.error.message;
    expect(message).toMatch(
      new RegExp(`^Unsupported BLK unit type ${unitType}\\.`),
    );
    expect(message).toMatch(reason);
    // A refused Mek is still a mech, so the message must not imply its family
    // is supported.
    expect(message).not.toMatch(/only protomechs/i);
  },
);
