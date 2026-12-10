"""Vehicle weightClass follows EntityWeightClass.getWeightClass(double, Entity) at MegaMek 48fcb2f64."""
import logging
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'megameklab-conversion'))
from blk_vehicle_converter import convert_vehicle_blk, get_weight_class


class CombatVehicleWeightClassTest(unittest.TestCase):
    def test_tank_band_boundaries(self):
        cases = [
            (39, 'LIGHT'), (40, 'MEDIUM'), (59, 'MEDIUM'), (60, 'HEAVY'),
            (79, 'HEAVY'), (80, 'ASSAULT'), (100, 'ASSAULT'), (100.5, 'SUPERHEAVY'),
        ]
        for unit_type in ('Tank', 'VTOL'):
            for tons, expected in cases:
                with self.subTest(unit_type=unit_type, tons=tons):
                    self.assertEqual(get_weight_class(tons, unit_type, 'Tracked'), expected)

    def test_superheavy_hover_tank_is_still_assault(self):
        # Hexareme HQ Hovercraft (pinned BLK): <UnitType>Tank, Hover, 90 t. Over the 50 t hover limit it
        # loads as a SuperHeavyTank (isSuperHeavy() true), yet Java's class is Assault (4).
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'superheavy.blk'
            source.write_text(
                '<UnitType>Tank</UnitType>\n<Name>Superheavy hover</Name>\n'
                '<year>3115</year>\n<tonnage>90</tonnage>\n<motion_type>Hover</motion_type>\n'
                '<cruiseMP>4</cruiseMP>\n<armor>\n' + '10\n' * 6 + '</armor>\n',
                encoding='utf-8',
            )
            unit = convert_vehicle_blk(source, logging.getLogger(__name__))
        self.assertIn('FRONT_RIGHT', unit['armor']['byLocation'])  # took the superheavy layout
        self.assertEqual(unit['weightClass'], 'ASSAULT')


class SupportVehicleWeightClassTest(unittest.TestCase):
    CEILINGS = {
        'Wheeled': 80, 'Tracked': 100, 'Hover': 50, 'VTOL': 30, 'WiGE': 80,
        'Naval': 300, 'Hydrofoil': 300, 'Submarine': 300, 'Rail': 300, 'Maglev': 300,
    }

    def test_small_support_is_under_five_tons(self):
        for unit_type in ('SupportTank', 'SupportVTOL'):
            with self.subTest(unit_type=unit_type):
                motion = 'VTOL' if unit_type == 'SupportVTOL' else 'Wheeled'
                self.assertEqual(get_weight_class(4.999, unit_type, motion), 'SMALL_SUPPORT')
                self.assertEqual(get_weight_class(5, unit_type, motion), 'MEDIUM_SUPPORT')

    def test_medium_ceiling_per_movement_mode(self):
        for motion, ceiling in self.CEILINGS.items():
            with self.subTest(motion=motion):
                self.assertEqual(get_weight_class(ceiling, 'SupportTank', motion), 'MEDIUM_SUPPORT')
                self.assertEqual(get_weight_class(ceiling + 0.5, 'LargeSupportTank', motion), 'LARGE_SUPPORT')

    def test_unknown_support_mode_is_not_guessed(self):
        for tons in (4, 10):
            with self.subTest(tons=tons), self.assertRaisesRegex(ValueError, "motion_type 'Airship' has no pinned size table"):
                get_weight_class(tons, 'SupportTank', 'Airship')

    def test_converter_writes_the_support_class(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'support.blk'
            source.write_text(
                '<UnitType>SupportVTOL</UnitType>\n<Name>Support class</Name>\n'
                '<year>3075</year>\n<tonnage>45</tonnage>\n<motion_type>VTOL</motion_type>\n'
                '<cruiseMP>6</cruiseMP>\n<armor>\n' + '1\n' * 5 + '</armor>\n',
                encoding='utf-8',
            )
            unit = convert_vehicle_blk(source, logging.getLogger(__name__))
        self.assertEqual(unit['weightClass'], 'LARGE_SUPPORT')


if __name__ == '__main__':
    unittest.main()
