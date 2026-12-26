-- The same as 046 for the other tables where a person owns the row and somebody else decides in it.

create trigger decided_insert before insert on offer for each row when (
  new.status <> 'draft' or num_nonnulls(new.published_at, new.authority_checked_at, new.rule_set_id, new.staff_hold) > 0)
  execute function decided_by('staff');
create trigger decided_update before update on offer for each row when (
  (new.seller_id, new.organisation_id, new.published_at, new.authority_checked_at, new.rule_set_id, new.staff_hold)
    is distinct from (old.seller_id, old.organisation_id, old.published_at, old.authority_checked_at, old.rule_set_id, old.staff_hold)
  or (new.status is distinct from old.status and (new.status in ('live', 'removed', 'expired') or old.status = 'removed')))
  execute function decided_by('staff');

create trigger decided_insert before insert on authority for each row when (
  new.result <> 'pending' or (new.granted_by is not null and new.granted_by is distinct from current_account())
  or num_nonnulls(new.checked_at, new.checked_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by) > 0)
  execute function decided_by('staff');
create trigger decided_update before update on authority for each row when (
  (new.offer_id, new.kind, new.granted_by, new.checked_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by, new.revoke_reason)
    is distinct from (old.offer_id, old.kind, old.granted_by, old.checked_by, old.reviewed_document_id, old.expires_at, old.revoked_at, old.revoked_by, old.revoke_reason)
  or (new.result is distinct from old.result and new.result <> 'expired'))
  execute function decided_by('staff');

-- Another file starts the check of a paper afresh.
create trigger decided_insert before insert on offer_paper for each row when (
  new.result <> 'pending' or num_nonnulls(new.decided_by, new.decided_at, new.reviewed_document_id, new.revoked_at, new.revoked_by) > 0)
  execute function decided_by('staff');
create trigger decided_update before update on offer_paper for each row when (
  (new.result is distinct from old.result and new.result not in ('pending', 'expired'))
  or (new.decided_by is distinct from old.decided_by and new.decided_by is not null)
  or (new.reviewed_document_id is distinct from old.reviewed_document_id and new.reviewed_document_id is not null)
  or (new.revoked_at is distinct from old.revoked_at and new.revoked_at is not null))
  execute function decided_by('staff');

-- A seller offers times and calls it off. Staff accept a time and record what they saw.
create trigger decided_insert before insert on live_video_check for each row when (
  new.result <> 'pending' or num_nonnulls(new.reviewer_id, new.completed_at, new.accepted_at, new.expires_at) > 0)
  execute function decided_by('staff');
create trigger decided_update before update on live_video_check for each row when (
  (new.offer_id, new.result, new.completed_at, new.expires_at, new.checklist)
    is distinct from (old.offer_id, old.result, old.completed_at, old.expires_at, old.checklist)
  or (new.reviewer_id is distinct from old.reviewer_id and new.reviewer_id is not null)
  or (new.accepted_at is distinct from old.accepted_at and new.accepted_at is not null))
  execute function decided_by('staff');
create trigger decided_insert before insert on site_visit for each row when (
  new.result <> 'pending' or num_nonnulls(new.staff_id, new.visited_at, new.accepted_at, new.expires_at) > 0)
  execute function decided_by('staff');
create trigger decided_update before update on site_visit for each row when (
  (new.offer_id, new.result, new.visited_at, new.expires_at, new.findings, new.latitude, new.longitude)
    is distinct from (old.offer_id, old.result, old.visited_at, old.expires_at, old.findings, old.latitude, old.longitude)
  or (new.staff_id is distinct from old.staff_id and new.staff_id is not null)
  or (new.accepted_at is distinct from old.accepted_at and new.accepted_at is not null))
  execute function decided_by('staff');

create trigger decided_update before update on media for each row when (
  (new.offer_id, new.added_by, new.hidden_by, new.hidden_reason, new.hidden_until, new.screening, new.screened_by, new.altered_found, new.private_details)
    is distinct from (old.offer_id, old.added_by, old.hidden_by, old.hidden_reason, old.hidden_until, old.screening, old.screened_by, old.altered_found, old.private_details)
  or (new.state is distinct from old.state and new.state = 'ready'))
  execute function decided_by('staff');

