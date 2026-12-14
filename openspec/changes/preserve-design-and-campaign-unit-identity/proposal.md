## Why

An unchanged Locust LCT-1L loses six Triple Strength Myomer slots on save. Its Battle Value drops from 474 to 432. A campaign can field two copies of that design with different pilots and damage. Each copy needs a stable link to the design it received.

## What Changes

Define design, installation and campaign identities in the [unit model](../../specs/unit-entity-model/spec.md). Preserve them through import, library save, reopen and assignment. Refuse operations that would silently discard required facts.

## Impact

Use existing family loaders, serializers and campaign manifests. Keep calculation changes, battle execution and conversion of player records in their [planned phases](../../planning/ACTIVE-CHANGES-ROADMAP.md).
