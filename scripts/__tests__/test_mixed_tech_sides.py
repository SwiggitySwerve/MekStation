"""Mixed Tech component sides (rows 2.1.3 engine, 2.1.5 armor) follow the pinned loaders, MegaMek 48fcb2f64.

Armor: ArmorType.forEntity:96-101 -> TechConstants.isClan:394-398 (Clan levels in the shared vocabulary);
the level comes from armor_tech_level, else armor_tech, else the chassis side (BLKFile:1951-1958); support
vehicles read only armor_tech_level (BLKFile:505-524). Engine: MtfFile:387-392 + Entity.itemOppositeTech:13668-13674
for meks; BLK clan_engine, else the chassis side (BLKTankFile:144-151, BLKAeroSpaceFighterFile:115-123); the
LargeSupportTank engine follows the chassis (BLKLargeSupportTankFile:98-101); SupportTank, SupportVTOL,
FixedWingSupport and SmallCraft never set CLAN_ENGINE.
"""
import json
import logging
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'megameklab-conversion'))
from blk_aerospace_converter import convert_aerospace_blk
from blk_common import extract_tags, remove_comments
from blk_unit_fields import untagged_mixed_clan_engine
from blk_infantry_converter import convert_infantry_blk
from blk_vehicle_converter import convert_vehicle_blk
from enum_mapping_tables import BLK_ENGINE_SIDE, CLAN_TECH_LEVELS
from mtf_converter import MTFParser, dataclass_to_dict
from schema_gate import validate_unit

SHARED_VOCABULARY = json.loads(
    (Path(__file__).resolve().parents[2] / 'src/types/formats/mtf-component-vocabulary.json').read_text(encoding='utf-8-sig'))

FIXTURES = json.loads((Path(__file__).parent / 'fixtures' / 'blk_mixed_chassis.json').read_text(encoding='utf-8'))
BODY = {f['path']: f['body'].replace('\r\n', '\n') for f in FIXTURES}
TANK = BODY['vehicles/3150/Bardiche Heavy Strike Tank C.blk']
VTOL = BODY['vehicles/XTRs/Pirates/Anhur P-Stealth.blk']
ASF = BODY['fighters/TRO3067 Unabridged/IS Aerospace/Corax CRX-OR.blk']
INFANTRY = BODY['infantry/Clan/Clan Engineer Point (Demolition).blk']


def set_tag(body, name, value):
    """Replace, add (value given) or drop (value None) one BLK tag."""
    body = re.sub(rf'\n<{name}>.*?</{name}>\n', '\n', body, flags=re.S)
    return body if value is None else body + f'\n<{name}>\n{value}\n</{name}>\n'


def convert(converter, body):
    with tempfile.TemporaryDirectory() as temp:
        source = Path(temp) / 'source.blk'
        source.write_text(body, encoding='utf-8')
        unit = converter(source, logging.getLogger('mixed-tech-sides-test'))
    assert unit is not None
    return unit


def mtf(techbase, engine):
    return dataclass_to_dict(MTFParser()._parse_lines(
        ['chassis:Test', 'model:T', 'techbase:' + techbase, 'engine:' + engine], 'source.mtf'))


class VocabularyTest(unittest.TestCase):
    def test_clan_tech_levels_are_techconstants_isclan(self):
        # TechConstants.java:55-75 numbering; isClan:394-398 (ALL_CLAN 12 included, unknown -1 excluded).
        self.assertEqual(CLAN_TECH_LEVELS, frozenset({2, 6, 8, 10, 12}))

    def test_blk_engine_side_is_the_shared_loader_table(self):
        # One owner with blkEngineIdentity.ts. MekFileParser.java:233 routes Naval, Surface and Hydrofoil
        # through BLKTankFile, so they take the chassis side like Tank.
        self.assertEqual(BLK_ENGINE_SIDE, SHARED_VOCABULARY['blkEngineSide']['loaders'])
        for loader in ('Tank', 'Naval', 'Surface', 'Hydrofoil', 'LargeSupportTank'):
            self.assertEqual(BLK_ENGINE_SIDE[loader], 'chassis')
        for loader in ('SupportTank', 'SupportVTOL', 'FixedWingSupport', 'SmallCraft'):
            self.assertEqual(BLK_ENGINE_SIDE[loader], 'innerSphere')


