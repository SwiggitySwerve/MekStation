"""Check the published construction fields against fresh conversions of pinned BLKs.

mm-data 50f7efef0, MegaMek 48fcb2f64 BLKTankFile.java:268-274,
BLKConvFighterFile.java:165-167, BLKFixedWingSupportFile.java:132-147,170-172,
BLKFile.java:505-529,1950-1959 and BLKSmallCraftFile.java:154-161.
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/megameklab-conversion'))
from export_vehicle_aero_json import export_strict

MEKFILES = Path(os.environ.get('MEKSTATION_MEKFILES', ''))
CATALOG = ROOT / 'public/data/units'
FIELDS = ('hasNoControlSystems', 'vstol', 'structuralTechRating',
          'engineTechRating', 'armorTechRating', 'baseChassisFireConWeight')


def construction_fields(unit):
    result = {name: unit[name] for name in FIELDS if name in unit}
    tech = unit.get('componentTechBases', {})
    if 'armor' in tech:
        result['armor'] = tech['armor']
    return result


class BlkCatalogConstructionTest(unittest.TestCase):
    @unittest.skipUnless((MEKFILES / 'convfighter').is_dir(),
                         'set MEKSTATION_MEKFILES to the pinned mm-data mekfiles directory')
    def test_current_catalog_recovers_construction_fields_from_source(self):
        # Fixed-wing support sources can live in vehicles/. Match the converted
        # type and id to the index, never the source folder or the bare id.
        catalog = {}
        for family in ('aerospace', 'vehicles'):
            folder = CATALOG / family
            index = json.loads((folder / 'index.json').read_bytes())
            for entry in index['units']:
                key = entry['unitType'], entry['id']
                self.assertNotIn(key, catalog)
                catalog[key] = folder / entry['path']
        self.assertEqual(len(catalog), 2064)
        with tempfile.TemporaryDirectory() as tmp:
            for family in ('vehicles', 'aerospace'):
                output = Path(tmp) / family
                export_strict(MEKFILES, output, family)
                with (output / 'sources.ndjson').open(encoding='utf-8') as rows:
                    for line in rows:
                        row = json.loads(line)
                        fresh = row['unit']
                        self.assertIsNotNone(fresh, row['path'])
                        key = fresh['unitType'], fresh['id']
                        self.assertIn(key, catalog, row['path'])
                        saved = json.loads(catalog.pop(key).read_bytes())
                        with self.subTest(source=row['path']):
                            self.assertEqual((saved['unitType'], saved['id']), key)
                            self.assertEqual(construction_fields(saved), construction_fields(fresh))
        self.assertEqual(len(catalog), 0, list(catalog)[:5])
