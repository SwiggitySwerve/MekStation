/** Independent schema expectation for a freshly migrated campaign store.
 */
export const EXPECTED_SQLITE_TRIGGERS = [
  'action_audit_insert_not_published',
  'action_audit_no_delete',
  'action_audit_no_rewrite',
  'action_audit_no_update',
  'campaign_grant_insert_active',
  'campaign_grant_no_delete',
  'campaign_grant_revoke_only',
  'campaign_unit_construction_no_update',
  'delivery_epoch_no_delete',
  'delivery_epoch_no_update',
  'delivery_event_mapping_no_delete',
  'delivery_event_mapping_no_update',
  'delivery_generation_bump_only',
  'delivery_generation_insert_baseline',
  'delivery_generation_no_delete',
  'event_history_artifact_entries_no_delete',
  'event_history_artifact_entries_no_update',
  'event_history_artifact_manifest_sealed',
  'event_history_artifact_manifests_no_delete',
  'event_history_artifact_manifests_no_update',
  'event_history_branches_ancestry_guard',
  'event_history_branches_immutable_lineage',
  'event_history_branches_no_delete',
  'event_history_branches_root_genesis_digest_guard',
  'event_history_branches_status_monotonic',
  'event_history_correction_leases_epoch_monotonic',
  'event_history_correction_leases_expiry_extends_only',
  'event_history_correction_leases_immutable',
  'event_history_correction_leases_no_delete',
  'event_history_correction_leases_state_terminal',
  'event_history_effective_heads_branch_must_be_effective_on_insert',
  'event_history_effective_heads_branch_must_be_effective_on_update',
  'event_history_supersessions_no_delete',
  'event_history_supersessions_no_update',
  'event_journal_batches_no_delete',
  'event_journal_batches_no_update',
  'event_journal_causations_no_delete',
  'event_journal_causations_no_update',
  'event_journal_entity_refs_no_delete',
  'event_journal_entity_refs_no_update',
  'event_journal_events_no_delete',
  'event_journal_events_no_update',
  'private_access_audit_no_delete',
  'private_access_audit_no_update',
  'private_record_insert_present',
  'private_record_no_delete',
  'private_record_no_rewrite',
  'private_record_rejection_detail_requires_command',
  'replay_checkpoints_no_update',
] as const;

