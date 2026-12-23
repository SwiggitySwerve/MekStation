import fixtures from '../../../../../../scripts/__tests__/fixtures/protomechs.pinned.json';
import { importBLKDefinition } from '../importBLKDefinition';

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
  ['Dropship', /DropShips, JumpShips, WarShips and Space Stations/],
  ['Jumpship', /capital ships open read-only/i],
  ['Warship', /capital ships open read-only/i],
  ['SpaceStation', /capital ships open read-only/i],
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
    // A refused capital ship or Mek is still "aerospace" or a mech, so the
    // message must not imply its family is supported.
    expect(message).not.toMatch(/only protomechs/i);
  },
);