class MekEngineSideTest(unittest.TestCase):
    def test_every_mixed_mek_states_its_engine_side(self):
        for techbase, engine, side in [
            ('Mixed (IS Chassis)', '300 XXL (Clan) Engine', 'CLAN'),
            ('Mixed (IS Chassis)', '285 XL Engine(IS)', 'INNER_SPHERE'),
            ('Mixed (IS Chassis)', '200 Fusion Engine', 'INNER_SPHERE'),
            ('Mixed (IS Chassis)', '250 XL (C) Engine', 'CLAN'),
            ('Mixed (Clan Chassis)', '350 XXL (Clan) Engine', 'CLAN'),
            ('Mixed (Clan Chassis)', '300 Fusion Engine', 'CLAN'),
            ('Mixed (Clan Chassis)', '375 XL Engine(IS)', 'INNER_SPHERE'),
            ('Mixed (Clan Chassis)', '300 Light Fusion Engine(Inner Sphere)', 'INNER_SPHERE'),
        ]:
            with self.subTest(techbase=techbase, engine=engine):
                unit = mtf(techbase, engine)
                self.assertEqual(unit['componentTechBases']['engine'], side)
                self.assertEqual(list(unit['componentTechBases']), ['chassis', 'engine'])

    def test_xl_token_side_equals_the_engine_field(self):
        for techbase, engine in [('Mixed (IS Chassis)', '300 XL (Clan) Engine'),
                                 ('Mixed (IS Chassis)', '300 XL Engine(IS)'),
                                 ('Mixed (Clan Chassis)', '300 XL (Clan) Engine'),
                                 ('Mixed (Clan Chassis)', '300 XL Engine(IS)'),
                                 # Lines whose text alone hides the side: the token must follow the
                                 # same engine-side rule as the field (review of 42c24c51c, xl_probe.py).
                                 ('Mixed (IS Chassis)', '250 XL (C) Engine'),
                                 ('Mixed (Clan Chassis)', '300 XL Engine')]:
            with self.subTest(techbase=techbase, engine=engine):
                unit = mtf(techbase, engine)
                token_side = {'CLAN_XL': 'CLAN', 'XL': 'INNER_SPHERE'}[unit['engine']['type']]
                self.assertEqual(token_side, unit['componentTechBases']['engine'])

    def test_non_mixed_meks_gain_no_engine_side(self):
        for techbase in ['Inner Sphere', 'Clan']:
            with self.subTest(techbase=techbase):
                self.assertNotIn('componentTechBases', mtf(techbase, '300 XL Engine'))