/** Every table: its columns in order, then its keys, unique rules, indexes and foreign keys. */
export const EXPECTED_SQLITE_TABLES: Record<string, string> = {
  action_audit:
    'command_id campaign_session_id match_id stream_type stream_id command_digest actor_principal_id actor_participant_id actor_role lifecycle_state safe_reason_code correlation_id created_at updated_at published_receipt_id committed_first_revision committed_last_revision committed_event_count; index campaign_session_id; key command_id; unique campaign_session_id command_id',
  campaign_authority_migration: 'campaign_id payload; key campaign_id',
  campaign_battle_saves:
    'campaign_id version battle_ids save; key campaign_id version',
  campaign_combat_outcome_inbox:
    'outcome_id outcome_version campaign_id command_id command_digest first_stream_revision last_stream_revision first_commit_position last_commit_position received_at; index campaign_id received_at; key outcome_id outcome_version',
  campaign_grant:
    'grant_id campaign_id participant_id issuer_public_key scopes issued_at expires_at revoked_at created_at; index campaign_id; key grant_id',
  campaign_host_instance: 'id instance_id; key id',
  campaign_participant_cursor:
    'campaign_id grant_id participant_id delivery_epoch_id acked_sequence updated_at; index delivery_epoch_id; key campaign_id grant_id participant_id',
  campaign_pilot_instances:
    'id campaign_id vault_pilot_id statblock_data pilot_name pilot_callsign status gunnery piloting wounds current_xp campaign_xp_earned kill_count missions_participated assigned_unit_instance_id recovery_time notes created_at updated_at; assigned_unit_instance_id -> campaign_unit_instances.id; index campaign_id; index status; index vault_pilot_id; key id; vault_pilot_id -> pilots.id',
  campaign_public_applied_view:
    'campaign_id session_id participant_id branch_id effective_generation acknowledged_journal_cut viewer_authority_fingerprint receipt_id applied_at; key campaign_id session_id participant_id',
  campaign_session:
    'campaign_id session_id readiness_revision active_branch; key campaign_id session_id',
  campaign_session_force_claim:
    'campaign_id session_id mission_id force_id participant_id claimed_at; index campaign_id session_id mission_id participant_id; key campaign_id session_id mission_id force_id',
  campaign_session_participant:
    'campaign_id session_id participant_id seat bound_at revoked_at; key campaign_id session_id participant_id; partial index campaign_id session_id; partial unique campaign_id session_id',
  campaign_unit_assignment:
    'campaign_id unit_id digest; key campaign_id unit_id',
  campaign_unit_construction:
    'campaign_id unit_id unit_ref unit_source source_version data digest; key campaign_id unit_id',
  campaign_unit_instances:
    'id campaign_id vault_unit_id vault_unit_version unit_name unit_chassis unit_variant status damage_state assigned_pilot_instance_id force_id force_slot total_kills missions_participated estimated_repair_cost estimated_repair_time notes created_at updated_at; assigned_pilot_instance_id -> campaign_pilot_instances.id; index campaign_id; index force_id; index status; index vault_unit_id; key id',
  campaigns:
    'id version schema_version name faction_id campaign_date balance saved_at origin_device_id payload; index saved_at; key id',
  custom_units:
    'id chassis variant tonnage tech_base era rules_level unit_type data current_version created_at updated_at; index chassis; index era; index tech_base; key id; unique chassis variant',
  delivery_epoch:
    'delivery_epoch_id principal_id campaign_session_id participant_id membership_revision stream_type stream_id projector_version effective_generation created_at; key delivery_epoch_id; unique principal_id campaign_session_id participant_id membership_revision stream_type stream_id projector_version effective_generation',
  delivery_event_mapping:
    'delivery_epoch_id projected_event_identity delivery_sequence created_at; unique delivery_epoch_id delivery_sequence; unique delivery_epoch_id projected_event_identity',
  delivery_generation:
    'campaign_session_id stream_type stream_id effective_generation; unique campaign_session_id stream_type stream_id',
  event_history_artifact_manifest_entries:
    'stream_type stream_id candidate_branch_id artifact_kind artifact_id source_revision; candidate_branch_id -> event_history_branches.branch_id; key stream_type stream_id candidate_branch_id artifact_kind artifact_id; stream_id -> event_history_branches.stream_id; stream_type -> event_history_branches.stream_type',
  event_history_artifact_manifests:
    'stream_type stream_id candidate_branch_id manifest_digest entry_count derived_at; candidate_branch_id -> event_history_branches.branch_id; key stream_type stream_id candidate_branch_id; stream_id -> event_history_branches.stream_id; stream_type -> event_history_branches.stream_type',
  event_history_branches:
    'stream_type stream_id branch_id parent_branch_id ancestor_depth base_revision base_event_id base_digest status created_by reason created_at; index stream_type stream_id parent_branch_id; key stream_type stream_id branch_id; parent_branch_id -> event_history_branches.branch_id; partial unique stream_type stream_id; stream_id -> event_history_branches.stream_id; stream_type -> event_history_branches.stream_type',
  event_history_correction_leases:
    'stream_type stream_id lease_id owner actor reason fencing_epoch expected_branch_id expected_revision expected_digest expected_generation acquired_at_ms expires_at_ms state; expected_branch_id -> event_history_branches.branch_id; key stream_type stream_id lease_id; partial unique stream_type stream_id; stream_id -> event_history_branches.stream_id; stream_type -> event_history_branches.stream_type; unique stream_type stream_id fencing_epoch',
  event_history_effective_heads:
    'stream_type stream_id branch_id effective_generation installed_at; branch_id -> event_history_branches.branch_id; key stream_type stream_id; stream_id -> event_history_branches.stream_id; stream_type -> event_history_branches.stream_type',
  event_history_supersessions:
    'stream_type stream_id superseded_branch_id replacement_branch_id prior_generation replacement_generation reason recorded_at; key stream_type stream_id superseded_branch_id; replacement_branch_id -> event_history_branches.branch_id; stream_id -> event_history_branches.stream_id; stream_id -> event_history_branches.stream_id; stream_type -> event_history_branches.stream_type; stream_type -> event_history_branches.stream_type; superseded_branch_id -> event_history_branches.branch_id',
  event_journal_batches:
    'command_id command_digest canonicalizer_version stream_type stream_id branch_id event_count first_stream_revision last_stream_revision first_commit_position last_commit_position recorded_at; key command_id; unique first_commit_position; unique last_commit_position',
  event_journal_causations:
    'event_id commit_position causation_event_id; commit_position -> event_journal_events.commit_position; event_id -> event_journal_events.event_id; index causation_event_id commit_position event_id; key event_id causation_event_id',
  event_journal_entity_refs:
    'event_id commit_position entity_type entity_id role; commit_position -> event_journal_events.commit_position; event_id -> event_journal_events.event_id; index entity_type entity_id commit_position event_id; index entity_type entity_id role commit_position event_id; key event_id entity_type entity_id role',
  event_journal_events:
    'event_id command_id stream_type stream_id branch_id stream_revision commit_position command_index event_type event_version correlation_id actor_kind actor_id authority_type authority_id occurred_at recorded_at canonicalizer_version previous_stream_event_digest event_digest payload_json; command_id -> event_journal_batches.command_id; index authority_type authority_id commit_position; index correlation_id commit_position; key event_id; unique command_id command_index; unique commit_position; unique event_id commit_position; unique stream_type stream_id branch_id stream_revision',
  event_journal_store_state:
    'singleton_id last_commit_position; key singleton_id',
  event_journal_stream_heads:
    'stream_type stream_id branch_id stream_revision event_digest; key stream_type stream_id branch_id',
  local_seat_credential_operations:
    'operation_id seat_id kind fingerprint result_generation created_at; key operation_id; unique seat_id result_generation',
  local_seat_credentials:
    'seat_id label public_key encrypted_private_key generation revoked_at failed_attempts locked_until_ms updated_at; key seat_id',
  match_authority_baseline:
    'stream_id stream_type branch_id revision digest effective_generation source first_retained_revision imported_at; key stream_id',
  match_logs:
    'id version winner reason turn_count payload created_at; index created_at; index version; key id',
  migrations: 'version name applied_at; key version',
  pilot_abilities:
    'id pilot_id ability_id acquired_date acquired_game_id designation_kind designation_value xp_spent; index pilot_id; key id; pilot_id -> pilots.id; unique pilot_id ability_id',
  pilot_campaign_xp:
    'pilot_id campaign_id credited; key pilot_id campaign_id; pilot_id -> pilots.id',
  pilot_kills:
    'id pilot_id target_id target_name weapon_used kill_date game_id; index pilot_id; key id; pilot_id -> pilots.id',
  pilot_missions:
    'id pilot_id game_id mission_name mission_date outcome xp_earned kills; index pilot_id; key id; pilot_id -> pilots.id',
  pilots:
    'id name callsign affiliation portrait background type status gunnery piloting wounds missions_completed victories defeats draws total_kills xp total_xp_earned rank created_at updated_at awards battle_records; index affiliation; index status; key id',
  private_access_audit:
    'id opaque_ref actor_principal_id actor_role purpose result safe_reason_code occurred_at; index opaque_ref; key id',
  private_record:
    'opaque_ref campaign_session_id command_id record_kind payload payload_state retention_class created_at updated_at; index campaign_session_id; key opaque_ref; partial unique campaign_session_id command_id',
  private_retention_state:
    'retention_class policy configured_at; key retention_class',
  replay_checkpoints:
    'checkpoint_id stream_id branch_id revision schema_pipeline_fingerprint projector_id projector_version source_tail_digest state_digest state_json recorded_at; key checkpoint_id; unique stream_id branch_id projector_id projector_version schema_pipeline_fingerprint revision',
  unit_versions:
    'id unit_id version data saved_at notes revert_source; index unit_id; index unit_id version; key id; unique unit_id version; unit_id -> custom_units.id',
};
