"""FWS support tech ratings, Omni fire-control weight, and ConvFighter VSTOL source preservation.

Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 authority:
- BLKFixedWingSupportFile.java:108,132-147,170-172; BLKFile.java:527-529,922,1064-1068,1285-1287
- BLKConvFighterFile.java:165-167; BLKFile.java:897-899; FixedWingSupport.java:141-143
- BLKAeroSpaceFighterFile.java:88; BLKSmallCraftFile.java:122
- Entity.java:327-344,17817-17908; TechRating.java:42-48,102-104
- BuildingBlock.java:148,773-779 (case-insensitive block presence and lookup)
"""

from __future__ import annotations

import json
import logging
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'megameklab-conversion'))

from blk_aerospace_converter import convert_aerospace_blk
from blk_aerospace_qualifiers import parse_aerospace_armor, parse_aerospace_qualifiers
from blk_schema_writers import write_unit_json
from schema_gate import validate_unit


def _convert_text(blk_text: str, filename: str = 'unit.blk') -> dict:
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / filename
        source.write_text(blk_text, encoding='utf-8')
        unit = convert_aerospace_blk(source, logging.getLogger('aero-support-vstol'))
        assert unit is not None
        return unit


def _base_blk(unit_type: str, extra: str = '') -> str:
    heatsinks = '' if unit_type in ('FixedWingSupport', 'SmallCraft') else '<heatsinks>0</heatsinks>\n<sink_type>0</sink_type>\n'
    si = '<structural_integrity>4</structural_integrity>\n' if unit_type == 'SmallCraft' else ''
    return (
        f'<UnitType>\n{unit_type}\n</UnitType>\n'
        '<Name>\nTest Aircraft\n</Name>\n'
        '<Model>\nMK-1\n</Model>\n'
        '<year>\n3065\n</year>\n'
        '<type>\nIS Level 2\n</type>\n'
        '<tonnage>\n50\n</tonnage>\n'
        '<SafeThrust>\n4\n</SafeThrust>\n'
        '<fuel>\n160\n</fuel>\n'
        + heatsinks
        + si
        + '<armor>\n20\n15\n15\n10\n</armor>\n'
        + extra
    )