class BlkArmorSideTest(unittest.TestCase):
    def test_level_selects_the_side_independently_of_the_chassis(self):
        cases = [  # (body, header, armor_tech_level, expected)
            (TANK, 'Mixed (IS Chassis) Experimental', 6, 'CLAN'),
            (TANK, 'Mixed (IS Chassis)', 2, 'CLAN'),
            (TANK, 'Mixed (IS Chassis)', 12, 'CLAN'),
            (TANK, 'Mixed (Clan Chassis)', 5, 'INNER_SPHERE'),
            (TANK, 'Mixed (Clan Chassis)', -1, 'INNER_SPHERE'),
            (TANK, 'Mixed (Clan Chassis)', 8, 'CLAN'),
            (VTOL, 'Mixed (Clan Chassis)', 7, 'INNER_SPHERE'),
            (ASF, 'Mixed (Clan Chassis)', 2, 'CLAN'),
            (ASF, 'Mixed (IS Chassis)', 10, 'CLAN'),
        ]
        for body, header, level, side in cases:
            with self.subTest(header=header, level=level):
                body = set_tag(set_tag(body, 'type', header), 'armor_tech_level', level)
                converter = convert_aerospace_blk if 'AeroSpaceFighter' in body else convert_vehicle_blk
                unit = convert(converter, body)
                self.assertEqual(unit['componentTechBases']['armor'], side)
                self.assertEqual(list(unit['componentTechBases']), ['chassis', 'armor'])

    def test_armor_tech_is_the_legacy_fallback_and_absence_inherits_the_chassis(self):
        base = set_tag(set_tag(TANK, 'type', 'Mixed (IS Chassis)'), 'armor_tech_level', None)
        self.assertEqual(convert(convert_vehicle_blk, set_tag(base, 'armor_tech', 8))['componentTechBases']['armor'],
                         'CLAN')
        self.assertEqual(convert(convert_vehicle_blk, base)['componentTechBases']['armor'], 'INNER_SPHERE')
        clan = set_tag(base, 'type', 'Mixed (Clan Chassis)')
        self.assertEqual(convert(convert_vehicle_blk, clan)['componentTechBases']['armor'], 'CLAN')

    def test_infantry_and_non_mixed_units_gain_no_armor_side(self):
        self.assertEqual(convert(convert_infantry_blk, INFANTRY)['componentTechBases'], {'chassis': 'CLAN'})
        # Same-side TANK (Reactive 2 with Clan level 6 or omitted), single-sided VTOL (Stealth 22),
        # and side-neutral ASF (Standard 0) stay sparse on a pure header; TANK keeps its explicit IS
        # Reactive level 7 when given a pure Clan header.
        for body, converter in [
            (set_tag(TANK, 'armor_tech_level', None), convert_vehicle_blk),
            (set_tag(TANK, 'armor_tech_level', 6), convert_vehicle_blk),
            (VTOL, convert_vehicle_blk),
            (ASF, convert_aerospace_blk),
        ]:
            unit = convert(converter, set_tag(body, 'type', 'Clan Level 3'))
            self.assertNotIn('componentTechBases', unit)
        self.assertEqual(
            convert(convert_vehicle_blk, set_tag(TANK, 'type', 'Clan Level 3')).get('componentTechBases'),
            {'armor': 'INNER_SPHERE'},
        )


class BlkEngineSideTest(unittest.TestCase):
    def test_untagged_mixed_engines_take_the_loader_side(self):
        for body, converter, header, side in [
            (TANK, convert_vehicle_blk, 'Mixed (Clan Chassis)', True),
            (TANK, convert_vehicle_blk, 'Mixed (IS Chassis)', False),
            (ASF, convert_aerospace_blk, 'Mixed (Clan Chassis)', True),
            (ASF, convert_aerospace_blk, 'Mixed (IS Chassis)', False),
        ]:
            with self.subTest(header=header, unit=converter.__name__):
                unit = convert(converter, set_tag(set_tag(body, 'type', header), 'clan_engine', None))
                self.assertIs(unit['clanEngine'], side)

    def test_untagged_mixed_naval_takes_the_chassis_side(self):
        # MekFileParser.java:233: a Naval BLK loads through BLKTankFile (:144-151), so it takes the chassis side.
        for header, side in [('Mixed (Clan Chassis)', True), ('Mixed (IS Chassis)', False)]:
            with self.subTest(header=header):
                body = set_tag(set_tag(set_tag(TANK, 'UnitType', 'Naval'), 'type', header), 'clan_engine', None)
                self.assertIs(convert(convert_vehicle_blk, body)['clanEngine'], side)

    def test_untagged_mixed_unknown_loader_is_refused(self):
        # MekFileParser.java:233-258 routes no loader for UnitType Hover ("Unknown UnitType"), so no side is pinned.
        # The vehicle converter refuses Hover earlier (armor layout), so the engine rule is called on the tags directly.
        body = set_tag(set_tag(TANK, 'type', 'Mixed (Clan Chassis)'), 'clan_engine', None)
        self.assertIs(untagged_mixed_clan_engine(extract_tags(remove_comments(body))), True)
        with self.assertRaisesRegex(ValueError, 'No pinned engine-side rule'):
            untagged_mixed_clan_engine(extract_tags(remove_comments(set_tag(body, 'UnitType', 'Hover'))))

    def test_a_present_tag_wins_over_the_chassis(self):
        unit = convert(convert_vehicle_blk, set_tag(set_tag(VTOL, 'type', 'Mixed (Clan Chassis)'), 'clan_engine', 'false'))
        self.assertIs(unit['clanEngine'], False)

    def test_support_loaders_never_set_a_clan_engine(self):
        body = set_tag(set_tag(set_tag(ASF, 'UnitType', 'FixedWingSupport'), 'type', 'Mixed (Clan Chassis)'),
                       'clan_engine', None)
        self.assertIs(convert(convert_aerospace_blk, body)['clanEngine'], False)

    def test_non_mixed_untagged_units_stay_untouched(self):
        unit = convert(convert_vehicle_blk, set_tag(set_tag(TANK, 'type', 'Clan Level 3'), 'clan_engine', None))
        self.assertNotIn('clanEngine', unit)


