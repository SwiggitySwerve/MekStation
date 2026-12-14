## ADDED Requirements

### Requirement: Keep solo rules outside shared commands

The existing shared seat and host routes SHALL refuse SetHouseRules and development launches for shared campaigns. A saved override MUST NOT be discarded to launch through another path. Journal conflict classification SHALL recognize the battle selection as its own field.

#### Scenario: A seat requests custom rules

- **WHEN** a shared participant submits a battle selection
- **THEN** the guest, approval and direct seat paths cannot commit it or expose a private solo credential
