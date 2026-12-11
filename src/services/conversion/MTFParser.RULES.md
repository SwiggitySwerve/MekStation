# FrankenMek structure import

`MTFParser.components.ts` owns structure extraction for the API importer;
`mtf_parser_builders.py` is its Python converter counterpart. Both delegate
structure identities to their existing mapping owners.

Pinned MegaMek `48fcb2f64`, `MtfFile.java:669-720`, separates each donor's
native type from its mass at the last colon. Explicit IS/Clan qualifiers win;
unqualified names use the chassis tech base. Unknown native names fail at the
import boundary. Canonical JSON identifiers are not native MTF spellings.

`structure.typeByLocation` is optional. Importing a FrankenMek emits a map,
including an empty map when no explicit donor types exist. Missing and scalar
Hybrid entries retain Java's Standard default. Non-Hybrid scalar entries use
the global native type. Existing donor-tonnage payloads remain unchanged.

Old documents without this map retain global structure behavior. Do not infer
donor types from critical slots or rewrite old saves/catalogs. The unit JSON
Schema owns canonical structure and location identities; generated Zod is
produced by `scripts/generate-zod-schemas.mjs`.

# Numeric fields

`parseMtfInteger` (`MTFParser.types.ts`) is the one integer reader for every
numeric MTF field the API importer reads. It accepts what pinned MegaMek
`48fcb2f64` `Integer.parseInt` accepts: an optional sign, then ASCII digits,
within int range. Anything else refuses the file with
`<field>: '<value>' is not a number` and the importer answers 400. MegaMek
refuses the same file: the throw ends `getEntity` (`MtfFile.java:633-636`) or
the constructor (`MtfFile.java:234-243`).

Each caller passes the substring Java parses, trimmed only where Java trims.
Java trims the whole line (`MtfFile.java:737`); `parseRawField` keeps the value
untrimmed and `parseField` trims it.

| Field                                           | Java read                                   | Value passed |
| ----------------------------------------------- | ------------------------------------------- | ------------ |
| `mass`, `jump mp`                               | `substring(5)`, `substring(8)` (363-364)    | raw          |
| front armor                                     | text after the last `:` (478)               | raw          |
| rear armor (`RTL/RTR/RTC`)                      | `substring(10)` (530)                       | raw          |
| `mul id`, `bv`, `Weapons`                       | `substring` (1823, 1808, 1885)              | raw          |
| `engine`                                        | up to the first space (399)                 | raw          |
| `heat sinks`                                    | the two characters after `:`, trimmed (369) | raw          |
| `era`, `rules level`, `Base Chassis Heat Sinks` | `.trim()` (334, 831, 371)                   | trimmed      |
| `original era`                                  | `.trim()`, skipped when blank (335-341)     | trimmed      |
| `walk mp`                                       | ignored (1722-1724)                         | trimmed      |

So `mass: 50`, `LA armor:12abc`, `mass:` and `mass:50.0` are refused, and
`era: 3025` and `mass:+50` are accepted. `walk mp` is the declared deviation:
Java ignores the line, but the unit stores it, so a present value must parse.
`bv` and `original era` are read only to refuse what Java refuses.
`rules level` must be 1-5 (`mapRulesLevel`, `MtfFile.java:828-905`).

An empty value on a present line is a malformed value, never a default. A
missing line keeps the importer's default (`walk mp` 0; no `mul id` or
`Base Chassis Heat Sinks`, as Java's -1; era 3025, rules level 2, mass and
jump 0, engine Fusion 0, 10 Single heat sinks, armor location absent).

Known deviation: Java's `Character.digit` also accepts non-ASCII digits
(`LA armor:٣٤` loads as 34). The importer refuses them.
