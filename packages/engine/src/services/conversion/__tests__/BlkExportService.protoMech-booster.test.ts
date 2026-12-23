import { ProtoMechLocation } from '@/types/construction/UnitLocation';

import {
  mount,
  state,
  assertRejected,
  assertReloads,
} from './BlkExportService.protoMech-booster.test-helpers';

describe('ProtoMek booster export integrity', () => {
  beforeEach(() => localStorage.clear());

  it.each([
    'CLMyomerBooster',
    'clmyomerbooster',
    'Protomek Myomer Booster',
    'ISMASC',
    'Clan MASC',
    'Supercharger',
    'CLVTOLJetBooster',
    'BA Myomer Booster',
    '(R) CLMyomerBooster',
    'CLMyomerBooster (5)',
    'CLMyomerBooster:SIZE:2',
    '(R) CLMyomerBooster (5):SIZE:2',
  ])('keeps the effect and raw emitted name %s', (name) => {
    const content = assertReloads(
      state({ hasMyomerBooster: true, equipment: [mount(name)] }),
    );
    expect(content).toContain(`\n${name}\n`);
  });

  it.each(['', ...Object.values(ProtoMechLocation)])(
    'recognizes equipment actually emitted at %s',
    (location) => {
      assertReloads(
        state({
          hasMainGun: location === ProtoMechLocation.MAIN_GUN,
          hasMyomerBooster: true,
          equipment: [mount('CLMyomerBooster', location)],
        }),
      );
    },
  );

  it.each(['Body', 'Unknown', 'torso'])(
    'does not count equipment omitted by the writer at %s',
    (location) => {
      const unit = state({
        hasMyomerBooster: true,
        equipment: [mount('CLMyomerBooster', location)],
      });
      assertRejected(unit, /booster.*equipment/i);
      expect(assertReloads({ ...unit, hasMyomerBooster: false })).not.toContain(
        'CLMyomerBooster',
      );
    },
  );

  it.each([false, true])(
    'keeps absent Main Gun rejection with booster flag %s',
    (hasMyomerBooster) => {
      assertRejected(
        state({
          hasMyomerBooster,
          equipment: [mount('CLMyomerBooster', ProtoMechLocation.MAIN_GUN)],
        }),
        /Main Gun.*mount/i,
      );
    },
  );

  it.each([
    'CLMyomerBooster (-1)',
    'CLMyomerBooster (oops)',
    'Supercharger (Clan)',
    'CLMyomerBooster:SIZE:bad',
  ])('rejects malformed emitted equipment even after a booster: %s', (name) => {
    assertRejected(
      state({
        hasMyomerBooster: true,
        equipment: [mount('CLMyomerBooster'), mount(name)],
      }),
      /equipment.*(size|shot)/i,
    );
    assertReloads(state({ equipment: [mount(name, 'Unknown')] }));
  });

  it.each(['\n', '\r', '\r\n'])(
    'rejects an equipment name that emits multiple lines: %j',
    (separator) => {
      assertRejected(
        state({
          equipment: [mount(`CLERMediumLaser${separator}CLMyomerBooster`)],
        }),
        /equipment.*line/i,
      );
    },
  );

  it.each(['</Torso Equipment>', '<Body Equipment>'])(
    'rejects an equipment name that changes block boundaries: %s',
    (name) => {
      assertRejected(
        state({
          hasMyomerBooster: true,
          equipment: [mount(name), mount('CLMyomerBooster')],
        }),
        /equipment.*(line|tag)/i,
      );
    },
  );

  it('does not invent a booster from a fuzzy name', () => {
    const unit = state({ equipment: [mount('protomek-myomer-booster')] });
    assertReloads(unit);
    assertRejected({ ...unit, hasMyomerBooster: true }, /booster.*equipment/i);
  });
});

describe('Java whitespace and display-name export agreement', () => {
  it.each([
    ['\u0000CLMyomerBooster', true],
    ['CLMyomerBooster\u001f', true],
    ['CLMyomerBooster\u00a0', false],
    ['\u3000CLMyomerBooster', false],
    ['\ufeffCLMyomerBooster', false],
    ['\u017fupercharger', true],
    ['MA\u017fC', true],
    ['Protome\u212a Myomer Boo\u017fter', true],
    ['CLMyomerBoo\u017fter', false],
    ['CLMA\u017fC', false],
    ['I\u017f MASC', false],
    ['CLMyomerBooster:SIZE:\u00002', true],
  ])(
    'retains native effect and exact bytes for %s',
    (name, hasMyomerBooster) => {
      const unit = state({ equipment: [mount(name)], hasMyomerBooster });
      expect(assertReloads(unit)).toContain(name);
      assertRejected(
        { ...unit, hasMyomerBooster: !hasMyomerBooster },
        /booster.*equipment/i,
      );
    },
  );

  it.each(['\u00a0', '\u3000', '\ufeff', '\u2028'])(
    'refuses native-invalid size whitespace %s for either flag',
    (space) => {
      for (const size of [`${space}2`, `2${space}`]) {
        for (const hasMyomerBooster of [false, true]) {
          assertRejected(
            state({
              equipment: [mount(`CLMyomerBooster:SIZE:${size}`)],
              hasMyomerBooster,
            }),
            /equipment size/i,
          );
        }
      }
    },
  );
});
