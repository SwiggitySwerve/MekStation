## MODIFIED Requirements

### Requirement: Self-Risk Summary in Options

Each `IPhysicalAttackOption` SHALL carry `selfRisk` with damage to the attacker, PSR or auto-fall conditions and displacement needs. The inline physical attack preview SHALL render that projection without calculating these rules again.

#### Scenario: Charge self-risk includes collision damage

- **GIVEN** a 60-ton attacker charging a 40-ton target
- **THEN** `selfRisk.damageToAttacker` SHALL be 4 and `selfRisk.pilotingSkillRoll` SHALL be `{trigger: "ChargeCompleted", required: true}`

#### Scenario: DFA self-risk includes leg damage + miss-fall

- **GIVEN** a 55-ton DFA
- **THEN** `selfRisk.damageToAttacker` SHALL be 11 (leg damage on hit or miss) and `selfRisk.onMiss` SHALL be `"AttackerFalls"`

#### Scenario: Push self-risk is empty

- **THEN** a Push SHALL have `selfRisk.damageToAttacker` 0 and `selfRisk.onMiss` null