class FixedWingSupportQualifiersTest(unittest.TestCase):
    def test_fws_preserves_explicit_ratings_and_fire_control_weight(self):
        tags = {
            'UnitType': 'FixedWingSupport',
            'structural_tech_rating': '3',
            'engine_tech_rating': '4',
            'armor_tech_rating': '2',
            'baseChassisFireConWeight': '5.5',
        }
        result = parse_aerospace_qualifiers(tags)
        self.assertEqual(result, {
            'structuralTechRating': 3,
            'engineTechRating': 4,
            'armorTechRating': 2,
            'baseChassisFireConWeight': 5.5,
        })
        for field in ('structuralTechRating', 'engineTechRating', 'armorTechRating'):
            self.assertIs(type(result[field]), int, field)
        self.assertIs(type(result['baseChassisFireConWeight']), float)

    def test_fws_preserves_explicit_zero_ratings_and_zero_firecon_weight(self):
        # TechRating.A == 0 and baseChassisFireConWeight == 0.0 must survive (not dropped as falsy).
        tags = {
            'UnitType': 'FixedWingSupport',
            'structural_tech_rating': '0',
            'engine_tech_rating': '0',
            'armor_tech_rating': '0',
            'baseChassisFireConWeight': '0',
        }
        result = parse_aerospace_qualifiers(tags)
        self.assertEqual(result, {
            'structuralTechRating': 0,
            'engineTechRating': 0,
            'armorTechRating': 0,
            'baseChassisFireConWeight': 0.0,
        })
        for field in ('structuralTechRating', 'engineTechRating', 'armorTechRating'):
            self.assertIs(type(result[field]), int, field)
        self.assertIs(type(result['baseChassisFireConWeight']), float)

    def test_fws_accepts_full_tech_rating_range_zero_through_five(self):
        for idx in range(6):
            with self.subTest(rating=idx):
                result = parse_aerospace_qualifiers({
                    'UnitType': 'FixedWingSupport',
                    'structural_tech_rating': str(idx),
                    'engine_tech_rating': str(idx),
                    'armor_tech_rating': str(idx),
                })
                self.assertEqual(result, {
                    'structuralTechRating': idx,
                    'engineTechRating': idx,
                    'armorTechRating': idx,
                })

    def test_fws_keeps_absent_ratings_and_firecon_absent_without_defaulting(self):
        # Absence stays absent; never copy structural_tech_rating into omitted engine/armor ratings.
        self.assertEqual(parse_aerospace_qualifiers({'UnitType': 'FixedWingSupport'}), {})
        only_struct = parse_aerospace_qualifiers({
            'UnitType': 'FixedWingSupport',
            'structural_tech_rating': '3',
        })
        self.assertEqual(only_struct, {'structuralTechRating': 3})
        self.assertNotIn('engineTechRating', only_struct)
        self.assertNotIn('armorTechRating', only_struct)
        self.assertNotIn('baseChassisFireConWeight', only_struct)

    def test_fws_matches_tag_names_case_insensitively(self):
        # BuildingBlock.java:148,773-779 uses equalsIgnoreCase.
        result = parse_aerospace_qualifiers({
            'UnitType': 'FixedWingSupport',
            'Structural_Tech_Rating': '2',
            'ENGINE_TECH_RATING': '3',
            'Armor_Tech_Rating': '4',
            'basechassisfireconweight': '2.5',
        })
        self.assertEqual(result, {
            'structuralTechRating': 2,
            'engineTechRating': 3,
            'armorTechRating': 4,
            'baseChassisFireConWeight': 2.5,
        })

    def test_fws_invalid_or_out_of_range_values_fail_closed(self):
        bad_cases = (
            {'structural_tech_rating': '-1'},
            {'structural_tech_rating': '6'},
            {'structural_tech_rating': '2.5'},
            {'structural_tech_rating': ''},
            {'structural_tech_rating': 'C'},
            {'structural_tech_rating': 'nan'},
            {'structural_tech_rating': True},
            {'engine_tech_rating': '-1'},
            {'engine_tech_rating': '6'},
            {'engine_tech_rating': '1.5'},
            {'armor_tech_rating': '-1'},
            {'armor_tech_rating': '6'},
            {'armor_tech_rating': 'inf'},
            {'baseChassisFireConWeight': '-0.5'},
            {'baseChassisFireConWeight': 'nan'},
            {'baseChassisFireConWeight': 'inf'},
            {'baseChassisFireConWeight': ''},
            {'baseChassisFireConWeight': 'heavy'},
            {'baseChassisFireConWeight': False},
        )
        for bad in bad_cases:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                parse_aerospace_qualifiers({'UnitType': 'FixedWingSupport', **bad})

    def test_non_fws_loaders_ignore_support_ratings_and_firecon_weight(self):
        # BLKFile.java:922 writes <armor_tech_rating>0</armor_tech_rating> on ASF/CF/SC,
        # but only BLKFixedWingSupportFile reads support ratings or baseChassisFireConWeight.
        for unit_type in (None, 'Aero', 'AeroSpaceFighter', 'ConvFighter', 'SmallCraft'):
            tags = {
                **({} if unit_type is None else {'UnitType': unit_type}),
                'structural_tech_rating': '3',
                'engine_tech_rating': '3',
                'armor_tech_rating': '0',
                'baseChassisFireConWeight': '5.5',
            }
            with self.subTest(unit_type=unit_type):
                result = parse_aerospace_qualifiers(tags)
                for field in ('structuralTechRating', 'engineTechRating', 'armorTechRating', 'baseChassisFireConWeight'):
                    self.assertNotIn(field, result)

    def test_fws_end_to_end_conversion_preserves_ratings_firecon_and_bar_split(self):
        unit = _convert_text(_base_blk(
            'FixedWingSupport',
            '<omni>\n1\n</omni>\n'
            '<armor_type>\n47\n</armor_type>\n'
            '<barrating>\n7\n</barrating>\n'
            '<structural_tech_rating>\n4\n</structural_tech_rating>\n'
            '<engine_tech_rating>\n4\n</engine_tech_rating>\n'
            '<armor_tech_rating>\n3\n</armor_tech_rating>\n'
            '<baseChassisFireConWeight>\n5.5\n</baseChassisFireConWeight>\n',
        ))
        self.assertIs(unit['isOmni'], True)
        self.assertEqual(unit['structuralTechRating'], 4)
        self.assertEqual(unit['engineTechRating'], 4)
        self.assertEqual(unit['armorTechRating'], 3)
        self.assertEqual(unit['baseChassisFireConWeight'], 5.5)
        # BAR split (barRating vs barMaterialRating) remains completely intact.
        self.assertEqual(unit['armor']['type'], 'BAR')
        self.assertEqual(unit['armor']['barRating'], 7)
        self.assertEqual(unit['armor']['barMaterialRating'], 6)
        self.assertEqual(validate_unit(unit), [])
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp) / 'fws.json'
            write_unit_json(dest, unit)
            self.assertEqual(json.loads(dest.read_text(encoding='utf-8')), unit)