-- An advert runs only once it was paid and approved. Its owner stops it, goes on and ends it.
create trigger decided_insert before insert on campaign for each row when (new.status <> 'draft' or new.spent_paise <> 0)
  execute function decided_by('staff');
create trigger decided_update before update on campaign for each row when (
  (new.account_id, new.offer_id, new.is_project, new.budget_paise, new.spent_paise, new.view_paise)
    is distinct from (old.account_id, old.offer_id, old.is_project, old.budget_paise, old.spent_paise, old.view_paise)
  or (new.status is distinct from old.status and new.status <> 'ended'
    and not (old.status in ('running', 'paused') and new.status in ('running', 'paused'))))
  execute function decided_by('staff');

-- Both people of a review may write in it: the author the review, the other one the reply.
create trigger decided_update before update on review for each row when (
  (new.visit_id, new.author_id, new.subject_id, new.hidden_at, new.hidden_by, new.hidden_reason, new.reply_hidden_at, new.reply_hidden_reason)
    is distinct from (old.visit_id, old.author_id, old.subject_id, old.hidden_at, old.hidden_by, old.hidden_reason, old.reply_hidden_at, old.reply_hidden_reason)
  or ((new.rating, new.body) is distinct from (old.rating, old.body) and old.author_id is distinct from current_account())
  or (new.reply is distinct from old.reply and old.subject_id is distinct from current_account()))
  execute function decided_by('staff');

create trigger decided_update before update on complaint for each row when (
  (new.raised_by, new.category, new.subject_type, new.subject_id, new.outcome, new.decided_by, new.resolved_at, new.assigned_to, new.about_decision)
    is distinct from (old.raised_by, old.category, old.subject_type, old.subject_id, old.outcome, old.decided_by, old.resolved_at, old.assigned_to, old.about_decision))
  execute function decided_by('staff');
create trigger decided_update before update on complaint_appeal for each row when (
  (new.raised_by, new.first_reviewer, new.reviewer_id, new.outcome, new.decided_at)
    is distinct from (old.raised_by, old.first_reviewer, old.reviewer_id, old.outcome, old.decided_at))
  execute function decided_by('staff');
create trigger decided_update before update on property_correction for each row when (
  (new.property_id, new.requested_by, new.proposed, new.result, new.decided_by, new.decided_at)
    is distinct from (old.property_id, old.requested_by, old.proposed, old.result, old.decided_by, old.decided_at))
  execute function decided_by('staff');
create trigger decided_update before update on data_request for each row when (
  (new.account_id, new.kind, new.decided_by, new.result, new.file_key, new.file_ready_at, new.file_ends_at)
    is distinct from (old.account_id, old.kind, old.decided_by, old.result, old.file_key, old.file_ready_at, old.file_ends_at))
  execute function decided_by('staff');

-- Only each side itself says yes to calls. Who is in a chat, and whose office it belongs to, moves with the offer.
create trigger decided_update before update on conversation for each row when (
  (new.offer_id, new.buyer_id, new.seller_id, new.organisation_id)
    is distinct from (old.offer_id, old.buyer_id, old.seller_id, old.organisation_id)
  or (new.buyer_allows_calls is distinct from old.buyer_allows_calls and old.buyer_id is distinct from current_account())
  or (new.seller_allows_calls is distinct from old.seller_allows_calls and old.seller_id is distinct from current_account()))
  execute function decided_by('program');

-- The words are of the author. Whether they are shown again after staff hid them is not.
create trigger decided_update before update on locality_review for each row when (
  (new.locality_id, new.author_id, new.hidden_reason, new.decided_by, new.decided_at)
    is distinct from (old.locality_id, old.author_id, old.hidden_reason, old.decided_by, old.decided_at)
  or (new.state is distinct from old.state and (new.state <> 'waiting' or old.state = 'hidden')))
  execute function decided_by('staff');
