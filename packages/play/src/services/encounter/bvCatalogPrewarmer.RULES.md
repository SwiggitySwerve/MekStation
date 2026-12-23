# BV prewarmer

Automatic prewarming computes current BV through the shared `calculateUnitBV`
owner from family-qualified definitions (`catalogService.getById(id, { family })`)
without implicitly reading `validation-output/bv-validation-report.json` or
reading/writing derived disk caches. An explicitly requested `bvReportPath`
override remains supported and is keyed by `family:id` (bare ids stay in
`battlemechs`) so duplicate ids across families never collide. Legitimate `0`
BV is preserved, missing or invalid values leave `bv` unavailable (`undefined`),
and malformed units still fail through the shared BV owner
(`BVCalculator.java:103-120,190-194,232-242`, pin `48fcb2f64a1b3f2d575707ce5653dad64927b587`).