class ConvFighterVstolQualifiersTest(unittest.TestCase):
    def test_conv_fighter_vstol_uses_case_insensitive_presence(self):
        # BLKConvFighterFile.java:165-167 calls dataFile.exists("vstol"); BuildingBlock.java:148,773-779.
        for tag, payload in (
            ('vstol', '1'),
            ('vstol', '0'),
            ('vstol', 'false'),
            ('vstol', ''),
            ('VSTOL', '1'),
            ('Vstol', '1'),
        ):
            with self.subTest(tag=tag, payload=payload):
                self.assertEqual(
                    parse_aerospace_qualifiers({'UnitType': 'ConvFighter', tag: payload}),
                    {'vstol': True},
                )

    def test_conv_fighter_absent_vstol_stays_absent(self):
        result = parse_aerospace_qualifiers({'UnitType': 'ConvFighter'})
        self.assertNotIn('vstol', result)
        unit = _convert_text(_base_blk('ConvFighter'))
        self.assertNotIn('vstol', unit)
        self.assertEqual(validate_unit(unit), [])

    def test_non_conv_fighter_loaders_never_emit_vstol(self):
        # BLKFile.java:897-898 writes <vstol>1</vstol> on FWS with VSTOLChassisMod (e.g. King Karnov),
        # but BLKFixedWingSupportFile never reads <vstol> (FixedWingSupport.java:141-143 uses VSTOLChassisMod).
        # BLKAeroSpaceFighterFile:88 and BLKSmallCraftFile:122 hardcode setVSTOL(true) and never read <vstol>.
        for unit_type in (None, 'Aero', 'AeroSpaceFighter', 'FixedWingSupport', 'SmallCraft'):
            tags = {**({} if unit_type is None else {'UnitType': unit_type}), 'vstol': '1'}
            with self.subTest(unit_type=unit_type):
                self.assertNotIn('vstol', parse_aerospace_qualifiers(tags))

    def test_fws_with_vstol_tag_and_chassis_mod_omits_vstol_and_keeps_ratings(self):
        unit = _convert_text(_base_blk(
            'FixedWingSupport',
            '<vstol>\n1\n</vstol>\n'
            '<armor_type>\n48\n</armor_type>\n'
            '<barrating>\n7\n</barrating>\n'
            '<structural_tech_rating>\n3\n</structural_tech_rating>\n'
            '<engine_tech_rating>\n3\n</engine_tech_rating>\n'
            '<armor_tech_rating>\n3\n</armor_tech_rating>\n'
            '<Body Equipment>\nPropChassisMod\nVSTOLChassisMod\n</Body Equipment>\n',
        ))
        self.assertNotIn('vstol', unit)
        self.assertEqual(unit['structuralTechRating'], 3)
        self.assertEqual(unit['engineTechRating'], 3)
        self.assertEqual(unit['armorTechRating'], 3)
        self.assertEqual(unit['armor']['type'], 'BAR')
        self.assertEqual(unit['armor']['barRating'], 7)
        self.assertNotIn('barMaterialRating', unit['armor'])
        self.assertEqual(validate_unit(unit), [])

    def test_conv_fighter_end_to_end_preserves_vstol_and_ignores_armor_tech_rating(self):
        unit = _convert_text(_base_blk(
            'ConvFighter',
            '<vstol>\n1\n</vstol>\n'
            '<armor_type>\n0\n</armor_type>\n'
            '<armor_tech_rating>\n0\n</armor_tech_rating>\n',
        ))
        self.assertIs(unit['vstol'], True)
        self.assertNotIn('armorTechRating', unit)
        self.assertNotIn('structuralTechRating', unit)
        self.assertNotIn('engineTechRating', unit)
        self.assertEqual(validate_unit(unit), [])
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp) / 'cf.json'
            write_unit_json(dest, unit)
            self.assertEqual(json.loads(dest.read_text(encoding='utf-8')), unit)

    def test_bar_armor_split_helper_unchanged(self):
        self.assertEqual(
            parse_aerospace_armor({'armor_type': '47', 'barrating': '7'}, reads_bar_rating=True),
            {'type': 'BAR', 'barRating': 7, 'barMaterialRating': 6},
        )
        self.assertEqual(
            parse_aerospace_armor({'armor_type': '47', 'barrating': '7'}, reads_bar_rating=False),
            {'type': 'BAR'},
        )


if __name__ == '__main__':
    unittest.main()
