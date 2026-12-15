## ADDED Requirements

### Requirement: Review the current design from Preview

The BattleMech editor SHALL use one current validation result for its workbench and active tab. The sheet SHALL offer the same issue review as the header without printing editor diagnostics on the page.

#### Scenario: Review the latest edit

- **GIVEN** an edit changes the design's weight and leaves two identical items unplaced
- **WHEN** the player opens Preview
- **THEN** the review control names the first Build Status issue and its accessible name includes the same counts as the header, including the heat warning
- **AND** the player can open the existing panel to see the reason, the suggested correction and a separate action for each unplaced item
- **AND** the first fix receives focus and Escape returns focus to the control that opened the panel
- **AND** a build with no issues leaves the sheet clear

#### Scenario: Validation cannot run

- **WHEN** the check fails without producing rule results
- **THEN** the review explains that validation is unavailable and how to retry
- **AND** the sheet remains visible
