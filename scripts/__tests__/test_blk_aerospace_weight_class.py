"""Aerospace weightClass follows EntityWeightClass.getWeightClass(double, Entity) at MegaMek 48fcb2f64."""
import logging
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'megameklab-conversion'))
from blk_aerospace_converter import convert_aerospace_blk, get_weight_class


class AerospaceFighterWeightClassTest(unittest.TestCase):
    def test_fighter_band_boundaries(self):
        cases = [
            (5, 'LIGHT'),
            (45, 'LIGHT'),
            (45.5, 'MEDIUM'),
            (46, 'MEDIUM'),
            (50, 'MEDIUM'),
            (70, 'MEDIUM'),
            (70.5, 'HEAVY'),
            (71, 'HEAVY'),
            (100, 'HEAVY'),
            (105, 'HEAVY'),
        ]
        for unit_type in ('Aero', 'AeroSpaceFighter', 'ConvFighter'):
            for tons, expected in cases:
                with self.subTest(unit_type=unit_type, tons=tons):
                    self.assertEqual(get_weight_class(tons, unit_type), expected)

    def test_fixed_wing_support_boundaries(self):
        cases = [
            (4.999, 'SMALL_SUPPORT'),
            (5, 'MEDIUM_SUPPORT'),
            (100, 'MEDIUM_SUPPORT'),
            (100.5, 'LARGE_SUPPORT'),
            (200, 'LARGE_SUPPORT'),
        ]
        for tons, expected in cases:
            with self.subTest(tons=tons):
                self.assertEqual(get_weight_class(tons, 'FixedWingSupport'), expected)

    def test_small_craft_is_always_small_craft(self):
        for tons in (5, 25, 100, 150, 200):
            with self.subTest(tons=tons):
                self.assertEqual(get_weight_class(tons, 'SmallCraft'), 'SMALL_CRAFT')

    def test_unknown_unit_type_is_not_guessed(self):
        with self.assertRaises(KeyError):
            get_weight_class(50, 'Dropship')

    def test_converter_writes_pinned_weight_class(self):
        cases = [
            (
                'asf90.blk',
                '<UnitType>AeroSpaceFighter</UnitType>\n<Name>Stuka</Name>\n'
                '<year>3025</year>\n<tonnage>90</tonnage>\n<SafeThrust>5</SafeThrust>\n'
                '<heatsinks>15</heatsinks>\n<sink_type>0</sink_type>\n'
                '<armor>\n30\n20\n20\n15\n</armor>\n',
                'HEAVY',
            ),
            (
                'cf45.blk',
                '<UnitType>ConvFighter</UnitType>\n<Name>Bat Hawk</Name>\n'
                '<year>3055</year>\n<tonnage>45</tonnage>\n<SafeThrust>5</SafeThrust>\n'
                '<heatsinks>0</heatsinks>\n<sink_type>0</sink_type>\n'
                '<armor>\n20\n15\n15\n10\n</armor>\n',
                'LIGHT',
            ),
            (
                'fws4999.blk',
                '<UnitType>FixedWingSupport</UnitType>\n<Name>Boomerang</Name>\n'
                '<year>3050</year>\n<tonnage>4.999</tonnage>\n<SafeThrust>4</SafeThrust>\n'
                '<armor>\n5\n4\n4\n3\n</armor>\n',
                'SMALL_SUPPORT',
            ),
            (
                'fws100.blk',
                '<UnitType>FixedWingSupport</UnitType>\n<Name>Tsuru</Name>\n'
                '<year>3060</year>\n<tonnage>100</tonnage>\n<SafeThrust>4</SafeThrust>\n'
                '<armor>\n10\n8\n8\n6\n</armor>\n',
                'MEDIUM_SUPPORT',
            ),
            (
                'fws130.blk',
                '<UnitType>FixedWingSupport</UnitType>\n<Name>S-2772</Name>\n'
                '<year>3075</year>\n<tonnage>130</tonnage>\n<SafeThrust>4</SafeThrust>\n'
                '<armor>\n10\n8\n8\n6\n</armor>\n',
                'LARGE_SUPPORT',
            ),
            (
                'sc5.blk',
                '<UnitType>SmallCraft</UnitType>\n<Name>Escape Pod</Name>\n'
                '<year>2470</year>\n<tonnage>5</tonnage>\n<SafeThrust>1</SafeThrust>\n'
                '<structural_integrity>1</structural_integrity>\n'
                '<armor>\n2\n2\n2\n2\n</armor>\n',
                'SMALL_CRAFT',
            ),
        ]
        with tempfile.TemporaryDirectory() as directory:
            for filename, text, expected in cases:
                with self.subTest(filename=filename):
                    source = Path(directory) / filename
                    source.write_text(text, encoding='utf-8')
                    unit = convert_aerospace_blk(source, logging.getLogger(__name__))
                    self.assertIsNotNone(unit)
                    self.assertEqual(unit['weightClass'], expected)


if __name__ == '__main__':
    unittest.main()
