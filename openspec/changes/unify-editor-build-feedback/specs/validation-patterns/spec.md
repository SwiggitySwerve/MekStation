## MODIFIED Requirements

### Requirement: Toast on New Errors

The system SHALL show toast notifications when new critical or error validation issues appear.

The editor tracks the previous result in `src/hooks/useValidationToast.ts`.

#### Scenario: New critical error appears

- **GIVEN** validation state with 0 critical errors
- **WHEN** validation updates to 1 critical error
- **THEN** a toast SHALL be shown with variant 'error'
- **AND** toast message SHALL be the error's message
- **AND** toast duration SHALL be 6000ms
- **AND** toast action button SHALL be labeled "Go to {TabLabel}"
- **AND** clicking action SHALL call onNavigate(tabId)

#### Scenario: New error appears (non-critical)

- **GIVEN** validation state with 0 errors and 0 critical errors
- **WHEN** validation updates to 1 error (severity ERROR)
- **THEN** a toast SHALL be shown with variant 'warning'
- **AND** toast duration SHALL be 4000ms
- **AND** toast action button SHALL navigate to the error's tab

#### Scenario: Error count increases but critical count unchanged

- **GIVEN** validation state with 1 critical error and 2 errors
- **WHEN** validation updates to 1 critical error and 3 errors
- **THEN** a toast SHALL be shown for the new ERROR (not CRITICAL_ERROR)
- **AND** toast variant SHALL be 'warning'

#### Scenario: Toast disabled

- **GIVEN** useValidationToast called with enabled: false
- **WHEN** validation state updates with new errors
- **THEN** no toast SHALL be shown

#### Scenario: No navigation callback

- **GIVEN** useValidationToast called without onNavigate
- **WHEN** a new error appears
- **THEN** toast SHALL be shown without action button

#### Scenario: Initial validation state

- **GIVEN** useValidationToast hook first renders
- **WHEN** validation state has existing errors
- **THEN** no toast SHALL be shown (initialization only)
- **AND** the current errors SHALL establish the baseline for the next edit

#### Scenario: A subsequent edit changes the issue

- **WHEN** another item fails a rule that already flagged a different installation
- **THEN** the notification identifies the newly failing item and links to its correction
- **AND** the earlier notification and its action disappear
- **AND** resolving the problem or leaving the unit withdraws the notification without dismissing unrelated messages
- **AND** an unchanged issue keeps its original expiry
