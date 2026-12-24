/**
 * Independent native-source expectations must never learn from oracle rows.
 */
import type { Sources } from '../reference-policy-sources';

import nativeSources from '../../__tests__/fixtures/reference_policy_sources.json';
import { Float } from '../../unit-conversion/json';
import {
  compactVerifierSettings,
  expandVerifierSettings,
} from '../../unit-parity/unit-bv-reference';
import { goalPins, invocationSettings } from '../reference-policy';
import {
  completeProfile,
  optionProfiles,
  techLevel,
  techTables,
} from '../reference-policy-sources';
import { PinnedTree, VerifierDispatch } from '../reference-policy-units';
import { fixtureRepo } from './helpers';

const sources: Sources = nativeSources;
const xml = (body: string) => `<entityverifier>${body}</entityverifier>`;
const mek = (overweight: string) =>
  xml(`<mek><maxOverweight>${overweight}</maxOverweight></mek>`);
const number = (value: unknown) =>
  value instanceof Float ? value.value : value;

describe('reference policy', () => {
  it('lets XML override native defaults and keeps source initializers for absent fields', () => {
    const { profiles, citations } = optionProfiles(sources, mek('0'));
    const values = profiles.get('mek');
    expect(values?.get('getMaxOverweight')).toBe(0);
    expect(values?.get('getWeightCeilingTurret')).toBe('HALF_TON');
    expect(values?.get('showUnderweightEntity')).toBe(false);
    expect([...(values?.keys() ?? [])]).toEqual([
      ...(citations.get('mek')?.keys() ?? []),
    ]);
    expect(citations.get('mek')?.get('getWeightCeilingTurret')).toContain(
      'TestXMLOption.java',
    );
  });

  it('follows a changed configuration without any reference input', () => {
    const overweight = (value: string) =>
      number(
        optionProfiles(sources, mek(value))
          .profiles.get('mek')
          ?.get('getMaxOverweight'),
      );
    expect([overweight('0.1'), overweight('0.2')]).toEqual([0.1, 0.2]);
  });

  it('gives an absent XML section every native default and citation', () => {
    const { profiles, citations } = optionProfiles(sources, mek('0'));
    const declared = [...(profiles.get('mek')?.keys() ?? [])];
    expect(declared).toHaveLength(22);
    for (const family of ['aero', 'ba', 'infantry']) {
      const values = profiles.get(family);
      expect([...(values?.keys() ?? [])]).toEqual(declared);
      expect([...(values?.values() ?? [])]).not.toContain(null);
      expect(number(values?.get('getMaxOverweight'))).toBe(0.25);
      expect(values?.get('getWeightCeilingEngine')).toBe('HALF_TON');
      for (const citation of citations.get(family)?.values() ?? []) {
        expect(citation).toContain('TestXMLOption.java#L');
        expect(citation).toContain('EntityVerifier.java#L');
        expect(citation).toContain('native default');
      }
    }
  });

  it('keeps a missing profile or getter as unspecified', () => {
    const { profiles } = optionProfiles(sources, '<entityverifier/>');
    const absent = completeProfile(sources, profiles, 'undocumented');
    expect(absent.size).toBe(22);
    expect(new Set(absent.values())).toEqual(new Set([null]));
    profiles.get('aero')?.delete('getMaxOverweight');
    const missing = completeProfile(sources, profiles, 'aero');
    expect(missing.get('getMaxOverweight')).toBeNull();
    expect(
      [...missing.values()].filter((value) => value === null),
    ).toHaveLength(1);
  });

  it('uses the native MTF rules and the BLK year exception', () => {
    const tables = techTables(sources);
    expect(
      techLevel('a.mtf', 'TechBase:Inner Sphere\nRules Level:1', tables),
    ).toBe(0);
    expect(
      techLevel(
        'a.mtf',
        'TechBase:Mixed (Clan Chassis)\nRules Level:4',
        tables,
      ),
    ).toBe(8);
    expect(
      techLevel('a.blk', '<year>3025</year>\n<type>IS</type>', tables),
    ).toBe(0);
    expect(
      techLevel('a.blk', '<year>3026</year>\n<type>IS</type>', tables),
    ).toBe(1);
  });

  it('leaves an undocumented tech type and getter unspecified', () => {
    expect(
      techLevel(
        'a.blk',
        '<year>3025</year><type>Unknown</type>',
        techTables(sources),
      ),
    ).toBeNull();
    const changed = {
      ...sources,
      'verifier/TestEntityOption.java': `${sources['verifier/TestEntityOption.java']}\nint undocumented();\n`,
    };
    const { profiles, citations } = optionProfiles(changed, xml('<mek/>'));
    expect(profiles.get('mek')?.get('undocumented')).toBeNull();
    expect(citations.get('mek')?.get('undocumented')).toContain('unspecified');
  });

  it('rejects missing goal or invocation documentation', () => {
    expect(() => goalPins('Use current upstream main')).toThrow('goal pins');
    expect(() =>
      invocationSettings('unknown invocation', 'unknown source'),
    ).toThrow('invocation settings');
  });

  it.each(['undocumented', 'UNDOCUMENTED', 'true'])(
    'leaves the XML scalar %s unspecified',
    (unknown) => {
      const { profiles, citations } = optionProfiles(sources, mek(unknown));
      expect(profiles.get('mek')?.get('getMaxOverweight')).toBeNull();
      expect(citations.get('mek')?.get('getMaxOverweight')).toContain(
        'unspecified',
      );
    },
  );

  it('leaves an unknown ceiling unspecified', () => {
    const body = xml(
      '<mek><ceilWeight><engine>UNDOCUMENTED</engine></ceilWeight></mek>',
    );
    expect(
      optionProfiles(sources, body)
        .profiles.get('mek')
        ?.get('getWeightCeilingEngine'),
    ).toBeNull();
  });

  it('reads immutable blobs, ignores the dirty tree and repeats itself', () => {
    const fixture = fixtureRepo({
      'data/mekfiles/meks/Test.mtf': 'TechBase:Inner Sphere\nRules Level:1\n',
      '.gitattributes': '*.mtf text eol=crlf\n',
    });
    try {
      fixture.write('data/mekfiles/meks/Test.mtf', 'TechBase:Unknown\n');
      const tree = new PinnedTree(fixture.repo, fixture.head);
      const first = tree.sortedUnits();
      expect(tree.sortedUnits()).toEqual(first);
      expect(first[0]?.[1].toString()).toBe(
        tree.read('data/mekfiles/meks/Test.mtf'),
      );
      expect(first[0]?.[1].toString()).toContain('Rules Level:1');
      expect(() => new PinnedTree(fixture.repo, 'HEAD')).toThrow(Error);
    } finally {
      fixture.dispose();
    }
  });

  it('stores each settings block once, in first use over the sorted paths', () => {
    const block = (gameYear: number, overweight: number) =>
      new Map<string, number | Float>([
        ['gameYear', gameYear],
        ['getMaxOverweight', new Float(overweight)],
      ]);
    const perPath = new Map([
      ['meks/c.mtf', block(1, 0.25)],
      ['meks/a.mtf', block(2, 0.25)],
      ['meks/b.mtf', block(1, 0.25)],
      ['meks/d.mtf', block(1, 0.5)],
    ]);
    const stored = compactVerifierSettings(perPath);
    expect(stored.settings).toEqual([
      block(2, 0.25),
      block(1, 0.25),
      block(1, 0.5),
    ]);
    expect([...stored.units]).toEqual([
      ['meks/a.mtf', 0],
      ['meks/b.mtf', 1],
      ['meks/c.mtf', 1],
      ['meks/d.mtf', 2],
    ]);
    expect(
      expandVerifierSettings(stored.settings, Object.fromEntries(stored.units)),
    ).toEqual(Object.fromEntries(perPath));
  });

  it('dispatches on native flags with support precedence', () => {
    const code: Record<string, string> = {
      EntityVerifier:
        '@XmlElement(name = "mek") public TestXMLOption mekOption;\n@XmlElement(name = "tank") public TestXMLOption tankOption;\n@XmlElement(name = "aero") public TestXMLOption aeroOption;',
      TestEntity:
        'private int gameYear = -1; if (unit.hasETypeFlag(Entity.ETYPE_MEK)) { testEntity = new TestMek((Mek) unit, entityVerifier.mekOption, null); } else if (unit.isSupportVehicle()) { testEntity = new TestSupportVehicle(unit, entityVerifier.tankOption, null); } else if (unit.hasETypeFlag(Entity.ETYPE_TANK) && !unit.hasETypeFlag(Entity.ETYPE_GUN_EMPLACEMENT)) { testEntity = new TestTank((Tank) unit, entityVerifier.tankOption, null); } else if (unit.hasETypeFlag(Entity.ETYPE_AERO)) { testEntity = new TestAero((Aero) unit, entityVerifier.aeroOption, null); }',
      MekFileParser:
        'case "Aero", "Fighter" -> new BLKFighterFile(bb); case "Support" -> new BLKSupportFile(bb);',
      Mek: 'public long getEntityType() { return Entity.ETYPE_MEK; }',
      Tank: 'public long getEntityType() { return Entity.ETYPE_TANK; }',
      Aero: 'public long getEntityType() { return Entity.ETYPE_AERO; }',
      Fighter:
        'class Fighter extends Aero { public long getEntityType() { return super.getEntityType() | Entity.ETYPE_AEROSPACE_FIGHTER; } }',
      Support:
        'class Support extends Fighter { public boolean isSupportVehicle() { return true; } }',
      BLKFighterFile: 'Fighter a = new Fighter();',
      BLKSupportFile: 'Support a = new Support();',
    };
    const dispatch = new VerifierDispatch({
      java: new Map(
        ['Mek', 'Tank', 'Support', 'Fighter', 'Aero'].map((name) => [
          name,
          name,
        ]),
      ),
      source: (name) => code[name] ?? '',
    });
    expect(dispatch.profile('a.blk', '<UnitType>Support</UnitType>')).toBe(
      'tank',
    );
    expect(dispatch.profile('a.blk', '<UnitType>Aero</UnitType>')).toBe('aero');
    expect(dispatch.forClass('Tank')).toBe('tank');
    expect(
      dispatch.profile('a.blk', '<UnitType>FutureType</UnitType>'),
    ).toBeNull();
  });
});
