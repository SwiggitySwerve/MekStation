# Pinned reference policy

The settings MegaMek must have been run with when the answers in
`config/reference` were recorded. A recording made with other settings or other
versions is reported as a violation.

The policy generator derives them for every pinned source from immutable Git
objects and native verifier contracts. It accepts no native reference or
comparator result as an input. Generating does not approve the result: it needs
explicit approval before it is used as trust evidence.

```text
npm run units:reference-policy -- --runtime-root <retained-runtime-reference> --config-receipt <accepted-verifier-config.json> --out config/reference-policy
```

It runs `bin/java.exe` from the toolchain recorded in the retained runtime, and
formats its output with the repository's oxfmt. Generate twice into separate
directories outside the repository and compare both files byte for byte before
publishing them here. It exits 1 when a setting stays unspecified.

## expected-reference-policy.json

Version 1: the runtime versions, crew, network, BV overrides and
`battleValueMode`, then the per-source verifier settings in a short form:

- `settings`: each distinct settings block once, in first-use order over the
  sorted source paths.
- `units`: source path to index into `settings`.

The reader in `scripts/unit-parity/unit-bv-reference.ts` refuses unknown
top-level keys, an index that is not a whole number inside the list, and an
unused or repeated block. It then gives every path its block and compares it
with the recorded `construction.settings` of that source.

## derivation.json

The evidence: the four pins, the rule cited for each setting, the hashes of the
native sources, consumed XML, runtime files and generator inputs, and every
unspecified setting. Unrecognized source expressions produce explicit null
expectations and an enumerated unspecified reason. They never become a neutral
value or a pass. The digest of each source is in the reference rows.

Source identities come from the immutable Git inventory
(`scripts/unit-sources/source-inventory.ts`). Archive text must reproduce each
inventoried blob hash before it can supply a setting.

## Rules of the derivation

Verifier options resolve native interface getters through JAXB field names,
native default initializers and the independently recorded consumed XML.
Profile selection follows pinned loader/entity flags and verifier dispatch,
including support-vehicle precedence and inherited aerospace flags. For an
absent XML section, native EntityVerifier profile initializers supply a
TestXMLOption whose getter defaults are derived and cited by source line. The
declared getter set also drives omission accounting, including missing
profiles. Technology settings follow native MTF/BLK switches and TechConstants;
BLK's IS/year exception is retained. The game year comes from the native
verifier initializer.

MekHQ is research context only; it is not loaded and no compatibility is
claimed for it. Native build manifests, the portable toolchain, exporter and
helper source bytes and the documented invocation supply the runtime,
crew/network and BV override expectations. The full Java version string is
captured from the selected toolchain, not from a reference row.

The pinned LF XML hash and the consumed CRLF XML hash stay distinct exact
identities. Text normalization explains their relation; trust checks use the
consumed byte digest. The provenance file beside the reference stays separate
from the expected policy and must be bound to the exact reference bytes.

A trust proof needs `ok: true` and zero violations over every source in the
reference. A report-only run that exits 0 is not a proof. A trust pass is not
construction or BV parity.