class PureHeaderOppositeArmorSideTest(unittest.TestCase):
    """Pure-header BLK units preserve componentTechBases.armor only for explicit opposite two-sided armor.

    Pinned MegaMek 48fcb2f64: ArmorType.java:70-82,122-210 (two-sided codes),
    BLKFile.java:501-525 (loadSVArmor: armor_tech_level only),
    BLKFile.java:1950-1959 (setArmorTechLevelFromDataFile: armor_tech_level else armor_tech),
    BLKSmallCraftFile.java:154-163 (absent/0 normalized to T_ARMOR_AEROSPACE=41),
    TechConstants.java:394-399 (isClan).
    """

    @staticmethod
    def _small_craft(header='Clan Level 2', armor_type='41', armor_tech_level='1', armor_tech=None):
        body = set_tag(set_tag(ASF, 'UnitType', 'SmallCraft'), 'type', header)
        body = set_tag(body, 'structural_integrity', '5')
        body = set_tag(body, 'armor_type', armor_type)
        body = set_tag(body, 'armor_tech_level', armor_tech_level)
        return set_tag(body, 'armor_tech', armor_tech)

    @staticmethod
    def _support_tank(header='IS Level 2', armor_type='1', armor_tech_level=None, armor_tech=None, barrating=None):
        body = set_tag(set_tag(TANK, 'UnitType', 'SupportTank'), 'type', header)
        body = set_tag(body, 'armor_type', armor_type)
        body = set_tag(body, 'armor_tech_level', armor_tech_level)
        body = set_tag(body, 'armor_tech', armor_tech)
        return set_tag(body, 'barrating', barrating)

    def test_pure_clan_two_sided_explicit_is_level_preserves_armor_side_and_passes_schema(self):
        # Mirrors base Chalchiuhtotolin Support Tank.blk (Tank, Clan Level 2, code 1, level -1)
        # and Bus S-7AC.blk (SmallCraft, Clan Level 2, code 41, level 1).
        tank = set_tag(set_tag(set_tag(TANK, 'type', 'Clan Level 2'), 'armor_type', '1'), 'armor_tech_level', '-1')
        tank_unit = convert(convert_vehicle_blk, tank)
        self.assertEqual(tank_unit['techBase'], 'CLAN')
        self.assertEqual(tank_unit.get('componentTechBases'), {'armor': 'INNER_SPHERE'})
        self.assertEqual(list(tank_unit)[-1], 'componentTechBases')
        self.assertEqual(validate_unit(tank_unit), [])

        sc = self._small_craft(header='Clan Level 2', armor_type='41', armor_tech_level='1')
        sc_unit = convert(convert_aerospace_blk, sc)
        self.assertEqual(sc_unit['techBase'], 'CLAN')
        self.assertEqual(sc_unit.get('componentTechBases'), {'armor': 'INNER_SPHERE'})
        self.assertEqual(list(sc_unit)[-1], 'componentTechBases')
        self.assertEqual(validate_unit(sc_unit), [])

    def test_small_craft_absent_and_zero_armor_normalize_to_two_sided_aerospace_code_41(self):
        # BLKSmallCraftFile.java:154-161 normalizes absent and 0 to T_ARMOR_AEROSPACE (41).
        for armor_type in (None, '0'):
            with self.subTest(armor_type=armor_type):
                sc = self._small_craft(header='Clan Level 2', armor_type=armor_type, armor_tech_level='1')
                unit = convert(convert_aerospace_blk, sc)
                self.assertEqual(unit['armor']['type'], 'AEROSPACE')
                self.assertEqual(unit.get('componentTechBases'), {'armor': 'INNER_SPHERE'})

    def test_pure_is_two_sided_explicit_clan_level_and_legacy_armor_tech_preserve_opposite_side(self):
        for body, converter, code in [
            (TANK, convert_vehicle_blk, '1'),   # Ferro-Fibrous
            (TANK, convert_vehicle_blk, '2'),   # Reactive
            (TANK, convert_vehicle_blk, '3'),   # Reflective
            (ASF, convert_aerospace_blk, '19'), # Ferro-Aluminum
        ]:
            with self.subTest(code=code):
                src = set_tag(set_tag(set_tag(body, 'type', 'IS Level 2'), 'armor_type', code), 'armor_tech_level', '2')
                unit = convert(converter, src)
                self.assertEqual(unit.get('componentTechBases'), {'armor': 'CLAN'})

        # Non-SV legacy armor_tech fallback (BLKFile.java:1953-1954).
        legacy = set_tag(set_tag(set_tag(set_tag(TANK, 'type', 'Clan Level 2'), 'armor_type', '1'),
                                 'armor_tech_level', None), 'armor_tech', '1')
        self.assertEqual(convert(convert_vehicle_blk, legacy).get('componentTechBases'), {'armor': 'INNER_SPHERE'})

        # Explicit armor_tech_level takes precedence over legacy armor_tech: same-side stays sparse.
        override = set_tag(legacy, 'armor_tech_level', '2')
        self.assertNotIn('componentTechBases', convert(convert_vehicle_blk, override))

    def test_pure_same_side_and_absent_armor_tech_keep_sparsity(self):
        cases = [
            (set_tag(set_tag(set_tag(TANK, 'type', 'Clan Level 2'), 'armor_type', '1'), 'armor_tech_level', '2'),
             convert_vehicle_blk),
            (set_tag(set_tag(set_tag(TANK, 'type', 'Clan Level 2'), 'armor_type', '1'), 'armor_tech_level', None),
             convert_vehicle_blk),
            (set_tag(set_tag(set_tag(TANK, 'type', 'IS Level 2'), 'armor_type', '1'), 'armor_tech_level', '1'),
             convert_vehicle_blk),
            (self._small_craft(header='Clan Level 2', armor_type='41', armor_tech_level='2'),
             convert_aerospace_blk),
            (self._small_craft(header='Clan Level 2', armor_type='41', armor_tech_level=None),
             convert_aerospace_blk),
        ]
        for body, converter in cases:
            with self.subTest(converter=converter.__name__):
                self.assertNotIn('componentTechBases', convert(converter, body))

    def test_side_neutral_and_single_sided_armors_never_invent_a_pure_side(self):
        # Single-sided/side-neutral codes in ArmorType.java: 0 Standard, 4 Hardened, 6 Heavy FF (7 pinned IS units),
        # 16 Ferro-Lamellor, 22 Vehicular Stealth, 40 Primitive Aero, 43..51 SV BAR.
        cases = [
            (TANK, convert_vehicle_blk, 'IS Level 2', '6', '2'),
            (VTOL, convert_vehicle_blk, 'IS Level 2', '6', '2'),
            (TANK, convert_vehicle_blk, 'Clan Level 2', '0', '1'),
            (TANK, convert_vehicle_blk, 'IS Level 2', '4', '2'),
            (TANK, convert_vehicle_blk, 'IS Level 2', '16', '2'),
            (VTOL, convert_vehicle_blk, 'Clan Level 3', '22', '7'),
            (ASF, convert_aerospace_blk, 'Clan Level 3', '0', '1'),
            (self._small_craft(header='Clan Level 2', armor_type='40', armor_tech_level='1'),
             convert_aerospace_blk, None, None, None),
            (self._support_tank(header='IS Level 2', armor_type='43', armor_tech_level='2', barrating='5'),
             convert_vehicle_blk, None, None, None),
            (self._support_tank(header='IS Level 2', armor_type=None, armor_tech_level='2', barrating='5'),
             convert_vehicle_blk, None, None, None),
        ]
        for body, converter, header, code, level in cases:
            if header is not None:
                body = set_tag(set_tag(set_tag(body, 'type', header), 'armor_type', code), 'armor_tech_level', level)
            with self.subTest(header=header, code=code):
                self.assertNotIn('componentTechBases', convert(converter, body))

    def test_support_loaders_ignore_unconsumed_legacy_armor_tech_but_honor_armor_tech_level(self):
        # BLKFile.loadSVArmor:501-525 reads armor_tech_level only; armor_tech is unconsumed (even if malformed).
        for unit_type, converter, base in [
            ('SupportTank', convert_vehicle_blk, TANK),
            ('SupportVTOL', convert_vehicle_blk, VTOL),
            ('FixedWingSupport', convert_aerospace_blk, ASF),
        ]:
            for legacy_value in ('2', 'bad'):
                with self.subTest(unit_type=unit_type, armor_tech=legacy_value):
                    body = set_tag(set_tag(set_tag(base, 'UnitType', unit_type), 'type', 'IS Level 2'),
                                   'armor_type', '1')
                    body = set_tag(set_tag(body, 'armor_tech_level', None), 'armor_tech', legacy_value)
                    self.assertNotIn('componentTechBases', convert(converter, body))

            with self.subTest(unit_type=unit_type, armor_tech_level='2'):
                body = set_tag(set_tag(set_tag(base, 'UnitType', unit_type), 'type', 'IS Level 2'),
                               'armor_type', '1')
                body = set_tag(set_tag(body, 'armor_tech_level', '2'), 'armor_tech', None)
                self.assertEqual(convert(converter, body).get('componentTechBases'), {'armor': 'CLAN'})

    def test_split_patchwork_is_ignored_on_pure_headers(self):
        pw_tank = set_tag(set_tag(set_tag(TANK, 'type', 'Clan Level 2'), 'armor_type', '7'), 'armor_tech_level', '1')
        for loc in ('Front', 'Right', 'Left', 'Rear', 'Turret'):
            pw_tank = set_tag(pw_tank, f'{loc}_armor_type', '1')
        self.assertNotIn('componentTechBases', convert(convert_vehicle_blk, pw_tank))

        pw_asf = set_tag(set_tag(set_tag(ASF, 'type', 'Clan Level 2'), 'armor_type', '19'), 'armor_tech_level', '1')
        pw_asf = set_tag(pw_asf, 'Nose_armor_type', '19')
        self.assertNotIn('componentTechBases', convert(convert_aerospace_blk, pw_asf))

    def test_two_sided_blk_armor_codes_match_pinned_armortype_pairs(self):
        from blk_unit_fields import TWO_SIDED_BLK_ARMOR_CODES
        # MegaMek 48fcb2f64 ArmorType.java:122-210: every T_ARMOR_* with distinct IS and Clan ArmorType instances.
        self.assertEqual(
            TWO_SIDED_BLK_ARMOR_CODES,
            frozenset({1, 2, 3, 11, 12, 13, 19, 28, 31, 32, 33, 37, 38, 41}),
        )


if __name__ == '__main__':
    unittest.main()
