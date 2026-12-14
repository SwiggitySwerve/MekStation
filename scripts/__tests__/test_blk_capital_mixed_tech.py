"""Mixed Tech, sourceTechType, and armor-side fidelity for blk_capital_converter.

Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
- MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
  - `BLKFile.java:654-742` (`setTechLevel`: exact BLK `<type>` decoding, `Mixed` rejection)
  - `BLKFile.java:1950-1959` (`setArmorTechLevelFromDataFile`: `armor_tech_level` else `armor_tech` else entity side)
  - `BLKDropshipFile.java:165-174`, `BLKJumpshipFile.java:201-210`, `BLKWarshipFile.java:217-226`,
    `BLKSpaceStationFile.java:196-205` (absent/0 armor normalized to `T_ARMOR_AEROSPACE = 41`)
  - `TechConstants.java:55-75,394-399` (`isClan` -> `{2, 6, 8, 10, 12}`)
  - `ArmorType.java:70-102,545-594,1170-1340` (two-sided capital armor codes `{11, 12, 13, 19, 41}`)
- mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`

Run:
    python -B -m unittest discover -s scripts/__tests__ -p test_blk_capital_mixed_tech.py -v
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "megameklab-conversion"))

import blk_capital_converter
import blk_common
import blk_unit_fields
from blk_capital_converter import convert_capital_blk
from schema_gate import validate_unit
from test_blk_capital_converter import MM_DATA, UNION_BLK, with_tag
from unit_index import build_index_entry

REPO_ROOT = Path(__file__).resolve().parents[2]
CAPITAL_CATALOG = REPO_ROOT / "public/data/units/capital"
CAPITAL_FIXTURES = json.loads((Path(__file__).parent / "fixtures/capital-sources.json").read_text(encoding="utf-8"))

MEKFILES_ROOT = MM_DATA / "mekfiles"

# The 4 documented Mixed (Clan Chassis) DropShips plus the 1 Mixed (IS Chassis) DropShip in pinned mm-data 50f7efef.
PINNED_MIXED_DROPSHIPS = (
    {
        "blk_rel": "dropships/TRO3057R/Clan/Confederate C (3048).blk",
        "blk_sha256": "2830ff42e69d12cc8c73973eb5e5bf6c650c277791a239a71cd5b61486419577",
        "catalog_file": "Confederate C (3048).json",
        "rules_level": "ADVANCED",
        "source_tech_type": "Mixed (Clan Chassis) Advanced",
        "component_tech_bases": {"chassis": "CLAN", "armor": "INNER_SPHERE"},
    },
    {
        "blk_rel": "dropships/TRO3057R/Clan/Lion (3005) (WD).blk",
        "blk_sha256": "10ee1cf20a173a0549bf4493028714fb038fdcaab547ba8c9ecddc6c74031b54",
        "catalog_file": "Lion (3005) (WD).json",
        "rules_level": "ADVANCED",
        "source_tech_type": "Mixed (Clan Chassis) Advanced",
        "component_tech_bases": {"chassis": "CLAN", "armor": "CLAN"},
    },
    {
        "blk_rel": "dropships/TRO3145/Merc/Nagasawa.blk",
        "blk_sha256": "f54243063d5170344b8062e6a1cf06bd8885f7dc163314128b404b170f0eba7f",
        "catalog_file": "Nagasawa.json",
        "rules_level": "EXPERIMENTAL",
        "source_tech_type": "Mixed (Clan Chassis) Experimental",
        "component_tech_bases": {"chassis": "CLAN", "armor": "CLAN"},
    },
    {
        "blk_rel": "dropships/Historicals/Wars of the Republic Era/Polaris.blk",
        "blk_sha256": "9335ff099aae0addad8dd1bcb56127faa7ceb236b0c2a0dc6076a5792afa9201",
        "catalog_file": "Polaris.json",
        "rules_level": "EXPERIMENTAL",
        "source_tech_type": "Mixed (Clan Chassis) Experimental",
        "component_tech_bases": {"chassis": "CLAN", "armor": "CLAN"},
    },
    {
        "blk_rel": "dropships/XTRs/Steiner/Claymore Interceptor.blk",
        "blk_sha256": "4a9c573150c30f66a99ee84a6e93ee9bf14f905914d030ddbe4c36ca4edcf26a",
        "catalog_file": "Claymore Interceptor.json",
        "rules_level": "EXPERIMENTAL",
        "source_tech_type": "Mixed (IS Chassis) Experimental",
        "component_tech_bases": {"chassis": "INNER_SPHERE", "armor": "INNER_SPHERE"},
    },
)

PINNED_NON_MIXED_CONTROLS = (
    (
        "dropships/Other/Union (3070).blk",
        "05df13222f109b8757f851c0febe89dafcd2075d0ad60799b838b9a4809a3d03",
        "Union (3070).json",
        "INNER_SPHERE",
        "STANDARD",
    ),
    (
        "dropships/TRO3057R/Clan/Behemoth C (Arcship).blk",
        "0ede04c31202a79b0e705aa82f3e2a58fb9055ff74b18c370441144473dc7de1",
        "Behemoth C (Arcship).json",
        "CLAN",
        "STANDARD",
    ),
)


def pinned_blk_sha256(source: bytes) -> str:
    """Undo Windows checkout line endings for these LF-pinned mm-data sources."""
    return hashlib.sha256(source.replace(b"\r\n", b"\n")).hexdigest()


def set_tag(body: str, tag: str, value: str | int | None) -> str:
    """Replace, append (when value is not None), or remove (when value is None) one BLK tag."""
    cleaned = re.sub(rf"<{re.escape(tag)}>.*?</{re.escape(tag)}>\r?\n?", "", body, flags=re.S | re.I)
    if value is None:
        return cleaned
    if not cleaned.endswith("\n"):
        cleaned += "\n"
    return f"{cleaned}<{tag}>\n{value}\n</{tag}>\n"


class CapitalMixedTechConversionTest(unittest.TestCase):
    def convert(self, body: str) -> dict:
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "capital.blk"
            path.write_text(body, encoding="utf-8")
            unit = convert_capital_blk(path, logging.getLogger("test-blk-capital-mixed"))
            self.assertIsNotNone(unit)
            return unit

    def test_source_hash_only_normalizes_checkout_line_endings(self):
        source = b"<Name>\nUnion\n</Name>\n"
        expected = hashlib.sha256(source).hexdigest()
        self.assertEqual(pinned_blk_sha256(source), expected)
        self.assertEqual(pinned_blk_sha256(source.replace(b"\n", b"\r\n")), expected)
        for changed in (source.rstrip(), source.replace(b"Union", b"Union "), source.replace(b"\n", b"\r")):
            with self.subTest(changed=changed):
                self.assertNotEqual(pinned_blk_sha256(changed), expected)

    def test_reuses_existing_single_owners_without_duplicating_tables(self):
        self.assertIs(blk_capital_converter.map_blk_tech_type, blk_common.map_blk_tech_type)
        self.assertIs(
            blk_capital_converter.blk_component_tech_base_fields,
            blk_unit_fields.blk_component_tech_base_fields,
        )
        source_text = Path(blk_capital_converter.__file__).read_text(encoding="utf-8")
        for forbidden in ("CLAN_TECH_LEVELS", "TWO_SIDED_BLK_ARMOR_CODES", "BLK_TECH_TYPES"):
            self.assertNotIn(forbidden, source_text)

    def test_mixed_technology_and_rules_reach_the_five_catalog_and_index_records(self):
        index = json.loads((CAPITAL_CATALOG / "index.json").read_text(encoding="utf-8"))
        rows = {row["path"]: row for row in index["units"]}
        for case in PINNED_MIXED_DROPSHIPS:
            name = case["catalog_file"]
            with self.subTest(name=name):
                unit = json.loads((CAPITAL_CATALOG / name).read_text(encoding="utf-8"))
                self.assertEqual(unit["techBase"], "MIXED")
                self.assertEqual(unit["rulesLevel"], case["rules_level"])
                self.assertEqual(unit["sourceTechType"], case["source_tech_type"])
                self.assertEqual(unit["componentTechBases"], case["component_tech_bases"])
                self.assertEqual(rows[name], build_index_entry(unit, name))

    @unittest.skipUnless(MEKFILES_ROOT.is_dir(), "pinned mm-data mekfiles unavailable")
    def test_pinned_mixed_dropships_emit_expected_fields_and_preserve_all_other_facts(self):
        for case in PINNED_MIXED_DROPSHIPS:
            with self.subTest(source=case["blk_rel"]):
                blk_path = MEKFILES_ROOT / case["blk_rel"]
                self.assertEqual(pinned_blk_sha256(blk_path.read_bytes()), case["blk_sha256"])

                unit = convert_capital_blk(blk_path, logging.getLogger("test-blk-capital-mixed"))
                self.assertIsNotNone(unit)
                self.assertEqual(validate_unit(unit), [])

                # Mixed techBase meaning preserved; rulesLevel decoded by shared BLK owner.
                self.assertEqual(unit["techBase"], "MIXED")
                self.assertEqual(unit["rulesLevel"], case["rules_level"])
                self.assertEqual(unit["sourceTechType"], case["source_tech_type"])
                self.assertEqual(unit["componentTechBases"], case["component_tech_bases"])
                self.assertEqual(list(unit)[-1], "componentTechBases")

                committed = json.loads((CAPITAL_CATALOG / case["catalog_file"]).read_text(encoding="utf-8"))
                self.assertEqual(unit, committed)

    @unittest.skipUnless(MEKFILES_ROOT.is_dir(), "pinned mm-data mekfiles unavailable")
    def test_pinned_non_mixed_controls_stay_byte_identical_to_committed_catalog(self):
        for blk_rel, blk_sha, catalog_file, expected_tb, expected_rl in PINNED_NON_MIXED_CONTROLS:
            with self.subTest(source=blk_rel):
                blk_path = MEKFILES_ROOT / blk_rel
                self.assertEqual(pinned_blk_sha256(blk_path.read_bytes()), blk_sha)
                unit = convert_capital_blk(blk_path, logging.getLogger("test-blk-capital-mixed"))
                self.assertIsNotNone(unit)
                self.assertEqual((unit["techBase"], unit["rulesLevel"]), (expected_tb, expected_rl))
                self.assertNotIn("sourceTechType", unit)
                self.assertNotIn("componentTechBases", unit)
                committed_bytes = (CAPITAL_CATALOG / catalog_file).read_bytes()
                self.assertEqual(json.dumps(unit, indent=2, ensure_ascii=False).encode("utf-8"), committed_bytes)

    def test_all_valid_mixed_headers_across_capital_families(self):
        bodies = {
            "DropShip": UNION_BLK,
            "JumpShip": CAPITAL_FIXTURES["comitatus"]["content"],
            "WarShip": CAPITAL_FIXTURES["aegis"]["content"],
            "Space Station": CAPITAL_FIXTURES["crucible"]["content"],
        }
        for family, base_body in bodies.items():
            # Remove any armor_tech_level / armor_tech so absence inherits chassis side.
            clean_body = set_tag(set_tag(base_body, "armor_tech_level", None), "armor_tech", None)
            for chassis_label, expected_chassis in (("IS", "INNER_SPHERE"), ("Clan", "CLAN")):
                for suffix, expected_rules in (
                    ("", "STANDARD"),
                    (" Advanced", "ADVANCED"),
                    (" Experimental", "EXPERIMENTAL"),
                    (" Unofficial", "UNOFFICIAL"),
                ):
                    header = f"Mixed ({chassis_label} Chassis){suffix}"
                    with self.subTest(family=family, header=header):
                        unit = self.convert(with_tag(clean_body, "type", header))
                        self.assertEqual(unit["techBase"], "MIXED")
                        self.assertEqual(unit["rulesLevel"], expected_rules)
                        self.assertEqual(unit["sourceTechType"], header)
                        self.assertEqual(
                            unit["componentTechBases"],
                            {"chassis": expected_chassis, "armor": expected_chassis},
                        )
                        self.assertEqual(list(unit)[-1], "componentTechBases")
                        self.assertEqual(validate_unit(unit), [])

    def test_mixed_armor_side_levels_precedence_and_case_insensitivity(self):
        # Clan levels per TechConstants.isClan:394-399: {2, 6, 8, 10, 12}.
        for level, expected_side in (
            (-1, "INNER_SPHERE"),
            (0, "INNER_SPHERE"),
            (1, "INNER_SPHERE"),
            (2, "CLAN"),
            (5, "INNER_SPHERE"),
            (6, "CLAN"),
            (7, "INNER_SPHERE"),
            (8, "CLAN"),
            (9, "INNER_SPHERE"),
            (10, "CLAN"),
            (12, "CLAN"),
        ):
            with self.subTest(level=level):
                body = set_tag(with_tag(UNION_BLK, "type", "Mixed (Clan Chassis) Advanced"), "armor_tech_level", level)
                unit = self.convert(body)
                self.assertEqual(unit["componentTechBases"], {"chassis": "CLAN", "armor": expected_side})

        # Legacy armor_tech fallback when armor_tech_level is absent (BLKFile.java:1953-1954).
        legacy = set_tag(with_tag(UNION_BLK, "type", "Mixed (Clan Chassis) Advanced"), "armor_tech", 1)
        self.assertEqual(self.convert(legacy)["componentTechBases"], {"chassis": "CLAN", "armor": "INNER_SPHERE"})

        # Explicit armor_tech_level wins over conflicting legacy armor_tech (BLKFile.java:1951-1954).
        both = set_tag(legacy, "armor_tech_level", 2)
        self.assertEqual(self.convert(both)["componentTechBases"], {"chassis": "CLAN", "armor": "CLAN"})

        # Case-insensitive tag lookup (BuildingBlock.java:148,773-779).
        cased = set_tag(with_tag(UNION_BLK, "type", "Mixed (Clan Chassis) Advanced"), "Armor_Tech_Level", 1)
        self.assertEqual(self.convert(cased)["componentTechBases"], {"chassis": "CLAN", "armor": "INNER_SPHERE"})

        # Malformed armor_tech_level / armor_tech fails closed.
        for bad_tag, bad_val in (("armor_tech_level", "bad"), ("armor_tech_level", "1.5"), ("armor_tech", "nan")):
            with self.subTest(tag=bad_tag, value=bad_val), self.assertRaises(ValueError):
                body = set_tag(with_tag(UNION_BLK, "type", "Mixed (Clan Chassis) Advanced"), bad_tag, bad_val)
                self.convert(body)

    def test_pure_headers_stay_sparse_except_explicit_opposite_two_sided_capital_armor(self):
        # Negative controls: pure headers with same-side or absent armor tech emit neither field.
        for header, armor_code, level in (
            ("IS Level 2", 41, None),
            ("IS Level 2", 41, 1),
            ("Clan Level 2", 41, None),
            ("Clan Level 2", 41, 2),
            ("Clan Level 3", 19, 6),
        ):
            with self.subTest(control="same_or_absent", header=header, armor_code=armor_code, level=level):
                body = set_tag(with_tag(with_tag(UNION_BLK, "type", header), "armor_type", armor_code), "armor_tech_level", level)
                unit = self.convert(body)
                self.assertNotIn("sourceTechType", unit)
                self.assertNotIn("componentTechBases", unit)

        # Negative controls: single-sided / side-neutral capital armors (20 Heavy FA, 40 Primitive Aero)
        # never invent componentTechBases on pure headers even with an opposite armor_tech_level.
        for header, armor_code, level in (
            ("Clan Level 2", 20, 1),
            ("IS Level 3", 20, 2),
            ("Clan Level 2", 40, 1),
            ("IS Level 2", 40, 2),
        ):
            with self.subTest(control="single_sided", header=header, armor_code=armor_code, level=level):
                body = set_tag(with_tag(with_tag(UNION_BLK, "type", header), "armor_type", armor_code), "armor_tech_level", level)
                unit = self.convert(body)
                self.assertNotIn("sourceTechType", unit)
                self.assertNotIn("componentTechBases", unit)

        # Positive controls: pure headers with explicit opposite two-sided capital armor
        # (11, 12, 13, 19, 41, plus absent/0 rewritten to 41 by capital loaders) emit armor side only.
        aegis = CAPITAL_FIXTURES["aegis"]["content"]
        for base, header, armor_code, level, expected_tb, expected_armor in (
            (UNION_BLK, "Clan Level 2", "41", "1", "CLAN", "INNER_SPHERE"),
            (UNION_BLK, "Clan Level 2", "0", "1", "CLAN", "INNER_SPHERE"),
            (UNION_BLK, "Clan Level 2", None, "1", "CLAN", "INNER_SPHERE"),
            (UNION_BLK, "IS Level 2", "19", "2", "INNER_SPHERE", "CLAN"),
            (aegis, "IS Level 3", "11", "6", "INNER_SPHERE", "CLAN"),
            (aegis, "IS Level 3", "12", "6", "INNER_SPHERE", "CLAN"),
            (aegis, "Clan Level 3", "13", "5", "CLAN", "INNER_SPHERE"),
            (aegis, "Clan Level 2", None, "1", "CLAN", "INNER_SPHERE"),
        ):
            with self.subTest(control="pure_opposite", header=header, armor_code=armor_code, level=level):
                body = set_tag(set_tag(with_tag(base, "type", header), "armor_type", armor_code), "armor_tech_level", level)
                unit = self.convert(body)
                self.assertEqual(unit["techBase"], expected_tb)
                self.assertNotIn("sourceTechType", unit)
                self.assertEqual(unit["componentTechBases"], {"armor": expected_armor})
                self.assertEqual(list(unit)[-1], "componentTechBases")
                self.assertEqual(validate_unit(unit), [])

    def test_ambiguous_controls_bare_is_year_3025_bare_mixed_and_split_patchwork(self):
        # Bare IS is Introductory only in 3025 (BLKFile.java:669-675), with no Mixed fields.
        is_3025 = self.convert(with_tag(with_tag(UNION_BLK, "type", "IS"), "year", 3025))
        self.assertEqual((is_3025["techBase"], is_3025["rulesLevel"]), ("INNER_SPHERE", "INTRODUCTORY"))
        self.assertNotIn("sourceTechType", is_3025)
        self.assertNotIn("componentTechBases", is_3025)

        is_3050 = self.convert(with_tag(with_tag(UNION_BLK, "type", "IS"), "year", 3050))
        self.assertEqual((is_3050["techBase"], is_3050["rulesLevel"]), ("INNER_SPHERE", "STANDARD"))
        self.assertNotIn("sourceTechType", is_3050)
        self.assertNotIn("componentTechBases", is_3050)

        # Bare "Mixed" without chassis allegiance remains rejected (BLKFile.java:736-738).
        with self.assertRaisesRegex(ValueError, "tech"):
            self.convert(with_tag(UNION_BLK, "type", "Mixed"))

        # Split patchwork per-location tag omits a single armor side (keeps chassis on Mixed, sparse on pure).
        pw_mixed = set_tag(
            set_tag(with_tag(UNION_BLK, "type", "Mixed (Clan Chassis) Advanced"), "armor_tech_level", 1),
            "Nose_armor_type",
            41,
        )
        mixed_unit = self.convert(pw_mixed)
        self.assertEqual(mixed_unit["sourceTechType"], "Mixed (Clan Chassis) Advanced")
        self.assertEqual(mixed_unit["componentTechBases"], {"chassis": "CLAN"})

        pw_pure = set_tag(
            set_tag(with_tag(UNION_BLK, "type", "Clan Level 2"), "armor_tech_level", 1),
            "Nose_armor_type",
            41,
        )
        pure_unit = self.convert(pw_pure)
        self.assertNotIn("sourceTechType", pure_unit)
        self.assertNotIn("componentTechBases", pure_unit)


if __name__ == "__main__":
    unittest.main()
