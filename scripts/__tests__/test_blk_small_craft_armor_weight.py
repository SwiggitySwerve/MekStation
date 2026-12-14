"""Small Craft <armorWeight> offline converter parity tests.

Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 authority:
- BLKSmallCraftFile.java:125-128,154-183,200-204
- BLKFile.java:1368-1373,1950-1959
- SmallCraft.java:153-155,783-796
- BLKAeroSpaceFighterFile.java:212; BLKConvFighterFile.java:174; BLKFixedWingSupportFile.java:168
- BuildingBlock.java:148,342-372,496-500,773-779
- TechConstants.java:394-399
"""

from __future__ import annotations

import hashlib
import json
import logging
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

CONVERTER_DIR = Path(__file__).resolve().parents[1] / 'megameklab-conversion'
sys.path.insert(0, str(CONVERTER_DIR))

from blk_aerospace_converter import convert_aerospace_blk
from blk_schema_writers import write_unit_json
from schema_gate import validate_unit

FIXTURES = Path(__file__).parent / 'fixtures' / 'aerospace_source_qualifiers.json'


def _load_pinned_fixture(source_path: str) -> dict:
    fixtures = json.loads(FIXTURES.read_text(encoding='utf-8'))['fixtures']
    fixture = next(row for row in fixtures if row['source'] == source_path)
    assert hashlib.sha256(fixture['blk'].encode('utf-8')).hexdigest() == fixture['sha256']
    return fixture


def _convert_text(blk_text: str, filename: str = 'unit.blk') -> dict:
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / filename
        source.write_text(blk_text, encoding='utf-8')
        unit = convert_aerospace_blk(source, logging.getLogger('small-craft-armor-weight'))
        assert unit is not None
        return unit


def _small_craft_blk(
    *,
    tech_type: str = 'IS Level 2',
    tonnage: str = '100',
    motion_type: str = 'Aerodyne',
    si: str | None = '5',
    armor: str | None = '60\n40\n40\n40',
    armor_type: str | None = '41',
    extra: str = '',
) -> str:
    parts = [
        '<UnitType>\nSmallCraft\n</UnitType>',
        '<Name>\nTest Shuttle\n</Name>',
        '<Model>\nSC-1\n</Model>',
        '<year>\n3060\n</year>',
        f'<type>\n{tech_type}\n</type>',
        f'<tonnage>\n{tonnage}\n</tonnage>',
        f'<motion_type>\n{motion_type}\n</motion_type>',
        '<SafeThrust>\n4\n</SafeThrust>',
        '<fuel>\n160\n</fuel>',
        '<heatsinks>\n0\n</heatsinks>',
        '<sink_type>\n0\n</sink_type>',
    ]
    if si is not None:
        parts.append(f'<structural_integrity>\n{si}\n</structural_integrity>')
    if armor_type is not None:
        parts.append(f'<armor_type>\n{armor_type}\n</armor_type>')
    if armor is not None:
        parts.append(f'<armor>\n{armor}\n</armor>')
    if extra:
        parts.append(extra.strip())
    return '\n'.join(parts) + '\n'


def _fighter_or_fws_blk(unit_type: str, extra: str = '') -> str:
    heatsinks = '' if unit_type == 'FixedWingSupport' else '<heatsinks>\n10\n</heatsinks>\n<sink_type>\n0\n</sink_type>\n'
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
        + '<armor>\n20\n15\n15\n10\n</armor>\n'
        + extra
    )


