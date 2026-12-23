# MegaMek reference tools

Run the pinned MegaMek runtime over the unit sources and check what it records.

```bash
node --import tsx scripts/java-reference/export.ts --mekfiles <mm-data>/data/mekfiles \
  --out-dir <scratch outside the repo> [--selfcheck-only] [--per-term] [--construction-terms] [--fixture <file>]
```

| File                    | Owns                                                              |
| ----------------------- | ----------------------------------------------------------------- |
| `export.ts`             | The command: runtime check, Java run, reconciliation, hashes      |
| `bv-terms.ts`           | The generated BV recording subclasses and their replay check      |
| `construction-terms.ts` | The check of the construction weight captures                     |
| `python-checks.ts`      | The Python lookup, number and message rules that the checks share |

The Java sources and `bv-stages.json` are still in
`scripts/megameklab-conversion/java-reference`, whose README describes the rows
and the limits. They move here when the Python folder goes.

The export needs the retained `runtime-reference` folder (jars, classes, JDK 21)
on the Windows PC; `export.ts` names it. `artifact-hashes.json` names these
TypeScript files where it named the Python files before.
