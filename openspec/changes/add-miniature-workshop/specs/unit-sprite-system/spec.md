## ADDED Requirements

### Requirement: Reviewable stock miniatures

Gameplay SHALL provide a separate Miniature Workshop at `/gameplay/miniatures` with one distinct three-dimensional model per exact stock BattleMech chassis, tonnage and configuration. The workshop SHALL leave live map selection and visibility unchanged.

#### Scenario: Check a frame shared by variants

- **WHEN** stock records share a chassis, tonnage and configuration
- **THEN** they have one workshop model
- **AND** a different tonnage or configuration has its own shape with the appropriate number of legs
- **AND** unrecognized contacts do not resolve to a workshop model

#### Scenario: Inspect an alternative

- **WHEN** a visitor selects a catalog entry
- **THEN** the current kit and proposal can be compared side by side with synchronized rotation, pose, camera and team colors
- **AND** the visitor can hide the current model and reset the view

#### Scenario: Browse a narrow display

- **WHEN** a visitor searches, filters or pages through the roster and selects an entry below the preview
- **THEN** the selected model comes into view and stays selected while browsing other pages
- **AND** an empty search can be cleared
- **AND** every stock variant designation can find the body that represents it
