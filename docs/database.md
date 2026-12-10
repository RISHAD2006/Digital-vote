# Database
Tables: profiles, elections (+nomination_start/end, campaign_start), positions, candidates (is_nota), eligible_voters, voter_status, ballots, audit_logs, login_attempts, nominations.
Functions: cast_vote, verify_receipt, verify_chain, verify_chain_detail, get_turnout, get_results, set_results_published, log_login_attempt, submit_nomination, review_nomination, get_nominations, my_nominations, import_voters, remove_voter, get_student_overview, get_suspicious_logins, get_audit_logs, is_admin.
Triggers: new auth user -> profile; position insert -> NOTA candidate; audit on elections/positions/candidates; lock positions/candidates once ballots exist.
Run order: schema.sql, schema_addons.sql, optional seed.sql. Students can write only their own name/ID/department/year in `profiles` (column grant); role cannot be changed from the browser.
Result-related tables: none needed; results are computed by `get_results` from ballots.
