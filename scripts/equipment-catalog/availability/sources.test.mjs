import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { matchSource } from './matching.mjs';
import {
  availabilityFor,
  parseSources,
  revision,
  sourceRoot,
} from './sources.mjs';

const constants = {
  'interfaces/ITechnology.java':
    'int DATE_PS = 1950; int DATE_ES = 2100; int DATE_NONE = -1;',
};

test('sources revision from reference-policy derivation goalPins.megamek', () => {
  const { goalPins } = JSON.parse(
    readFileSync(
      new URL(
        '../../../config/reference-policy/derivation.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.equal(revision, goalPins.megamek);
  assert.ok(sourceRoot.includes(goalPins.megamek));
});

test('inherits temporal rules but keeps constructor identities local', () => {
  const records = parseSources({
    ...constants,
    'weapons/BaseWeapon.java': `class BaseWeapon { public BaseWeapon() {
      name = "Base Weapon";
      techAdvancement.setTechBase(TechBase.CLAN).setClanAdvancement(DATE_NONE, 3057, 3079, DATE_NONE, DATE_NONE);
    } }`,
    'weapons/ChildWeapon.java': `class ChildWeapon extends BaseWeapon { public ChildWeapon() {
      super(); name = "Child Weapon";
    } }`,
  });
  const child = records.find((record) => record.key === 'ChildWeapon');
  assert.deepEqual(child.names, ['Child Weapon']);
  assert.deepEqual(availabilityFor(child, { techBase: 'INNER_SPHERE' }), {
    techBase: 'CLAN',
    introductionYear: 3057,
    extinctionYear: undefined,
    reintroductionYear: undefined,
  });
});

test('specific advancement overrides inheritance and preserves no-date markers', () => {
  const records = parseSources({
    ...constants,
    'weapons/Base.java': `class Base { public Base() {
      name = "Base"; techAdvancement.setTechBase(TechBase.IS).setISAdvancement(2500, 2510, 2520, 2800, 3050);
    } }`,
    'weapons/Child.java': `class Child extends Base { public Child() {
      name = "Child"; techAdvancement.setISAdvancement(DATE_NONE, 3070, 3080, DATE_NONE, DATE_NONE);
    } }`,
  });
  assert.deepEqual(
    availabilityFor(
      records.find((record) => record.key === 'Child'),
      { techBase: 'INNER_SPHERE' },
    ),
    {
      techBase: 'INNER_SPHERE',
      introductionYear: 3070,
      extinctionYear: undefined,
      reintroductionYear: undefined,
    },
  );
});

test('shared technology selects the catalog projection and general setters override earlier branches', () => {
  const [record] = parseSources({
    ...constants,
    'equipment/MiscType.java': `class MiscType {
    public static MiscType createShared() {
      misc.name = "Shared"; misc.techAdvancement.setTechBase(TechBase.ALL)
        .setISAdvancement(2500, 2510, 2520, 2800, 3050)
        .setAdvancement(DATE_PS, DATE_ES, DATE_ES, DATE_NONE, DATE_NONE)
        .setClanAdvancement(2820, 2825, 2830, DATE_NONE, DATE_NONE);
      return misc;
    }
  }`,
  });
  assert.equal(
    availabilityFor(record, { techBase: 'INNER_SPHERE' }).introductionYear,
    1950,
  );
  assert.equal(
    availabilityFor(record, { techBase: 'INNER_SPHERE' }).extinctionYear,
    undefined,
  );
  assert.equal(
    availabilityFor(record, { techBase: 'CLAN' }).introductionYear,
    2820,
  );
});

test('selects earliest phase prototype -> production -> common with approximate margin and never guesses missing dates', () => {
  const records = parseSources({
    ...constants,
    'equipment/MiscType.java': `class MiscType {
      public static MiscType createApproxProto() {
        misc.name = "Approx Proto";
        misc.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(2840, 3059, 3065)
          .setClanApproximate(true, false, false);
        return misc;
      }
      public static MiscType createExactProtoOverApproxProd() {
        misc.name = "Exact Proto Over Approx Prod";
        misc.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(2819, 2822, 2830, DATE_NONE, DATE_NONE)
          .setClanApproximate(false, true, false, false, false);
        return misc;
      }
      public static MiscType createApproxProd() {
        misc.name = "Approx Prod";
        misc.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(DATE_NONE, 3070, 3073)
          .setClanApproximate(false, true, false);
        return misc;
      }
      public static MiscType createApproxCommon() {
        misc.name = "Approx Common";
        misc.techAdvancement.setTechBase(TechBase.IS)
          .setISAdvancement(DATE_NONE, DATE_NONE, 3060, DATE_NONE, DATE_NONE)
          .setISApproximate(false, false, true, false, false);
        return misc;
      }
    }`,
  });
  const byKey = (key) => records.find((record) => record.key === key);
  assert.equal(
    availabilityFor(byKey('createApproxProto'), {}).introductionYear,
    2835,
  );
  assert.equal(
    availabilityFor(byKey('createExactProtoOverApproxProd'), {})
      .introductionYear,
    2819,
  );
  assert.equal(
    availabilityFor(byKey('createApproxProd'), {}).introductionYear,
    3065,
  );
  assert.equal(
    availabilityFor(byKey('createApproxCommon'), {}).introductionYear,
    3055,
  );
  assert.equal(
    availabilityFor(
      {
        ...byKey('createApproxCommon'),
        advancements: { IS: [2559, null, null, 2567, null] },
        approximates: undefined,
      },
      {},
    ).introductionYear,
    2559,
  );
  assert.equal(
    availabilityFor(
      {
        ...byKey('createApproxCommon'),
        advancements: { IS: [null, null, null] },
      },
      {},
    ),
    null,
  );
});

test('inherits approximate flags with side isolation, general overrides, and varargs reset', () => {
  const records = parseSources({
    ...constants,
    'weapons/BaseApprox.java': `class BaseApprox { public BaseApprox() {
      name = "Base Approx";
      techAdvancement.setTechBase(TechBase.ALL)
        .setAdvancement(2800, 2810, 2820, 2900, 3050)
        .setApproximate(true, true, true, true, true);
    } }`,
    'weapons/OverrideISApprox.java': `class OverrideISApprox extends BaseApprox { public OverrideISApprox() {
      super();
      name = "Override IS Approx";
      techAdvancement.setISApproximate(false, true, false, true, true);
    } }`,
    'weapons/ShortClanReset.java': `class ShortClanReset extends BaseApprox { public ShortClanReset() {
      super();
      name = "Short Clan Reset";
      techAdvancement.setClanAdvancement(DATE_NONE, 3060, 3070)
        .setClanApproximate(false);
    } }`,
    'weapons/GeneralReset.java': `class GeneralReset extends BaseApprox { public GeneralReset() {
      super();
      name = "General Reset";
      techAdvancement.setApproximate(false, false, false, false, false);
    } }`,
    'weapons/SideIsolated.java': `class SideIsolated { public SideIsolated() {
      name = "Side Isolated";
      techAdvancement.setTechBase(TechBase.ALL)
        .setAdvancement(2850, 2860, 2870)
        .setISApproximate(true, false, false);
    } }`,
  });
  const byKey = (key) => records.find((record) => record.key === key);
  const overrideIS = byKey('OverrideISApprox');
  assert.deepEqual(availabilityFor(overrideIS, { techBase: 'INNER_SPHERE' }), {
    techBase: 'INNER_SPHERE',
    introductionYear: 2800,
    extinctionYear: 2900,
    reintroductionYear: 3050,
  });
  assert.deepEqual(availabilityFor(overrideIS, { techBase: 'CLAN' }), {
    techBase: 'CLAN',
    introductionYear: 2795,
    extinctionYear: 2900,
    reintroductionYear: 3050,
  });
  assert.equal(
    availabilityFor(byKey('ShortClanReset'), { techBase: 'CLAN' })
      .introductionYear,
    3060,
  );
  assert.equal(
    availabilityFor(byKey('GeneralReset'), { techBase: 'INNER_SPHERE' })
      .introductionYear,
    2800,
  );
  assert.equal(
    availabilityFor(byKey('GeneralReset'), { techBase: 'CLAN' })
      .introductionYear,
    2800,
  );
  assert.equal(
    availabilityFor(byKey('SideIsolated'), { techBase: 'INNER_SPHERE' })
      .introductionYear,
    2845,
  );
  assert.equal(
    availabilityFor(byKey('SideIsolated'), { techBase: 'CLAN' })
      .introductionYear,
    2850,
  );
});

test('ignores commented source and reads munition advancement constants', () => {
  const records = parseSources({
    ...constants,
    'equipment/AmmoType.java': `class AmmoType {
    /* private static AmmoType createWrong() { ammo.name = "Wrong"; } */
    private static final MunitionMutator SWARM_MUNITION_MUTATOR = new MunitionMutator("Swarm",
      new TechAdvancement(TechBase.IS)
        .setISAdvancement(2615, 2621, 3058, 2833, 3053)
        .setISApproximate(true, false, false, true, true));
  }`,
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].key, 'SWARM_MUNITION_MUTATOR');
  assert.deepEqual(availabilityFor(records[0], {}), {
    techBase: 'INNER_SPHERE',
    introductionYear: 2610,
    extinctionYear: 2833,
    reintroductionYear: 3053,
  });
});

test('corrects Clan IDs despite imported Inner Sphere tech base and does not match by substring', () => {
  const records = ['IS', 'CLAN'].map((tech) => ({
    key: tech,
    kind: 'ammunition',
    tech,
    names: ['LB 2-X AC Ammo'],
    advancements: {
      [tech === 'IS' ? 'IS' : 'Clan']: [null, tech === 'IS' ? 3058 : 2826],
    },
  }));
  assert.equal(
    matchSource(
      {
        id: 'clan-lb-2-x-ac',
        name: 'LB 2-X AC Ammo',
        techBase: 'INNER_SPHERE',
      },
      'ammunition/autocannon.json',
      records,
    ).source.tech,
    'CLAN',
  );
  assert.equal(
    matchSource(
      { id: 'ac-15', name: 'AC/15 Ammo', techBase: 'INNER_SPHERE' },
      'ammunition/autocannon.json',
      records,
    ).reason,
    'unmatched',
  );
});

test('leaves ambiguous names unresolved and rejects unsupported source dates', () => {
  const records = ['One', 'Two'].map((key) => ({
    key,
    kind: 'weapon',
    tech: 'IS',
    names: ['Shared Name'],
  }));
  assert.equal(
    matchSource(
      { id: 'shared-name', name: 'Shared Name', techBase: 'INNER_SPHERE' },
      'weapons/energy-laser.json',
      records,
    ).reason,
    'ambiguous',
  );
  assert.throws(
    () =>
      parseSources({
        'weapons/Unsupported.java': `class Unsupported {
    public Unsupported() { name = "Unsupported"; techAdvancement.setISAdvancement(UNKNOWN_DATE); }
  }`,
      }),
    /Unsupported date/,
  );
  assert.throws(
    () =>
      parseSources({
        'weapons/UnsupportedApprox.java': `class UnsupportedApprox {
    public UnsupportedApprox() {
      name = "Unsupported Approx";
      techAdvancement.setISAdvancement(3050).setISApproximate(MAYBE);
    }
  }`,
      }),
    /Unsupported approximate/,
  );
});

// Pinned 48fcb2f64 excerpts with unrelated metadata omitted. MiscType.java:
// 2068–2070,8261–8265,8284–8290,9404–9408,11895–11899,
// ITechnology.java:54 (DATE_PS), CLStreakSRM2.java:86–90,
// CLStreakSRM4.java:85–89, CLStreakSRM6.java:84–88 and
// AmmoType.java:10450–10454,10481–10485,10512–10516.
test('reproduces the committed introduction dates and separates same-ID ammunition', () => {
  const records = parseSources({
    ...constants,
    'equipment/EquipmentTypeLookup.java': `class EquipmentTypeLookup {
      public static final String EXTENDED_JUMP_JET_SYSTEM = "ExtendedJumpJetSystem";
      public static final String BA_UMU = "BAUMU";
    }`,
    'equipment/MiscType.java': `class MiscType {
      public static MiscType createExtendedJumpJet() {
        misc.name = "Extended Jump Jet System";
        misc.setInternalName(EquipmentTypeLookup.EXTENDED_JUMP_JET_SYSTEM);
        misc.addLookupName("XJJ");
        misc.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(3071, DATE_NONE, 3079, DATE_NONE, DATE_NONE)
          .setClanApproximate(false, false, true, false, false);
        return misc;
      }
      public static MiscType createBoobyTrap() {
        misc.name = "Booby Trap";
        misc.setInternalName("ISBoobyTrap");
        misc.techAdvancement.setTechBase(TechBase.IS)
          .setISAdvancement(DATE_PS, 3080, DATE_NONE, DATE_NONE, DATE_NONE)
          .setISApproximate(false, true, false, false, false);
        return misc;
      }
      public static MiscType createProtoMagneticClamp() {
        misc.name = "Magnetic Clamps System";
        misc.setInternalName("ProtoMagneticClamp");
        misc.addLookupName("Proto Magnetic Clamp");
        misc.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(3070, 3080, DATE_NONE, DATE_NONE, DATE_NONE)
          .setClanApproximate(false, true, false, false, false);
        return misc;
      }
      public static MiscType createBAUMU() {
        misc.name = "UMU [BA]";
        misc.setInternalName(EquipmentTypeLookup.BA_UMU);
        misc.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(2840, 3059, 3065)
          .setClanApproximate(true, false, false);
        return misc;
      }
    }`,
    'weapons/srms/clan/streak/CLStreakSRM2.java': `class CLStreakSRM2 { public CLStreakSRM2() {
      name = "Streak SRM 2";
      setInternalName("CLStreakSRM2");
      addLookupName("Clan Streak SRM 2");
      tonnage = 1.0; criticalSlots = 1;
      techAdvancement.setTechBase(TechBase.CLAN)
        .setClanAdvancement(2819, 2822, 2830, DATE_NONE, DATE_NONE)
        .setClanApproximate(false, true, false, false, false);
    } }`,
    'weapons/srms/clan/streak/CLStreakSRM4.java': `class CLStreakSRM4 { public CLStreakSRM4() {
      name = "Streak SRM 4";
      setInternalName("CLStreakSRM4");
      addLookupName("Clan Streak SRM 4");
      tonnage = 2.0; criticalSlots = 1;
      techAdvancement.setTechBase(TechBase.CLAN)
        .setClanAdvancement(2819, 2822, 2830, DATE_NONE, DATE_NONE)
        .setClanApproximate(false, true, false, false, false);
    } }`,
    'weapons/srms/clan/streak/CLStreakSRM6.java': `class CLStreakSRM6 { public CLStreakSRM6() {
      name = "Streak SRM 6";
      setInternalName("CLStreakSRM6");
      addLookupName("Clan Streak SRM 6");
      tonnage = 3.0; criticalSlots = 2;
      techAdvancement.setTechBase(TechBase.CLAN)
        .setClanAdvancement(2819, 2822, 2830, DATE_NONE, DATE_NONE)
        .setClanApproximate(false, true, false, false, false);
    } }`,
    'equipment/AmmoType.java': `class AmmoType {
      private static AmmoType createCLStreakSRM2Ammo() {
        ammo.name = "Streak SRM 2 Ammo";
        ammo.setInternalName("Clan Streak SRM 2 Ammo");
        ammo.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(2819, 2822, 2830, DATE_NONE, DATE_NONE)
          .setClanApproximate(true, true, false, false, false);
        return ammo;
      }
      private static AmmoType createCLStreakSRM4Ammo() {
        ammo.name = "Streak SRM 4 Ammo";
        ammo.setInternalName("Clan Streak SRM 4 Ammo");
        ammo.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(2819, 2822, 2830, DATE_NONE, DATE_NONE)
          .setClanApproximate(true, true, false, false, false);
        return ammo;
      }
      private static AmmoType createCLStreakSRM6Ammo() {
        ammo.name = "Streak SRM 6 Ammo";
        ammo.setInternalName("Clan Streak SRM 6 Ammo");
        ammo.techAdvancement.setTechBase(TechBase.CLAN)
          .setClanAdvancement(2819, 2822, 2830, DATE_NONE, DATE_NONE)
          .setClanApproximate(true, true, false, false, false);
        return ammo;
      }
    }`,
  });

  const misc = 'miscellaneous/other.json';
  const weapons = 'weapons/missile-srm.json';
  const ammo = 'ammunition/srm.json';
  const cases = [
    [misc, 'extended-jump-jet-system', 'createExtendedJumpJet', 3071],
    [misc, 'boobytrap', 'createBoobyTrap', 1950],
    [misc, 'protomagneticclamp', 'createProtoMagneticClamp', 3070],
    [misc, 'umu-ba', 'createBAUMU', 2835],
    ...[2, 4, 6].flatMap((rack) => [
      [weapons, 'clan-streak-srm-' + rack, 'CLStreakSRM' + rack, 2819],
      [
        ammo,
        'clan-streak-srm-' + rack,
        'createCLStreakSRM' + rack + 'Ammo',
        2814,
      ],
    ]),
  ];
  const root = new URL(
    '../../../public/data/equipment/official/',
    import.meta.url,
  );
  for (const [file, id, expectedKey, expectedYear] of cases) {
    const { items } = JSON.parse(readFileSync(new URL(file, root), 'utf8'));
    const [item, duplicate] = items.filter((row) => row.id === id);
    const label = file + ':' + id;
    assert.ok(item && !duplicate, label);
    const matched = matchSource(item, file, records);
    assert.equal(matched.source?.key, expectedKey, label);
    const fresh = availabilityFor(matched.source, item);
    assert.equal(fresh?.introductionYear, expectedYear, label);
    assert.equal(item.introductionYear, fresh.introductionYear, label);
  }
});

test('shared-tech BattleMech weapons are not replaced by same-name battle armor variants', () => {
  const records = [
    {
      key: 'ISSRM2',
      kind: 'weapon',
      tech: 'ALL',
      names: ['SRM 2'],
      weight: 1,
      slots: 1,
    },
    {
      key: 'ISBASRM2',
      kind: 'weapon',
      tech: 'IS',
      names: ['SRM 2'],
      weight: 0.2,
      slots: 1,
    },
  ];
  const result = matchSource(
    {
      id: 'srm-2',
      name: 'SRM 2',
      techBase: 'INNER_SPHERE',
      weight: 1,
      criticalSlots: 1,
    },
    'weapons/missile-srm.json',
    records,
  );
  assert.equal(result.source.key, 'ISSRM2');
});
