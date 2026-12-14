"""MTF RISC Heat Sink Override Kit conversion tests.

Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
- MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
  - `MtfFile.java:152` (`HEAT_SINK_KIT = "heat sink kit:"`)
  - `MtfFile.java:277-282,313` (`heatSinkKit.substring(HEAT_SINK_KIT.length()).equals(Mek.RISC_HEAT_SINK_OVERRIDE_KIT)`)
  - `MtfFile.java:737` (`String line = r.readLine().trim()`)
  - `MtfFile.java:1624,1645-1648` (`lineLower.startsWith(HEAT_SINK_KIT)` -> `heatSinkKit = line`, last-line-wins)
  - `Mek.java:233` (`RISC_HEAT_SINK_OVERRIDE_KIT = "RISC Heat Sink Override Kit"`)
  - `Mek.java:347,5326-5330,6619-6625` (default `false`; writer emits header only when true)
- MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
  - `UnitUtil.java:2001-2002` (delegates MTF saving to `Mek.getMtf()`)
- mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`

Run:
    python -B -m unittest discover -s scripts/__tests__ -p test_mtf_risc_heat_sink_override_kit.py -v
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CONVERSION_DIR = REPO_ROOT / "scripts/megameklab-conversion"
sys.path.insert(0, str(CONVERSION_DIR))

from mtf_converter import (
    MTFParser,
    convert_directory,
    convert_mtf_file,
    dataclass_to_dict,
)
from schema_gate import validate_unit

_native_root = os.environ.get("MEKSTATION_MEKFILES")
MEKFILES_ROOT = Path(_native_root) if _native_root else None

# All four pinned MTF sources declaring `heat sink kit:RISC Heat Sink Override Kit` (mm-data 50f7efef).
PINNED_RISC_OVERRIDE_SOURCES = (
    (
        "meks/XTRs/RISC/BattleAxe BKX-RISC.mtf",
        "adc6bd463eaa8c92b3a31f871471b89375881f6a95d8f6cb9c41a84eacbec124",
        "battleaxe-bkx-risc",
        38,
    ),
    (
        "meks/XTRs/RISC/Emperor EMP-6X.mtf",
        "f5db04644f0dea0645c1088cd5b6a0ca575752d7652619cdc9b9a95a0a163ab3",
        "emperor-emp-6x",
        43,
    ),
    (
        "meks/XTRs/RISC/Mad Cat Mk IV PR RISC.mtf",
        "2c06a5e75182b32b0681dc9a8f2e4f5942534d77a057ef70a5d1554f3f5b2cf7",
        "mad-cat-mk-iv-pr-risc",
        42,
    ),
    (
        "meks/XTRs/RISC/Malice MAL-Y-SH-RISC.mtf",
        "ede8590ff0acc5590d405937729176ad925f3fcc2e52714df4217ff9da8435d3",
        "malice-mal-y-sh-risc",
        39,
    ),
)

PINNED_NEGATIVE_CONTROLS = (
    "meks/3075/BattleAxe BKX-7K.mtf",
    "meks/3058Uu/Emperor EMP-6A.mtf",
    "meks/3145/Merc/Mad Cat Mk IV (Prime).mtf",
    "meks/3145/Republic/Malice MAL-YZ.mtf",
    "meks/XTRs/RISC/Excalibur EXC-B2-RISC.mtf",
    "meks/XTRs/RISC/Wendigo-XR.mtf",
    "meks/XTRs/Republic III/Goshawk II RISC.mtf",
    "meks/3039u/Atlas AS7-D.mtf",
)


def convert_lines(*lines: str) -> dict:
    source = ["chassis:Synthetic", "model:SYN-1", "mass:75", *lines]
    return dataclass_to_dict(MTFParser()._parse_lines(source, "synthetic.mtf"))


class RiscHeatSinkOverrideKitTest(unittest.TestCase):
    def test_converter_has_no_hardcoded_canonical_risc_ids_or_names(self) -> None:
        forbidden = (
            "battleaxe-bkx-risc",
            "emperor-emp-6x",
            "mad-cat-mk-iv-pr-risc",
            "malice-mal-y-sh-risc",
            "BKX-RISC",
            "EMP-6X",
            "MAL-Y-SH-RISC",
            "Mad Cat Mk IV",
        )
        for filename in ("mtf_parser.py", "mtf_serialized_models.py", "mtf_converter.py"):
            source = (CONVERSION_DIR / filename).read_text(encoding="utf-8")
            for token in forbidden:
                with self.subTest(file=filename, token=token):
                    self.assertNotIn(token, source)

    def test_exact_header_emits_top_level_true_only_flag(self) -> None:
        baseline = convert_lines("Config:Biped", "heat sinks:15 IS Double")
        with_kit = convert_lines(
            "Config:Biped",
            "heat sink kit:RISC Heat Sink Override Kit",
            "heat sinks:15 IS Double",
        )
        self.assertNotIn("riscHeatSinkOverrideKit", baseline)
        self.assertIs(with_kit["riscHeatSinkOverrideKit"], True)
        # Adding the header changes only this single top-level field.
        self.assertEqual({k: v for k, v in with_kit.items() if k != "riscHeatSinkOverrideKit"}, baseline)

    def test_header_prefix_is_case_insensitive_and_outer_line_is_trimmed(self) -> None:
        # MtfFile.java:737 (r.readLine().trim()) and :1624,1645 (lineLower.startsWith(HEAT_SINK_KIT)).
        for line in (
            "heat sink kit:RISC Heat Sink Override Kit",
            "Heat Sink Kit:RISC Heat Sink Override Kit",
            "HEAT SINK KIT:RISC Heat Sink Override Kit",
            "  heat sink kit:RISC Heat Sink Override Kit  ",
            "\tHeat Sink Kit:RISC Heat Sink Override Kit\t",
        ):
            with self.subTest(line=line):
                unit = convert_lines(line)
                self.assertIs(unit.get("riscHeatSinkOverrideKit"), True)

    def test_applies_independently_of_mech_geometry_and_tech_base(self) -> None:
        # MtfFile.java:277-313 parses riscHeatSinkKit before constructing any Mek subclass.
        for config in ("Biped", "Biped OmniMek", "Quad", "QuadVee", "LAM", "Tripod"):
            with self.subTest(config=config):
                unit = convert_lines(
                    f"Config:{config}",
                    "techbase:Inner Sphere",
                    "rules level:2",
                    "heat sink kit:RISC Heat Sink Override Kit",
                )
                self.assertIs(unit.get("riscHeatSinkOverrideKit"), True)

    def test_non_canonical_values_and_wrong_casing_are_omitted(self) -> None:
        # MtfFile.java:279 uses exact case-sensitive .equals(Mek.RISC_HEAT_SINK_OVERRIDE_KIT)
        # directly on substring(HEAT_SINK_KIT.length()) without trimming leading spaces.
        invalid_lines = (
            "heat sink kit:",
            "heat sink kit:   ",
            "heat sink kit: RISC Heat Sink Override Kit",
            "heat sink kit:\tRISC Heat Sink Override Kit",
            "heat sink kit:risc heat sink override kit",
            "heat sink kit:RISC heat sink override kit",
            "heat sink kit:RISC HEAT SINK OVERRIDE KIT",
            "heat sink kit:None",
            "heat sink kit:Standard",
            "heat sink kit:Override Kit",
            "heat sink kit:RISC Heat Sink Override Kit (Clan)",
            "heat sink kit:RISC Heat Sink Override Kit Extra",
        )
        for line in invalid_lines:
            with self.subTest(line=line):
                unit = convert_lines(line)
                self.assertNotIn("riscHeatSinkOverrideKit", unit)

    def test_non_canonical_header_aliases_are_rejected(self) -> None:
        # MtfFile.java:152 defines only "heat sink kit:" with no other alias in any loader.
        alias_lines = (
            "heat sink kit :RISC Heat Sink Override Kit",
            "heat  sink kit:RISC Heat Sink Override Kit",
            "heat_sink_kit:RISC Heat Sink Override Kit",
            "heatsinkkit:RISC Heat Sink Override Kit",
            "heat sink override kit:RISC Heat Sink Override Kit",
            "heat sinks kit:RISC Heat Sink Override Kit",
            "kit:RISC Heat Sink Override Kit",
            "risc heat sink override kit:true",
        )
        for line in alias_lines:
            with self.subTest(line=line):
                unit = convert_lines(line)
                self.assertNotIn("riscHeatSinkOverrideKit", unit)

    def test_comments_and_fluff_mentions_do_not_trigger_flag(self) -> None:
        unit = convert_lines(
            "# heat sink kit:RISC Heat Sink Override Kit",
            "overview:Mentions RISC Heat Sink Override Kit in prose.",
            "deployment:heat sink kit:RISC Heat Sink Override Kit",
            "",
            "heat sinks:14 Double",
        )
        self.assertNotIn("riscHeatSinkOverrideKit", unit)

    def test_duplicate_heat_sink_kit_headers_follow_java_last_line_wins(self) -> None:
        # MtfFile.java:1645-1648 assigns `heatSinkKit = line` on each matching line.
        cases = (
            (
                ["heat sink kit:RISC Heat Sink Override Kit", "heat sink kit:None"],
                False,
            ),
            (
                ["heat sink kit:RISC Heat Sink Override Kit", "heat sink kit:"],
                False,
            ),
            (
                ["heat sink kit:RISC Heat Sink Override Kit", "heat sink kit: RISC Heat Sink Override Kit"],
                False,
            ),
            (
                ["heat sink kit:None", "heat sink kit:RISC Heat Sink Override Kit"],
                True,
            ),
            (
                ["heat sink kit:", "heat sink kit:RISC Heat Sink Override Kit"],
                True,
            ),
        )
        for header_lines, expected in cases:
            with self.subTest(headers=header_lines, expected=expected):
                unit = convert_lines(*header_lines)
                if expected:
                    self.assertIs(unit.get("riscHeatSinkOverrideKit"), True)
                else:
                    self.assertNotIn("riscHeatSinkOverrideKit", unit)

    @unittest.skipUnless(MEKFILES_ROOT is not None, "pinned mekfiles root unavailable")
    def test_four_pinned_risc_mtf_sources_emit_single_field_delta_and_pass_schema(self) -> None:
        assert MEKFILES_ROOT is not None
        parser = MTFParser()
        for rel, expected_sha, expected_id, expected_line in PINNED_RISC_OVERRIDE_SOURCES:
            with self.subTest(source=rel):
                src_path = MEKFILES_ROOT / rel
                self.assertEqual(hashlib.sha256(src_path.read_bytes()).hexdigest(), expected_sha)
                lines = src_path.read_text(encoding="utf-8").splitlines(keepends=True)
                self.assertEqual(
                    lines[expected_line - 1].strip(),
                    "heat sink kit:RISC Heat Sink Override Kit",
                )

                fresh = dataclass_to_dict(parser.parse_file(str(src_path)))
                self.assertEqual(fresh["id"], expected_id)
                self.assertIs(fresh.get("riscHeatSinkOverrideKit"), True)
                self.assertEqual(validate_unit(fresh), [])
                catalog = REPO_ROOT / "public/data/units/battlemechs"
                index = json.loads((catalog / "index.json").read_text(encoding="utf-8"))
                matches = [row for row in index["units"] if row["id"] == expected_id]
                self.assertEqual(len(matches), 1)
                stored = json.loads((catalog / matches[0]["path"]).read_text(encoding="utf-8"))
                self.assertIs(stored.get("riscHeatSinkOverrideKit"), fresh["riscHeatSinkOverrideKit"])

                # Removing only the `heat sink kit:` header must leave every other field identical.
                without_header_lines = [
                    line for idx, line in enumerate(lines, 1) if idx != expected_line
                ]
                without_header = dataclass_to_dict(
                    parser._parse_lines(without_header_lines, str(src_path))
                )
                self.assertNotIn("riscHeatSinkOverrideKit", without_header)
                self.assertEqual(
                    {k: v for k, v in fresh.items() if k != "riscHeatSinkOverrideKit"},
                    without_header,
                )

    @unittest.skipUnless(MEKFILES_ROOT is not None, "pinned mekfiles root unavailable")
    def test_standard_converter_entrypoints_emit_flag_on_real_mtf(self) -> None:
        assert MEKFILES_ROOT is not None
        src_path = MEKFILES_ROOT / PINNED_RISC_OVERRIDE_SOURCES[0][0]
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            single_out = root / "single.json"
            self.assertTrue(convert_mtf_file(str(src_path), str(single_out)))
            single_data = json.loads(single_out.read_text(encoding="utf-8"))
            self.assertIs(single_data.get("riscHeatSinkOverrideKit"), True)
            self.assertEqual(validate_unit(single_data), [])

            src_dir = root / "src"
            src_dir.mkdir()
            (src_dir / src_path.name).write_bytes(src_path.read_bytes())
            dir_out = root / "out"
            self.assertEqual(convert_directory(str(src_dir), str(dir_out)), (1, 0))
            emitted = list(dir_out.rglob("*.json"))
            self.assertEqual(len(emitted), 1)
            dir_data = json.loads(emitted[0].read_text(encoding="utf-8"))
            self.assertEqual(dir_data, single_data)

    @unittest.skipUnless(MEKFILES_ROOT is not None, "pinned mekfiles root unavailable")
    def test_pinned_negative_controls_omit_flag_and_pass_schema(self) -> None:
        assert MEKFILES_ROOT is not None
        parser = MTFParser()
        for rel in PINNED_NEGATIVE_CONTROLS:
            with self.subTest(source=rel):
                src_path = MEKFILES_ROOT / rel
                fresh = dataclass_to_dict(parser.parse_file(str(src_path)))
                self.assertNotIn("riscHeatSinkOverrideKit", fresh)
                self.assertEqual(validate_unit(fresh), [])


if __name__ == "__main__":
    unittest.main()
