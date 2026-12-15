## ADDED Requirements

### Requirement: Settlement evidence on a copied battle

The rehearsal SHALL check the recorded deployment and the evidence that a suspended or completed solo battle needs for settlement. It SHALL distinguish a prepared operation from a launched battle and a settled result from a pending credit.

#### Scenario: An operation can be replayed but cannot settle

- **WHEN** a required review is missing, a launched roster construction is lost, a pilot cannot be read or an unsettled battle is already credited
- **THEN** the rehearsal reports the blocking identity or evidence problem
- **AND** a suspended battle with this problem is excluded from successful resumptions

#### Scenario: A career changes after settlement

- **WHEN** the stored receipt, owner, participants, result and applied battle agree
- **THEN** later removal of a pilot does not invalidate that settled history
- **AND** a receipt belonging to another owner cannot excuse a missing career check
