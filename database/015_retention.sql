-- Lets the worker end two more tables by their period (apps/server/src/retention.ts).

create policy worker_all on staff_access to marketplace_worker using (true) with check (true);
grant delete on payment_notice to marketplace_worker;

-- Without these every deleted row reads the whole table that could still name it.
create index authority_document on authority (document_id);
create index offer_paper_document on offer_paper (document_id);
create index verification_document on verification (document_id);
create index visit_share_visit on visit_share (visit_id);
create index campaign_verification on campaign (rera_verification_id);
create index complaint_reply_complaint on complaint_reply (complaint_id);
create index complaint_conversation on complaint (conversation_id);
create index staff_access_complaint on staff_access (complaint_id);
create index staff_access_verification on staff_access (verification_id);
create index staff_access_authority on staff_access (authority_id);
create index staff_access_paper on staff_access (offer_paper_id);