class SmallCraftArmorWeightDivergenceTest(unittest.TestCase):
    def test_pinned_dragonstar_preserves_divergent_over_and_under_paid_mass_and_omits_match(self):
        # Dragonstar Assault Transport (3060): IS 150 t, SI 6 (24 bonus), 288 pts -> 264 / 16 = 16.5 t installed.
        fixture = _load_pinned_fixture('smallcraft/HBHK/Dragonstar Assault Transport (3060).blk')
        base_unit = _convert_text(fixture['blk'], 'Dragonstar.blk')
        self.assertNotIn('paidTonnage', base_unit['armor'])
        self.assertEqual(validate_unit(base_unit), [])

        # Divergent over-paid mass preserved + all existing fields identical.
        over = _convert_text(fixture['blk'] + '\n<armorWeight>\n18.5\n</armorWeight>\n', 'Dragonstar.blk')
        self.assertEqual(over['armor']['paidTonnage'], 18.5)
        self.assertEqual(validate_unit(over), [])
        over_without_paid = {**over, 'armor': {k: v for k, v in over['armor'].items() if k != 'paidTonnage'}}
        self.assertEqual(over_without_paid, base_unit)
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp) / 'dragonstar.json'
            write_unit_json(dest, over)
            self.assertEqual(json.loads(dest.read_text(encoding='utf-8')), over)

        # Divergent under-paid mass preserved.
        under = _convert_text(fixture['blk'] + '\n<armorWeight>\n14.5\n</armorWeight>\n', 'Dragonstar.blk')
        self.assertEqual(under['armor']['paidTonnage'], 14.5)
        self.assertEqual(validate_unit(under), [])

        # Matched paid mass omitted (exact and within TS owner's binary64 ULP boundary).
        matched = _convert_text(fixture['blk'] + '\n<armorWeight>\n16.5\n</armorWeight>\n', 'Dragonstar.blk')
        self.assertNotIn('paidTonnage', matched['armor'])
        self.assertEqual(matched, base_unit)
        ulp_matched = _convert_text(
            fixture['blk'] + '\n<armorWeight>\n16.500000000000004\n</armorWeight>\n',
            'Dragonstar.blk',
        )
        self.assertNotIn('paidTonnage', ulp_matched['armor'])

    def test_explicit_zero_paid_mass_preserved_when_divergent_and_omitted_when_si_bonus_only(self):
        fixture = _load_pinned_fixture('smallcraft/HBHK/Dragonstar Assault Transport (3060).blk')
        for token in ('0', '0.0', '-0', '-0.0'):
            with self.subTest(token=token):
                unit = _convert_text(fixture['blk'] + f'\n<armorWeight>\n{token}\n</armorWeight>\n')
                self.assertIn('paidTonnage', unit['armor'])
                self.assertEqual(unit['armor']['paidTonnage'], 0)
                self.assertEqual(validate_unit(unit), [])

        # SI=6 gives 24 free armor points; 20 total points -> 0 t installed, so paid 0 matches and is omitted.
        bonus_only = _convert_text(_small_craft_blk(
            si='6',
            armor='8\n4\n4\n4',
            extra='<armorWeight>\n0\n</armorWeight>\n',
        ))
        self.assertNotIn('paidTonnage', bonus_only['armor'])
        self.assertEqual(validate_unit(bonus_only), [])

    def test_case_insensitive_armor_weight_tag_matching(self):
        # BuildingBlock.java:148,773-779 matches BLK block names case-insensitively.
        # 100 t IS Aerodyne, SI 5 (20 bonus), 180 pts -> net 160 / 16 = 10 t installed.
        for tag_name in ('armorWeight', 'armorweight', 'ARMORWEIGHT', 'ArmorWeight'):
            with self.subTest(tag_name=tag_name):
                unit = _convert_text(_small_craft_blk(extra=f'<{tag_name}>\n12.5\n</{tag_name}>\n'))
                self.assertEqual(unit['armor']['paidTonnage'], 12.5)
                self.assertEqual(validate_unit(unit), [])

    def test_pinned_bus_s7ac_cross_tech_armor_side_uses_is_density_on_clan_hull(self):
        # Bus S-7AC: Clan Level 2 hull + armor_type=41 + armor_tech_level=1 (IS), SI=5 (20 bonus),
        # armor=96+30+30+40=196 pts -> net 176 pts -> 11.0 t at IS 16 ppt (vs 9.0 t at Clan 20 ppt).
        fixture = _load_pinned_fixture('smallcraft/TRO 3057r/Bus S-7AC.blk')

        matched_is = _convert_text(fixture['blk'] + '\n<armorWeight>\n11\n</armorWeight>\n', 'Bus.blk')
        self.assertEqual(matched_is['componentTechBases'], {'armor': 'INNER_SPHERE'})
        self.assertNotIn('paidTonnage', matched_is['armor'])
        self.assertEqual(validate_unit(matched_is), [])

        # 9.0 t would falsely match Clan 20 ppt, but diverges from true IS 11.0 t installed.
        clan_false_match = _convert_text(fixture['blk'] + '\n<armorWeight>\n9\n</armorWeight>\n', 'Bus.blk')
        self.assertEqual(clan_false_match['componentTechBases'], {'armor': 'INNER_SPHERE'})
        self.assertEqual(clan_false_match['armor']['paidTonnage'], 9)
        self.assertEqual(validate_unit(clan_false_match), [])

        explicit_zero = _convert_text(fixture['blk'] + '\n<armorWeight>\n0\n</armorWeight>\n', 'Bus.blk')
        self.assertEqual(explicit_zero['armor']['paidTonnage'], 0)
        self.assertEqual(validate_unit(explicit_zero), [])

    def test_explicit_minus_one_armor_tech_level_and_legacy_armor_tech_precedence(self):
        # Clan Level 2 hull, SI=5 (20 bonus), 196 pts:
        # armor_tech_level=-1 selects IS (11.0 t) via TechConstants.java:394-399.
        minus_one_matched = _convert_text(_small_craft_blk(
            tech_type='Clan Level 2',
            si='5',
            armor='96\n30\n30\n40',
            extra='<armor_tech_level>\n-1\n</armor_tech_level>\n<armorWeight>\n11\n</armorWeight>\n',
        ))
        self.assertNotIn('paidTonnage', minus_one_matched['armor'])
        minus_one_divergent = _convert_text(_small_craft_blk(
            tech_type='Clan Level 2',
            si='5',
            armor='96\n30\n30\n40',
            extra='<armor_tech_level>\n-1\n</armor_tech_level>\n<armorWeight>\n9\n</armorWeight>\n',
        ))
        self.assertEqual(minus_one_divergent['armor']['paidTonnage'], 9)

        # Legacy <armor_tech> fallback when <armor_tech_level> is absent; <armor_tech_level> wins when both exist.
        legacy_is = _convert_text(_small_craft_blk(
            tech_type='Clan Level 2',
            si='5',
            armor='96\n30\n30\n40',
            extra='<armor_tech>\n1\n</armor_tech>\n<armorWeight>\n11\n</armorWeight>\n',
        ))
        self.assertNotIn('paidTonnage', legacy_is['armor'])
        precedence_clan = _convert_text(_small_craft_blk(
            tech_type='IS Level 2',
            si='5',
            armor='96\n30\n30\n40',
            extra='<armor_tech_level>\n2\n</armor_tech_level>\n<armor_tech>\n1\n</armor_tech>\n<armorWeight>\n9\n</armorWeight>\n',
        ))
        self.assertNotIn('paidTonnage', precedence_clan['armor'])

    def test_primitive_and_ferro_aluminum_and_legacy_zero_and_mixed_chassis_math(self):
        # Primitive Aero (40): 100 t IS Aerodyne, SI=5 (20 bonus), 100 pts:
        # SmallCraft.java:785-795: ceil(100 / 0.66) = 152, net = 132, ceil_half(132 / 16) = 8.5 t.
        prim_matched = _convert_text(_small_craft_blk(
            armor_type='40',
            si='5',
            armor='40\n20\n20\n20',
            extra='<armorWeight>\n8.5\n</armorWeight>\n',
        ))
        self.assertEqual(prim_matched['armor']['type'], 'PRIMITIVE_AERO')
        self.assertNotIn('paidTonnage', prim_matched['armor'])
        prim_div = _convert_text(_small_craft_blk(
            armor_type='40',
            si='5',
            armor='40\n20\n20\n20',
            extra='<armorWeight>\n5\n</armorWeight>\n',
        ))
        self.assertEqual(prim_div['armor']['paidTonnage'], 5)

        # Clan Ferro-Aluminum (19) on Mixed (Clan Chassis): 24 ppt. SI=5 (20 bonus), 260 pts -> net 240 / 24 = 10 t.
        fa_clan_matched = _convert_text(_small_craft_blk(
            tech_type='Mixed (Clan Chassis) Advanced',
            armor_type='19',
            si='5',
            armor='80\n60\n60\n60',
            extra='<armorWeight>\n10\n</armorWeight>\n',
        ))
        self.assertNotIn('paidTonnage', fa_clan_matched['armor'])
        fa_clan_div = _convert_text(_small_craft_blk(
            tech_type='Mixed (Clan Chassis) Advanced',
            armor_type='19',
            si='5',
            armor='80\n60\n60\n60',
            extra='<armorWeight>\n13.5\n</armorWeight>\n',
        ))
        self.assertEqual(fa_clan_div['armor']['paidTonnage'], 13.5)

        # Legacy armor_type=0 normalized to 41 (AEROSPACE): 100 t IS, SI=5, 180 pts -> 10 t.
        zero_code = _convert_text(_small_craft_blk(
            armor_type='0',
            si='5',
            armor='60\n40\n40\n40',
            extra='<armorWeight>\n12\n</armorWeight>\n',
        ))
        self.assertEqual(zero_code['armor']['type'], 'AEROSPACE')
        self.assertEqual(zero_code['armor']['paidTonnage'], 12)
        self.assertEqual(validate_unit(zero_code), [])

    def test_fighters_and_fws_ignore_armor_weight_completely(self):
        # BLKAeroSpaceFighterFile.java:212, BLKConvFighterFile.java:174, BLKFixedWingSupportFile.java:168
        for unit_type in ('Aero', 'AeroSpaceFighter', 'ConvFighter', 'FixedWingSupport'):
            for payload in ('99.5', '0', 'not-a-number', '-5', ''):
                with self.subTest(unit_type=unit_type, payload=payload):
                    with mock.patch('subprocess.run') as run_mock:
                        unit = _convert_text(_fighter_or_fws_blk(
                            unit_type,
                            f'<armorWeight>\n{payload}\n</armorWeight>\n',
                        ))
                    run_mock.assert_not_called()
                    self.assertNotIn('paidTonnage', unit['armor'])
                    self.assertEqual(validate_unit(unit), [])

    def test_absent_armor_weight_on_small_craft_skips_ts_bridge(self):
        with mock.patch('subprocess.run') as run_mock:
            unit = _convert_text(_small_craft_blk())
        run_mock.assert_not_called()
        self.assertNotIn('paidTonnage', unit['armor'])
        self.assertEqual(validate_unit(unit), [])

    def test_invalid_small_craft_armor_weight_fails_closed(self):
        bad_payloads = (
            '',
            '   ',
            '10\n20',
            '-0.5',
            '-3',
            '0x10',
            'abc',
            'NaN',
            'Infinity',
            '-Infinity',
            '1e999',
        )
        for payload in bad_payloads:
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                _convert_text(_small_craft_blk(extra=f'<armorWeight>\n{payload}\n</armorWeight>\n'))

        # Duplicate case-variant tags fail closed.
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(
                extra='<armorWeight>\n12\n</armorWeight>\n<armorweight>\n14\n</armorweight>\n',
            ))

    def test_invalid_structural_facts_or_unsupported_armor_with_armor_weight_fail_closed(self):
        # Missing SI when <armorWeight> is present (BLKSmallCraftFile.java:125-128).
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(si=None, extra='<armorWeight>\n12\n</armorWeight>\n'))
        # Negative SI.
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(si='-1', extra='<armorWeight>\n12\n</armorWeight>\n'))
        # Incomplete armor array (only 3 arcs instead of 4; BLKSmallCraftFile.java:176-178).
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(armor='60\n40\n40', extra='<armorWeight>\n12\n</armorWeight>\n'))
        # Malformed armor line.
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(armor='60\nbad\n40\n40', extra='<armorWeight>\n12\n</armorWeight>\n'))
        # Non-positive tonnage.
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(tonnage='0', extra='<armorWeight>\n12\n</armorWeight>\n'))
        # Malformed armor_tech_level.
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(
                extra='<armor_tech_level>\nabc\n</armor_tech_level>\n<armorWeight>\n12\n</armorWeight>\n',
            ))
        # Unsupported Small Craft armor type (e.g. code 14 Industrial) rejected by TS owner.
        with self.assertRaises(ValueError):
            _convert_text(_small_craft_blk(armor_type='14', extra='<armorWeight>\n12\n</armorWeight>\n'))

    def test_patchwork_and_bar_small_craft_omit_paid_tonnage_and_pass_schema(self):
        bar = _convert_text(_small_craft_blk(armor_type='47', extra='<armorWeight>\n12\n</armorWeight>\n'))
        self.assertEqual(bar['armor']['type'], 'BAR')
        self.assertNotIn('paidTonnage', bar['armor'])
        self.assertEqual(validate_unit(bar), [])

        patchwork = _convert_text(_small_craft_blk(
            armor_type='7',
            extra=(
                '<Left Side_armor_type>\n19\n</Left Side_armor_type>\n'
                '<Right Side_armor_type>\n20\n</Right Side_armor_type>\n'
                '<armorWeight>\n12\n</armorWeight>\n'
            ),
        ))
        self.assertEqual(patchwork['armor']['type'], 'PATCHWORK')
        self.assertNotIn('paidTonnage', patchwork['armor'])
        self.assertEqual(validate_unit(patchwork), [])

    def test_bridge_runtime_failure_fails_closed(self):
        completed = subprocess.CompletedProcess(args=['node'], returncode=1, stdout='', stderr='boom')
        with mock.patch('subprocess.run', return_value=completed), self.assertRaises(RuntimeError):
            _convert_text(_small_craft_blk(extra='<armorWeight>\n12\n</armorWeight>\n'))

    def test_single_owner_no_duplicated_armor_tables_in_python(self):
        helper_path = CONVERTER_DIR / 'blk_small_craft_armor_weight.py'
        converter_path = CONVERTER_DIR / 'blk_aerospace_converter.py'
        self.assertTrue(helper_path.is_file(), 'Expected focused helper blk_small_craft_armor_weight.py')
        helper_src = helper_path.read_text(encoding='utf-8')
        converter_src = converter_path.read_text(encoding='utf-8')

        for forbidden_table_literal in ('17.92', '19.84', '16.96', '0.66', '12500', '65000', 'SMALL_CRAFT_ARMOR_PPT'):
            self.assertNotIn(forbidden_table_literal, helper_src)
            self.assertNotIn(forbidden_table_literal, converter_src)
        self.assertIn('parseNativeSmallCraftArmorWeight', helper_src)
        self.assertIn('resolveSmallCraftBlkArmorWeightDivergence', helper_src)


if __name__ == '__main__':
    unittest.main()
