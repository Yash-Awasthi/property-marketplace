-- Numbers 018, 028 and 029 were never used.

-- Two flats or houses that name the same number may be two homes. Land and projects keep one page per key.
alter table property_identity drop constraint property_identity_pkey, add primary key (key, property_id);
create unique index property_identity_one on property_identity (key) where kind in ('khasra', 'ulpin', 'rera_project');
create index property_identity_shared on property_identity (key) where kind not in ('khasra', 'ulpin', 'rera_project');

alter table contact_change add column told_at timestamptz, add column tell_tries int not null default 0;
alter table document add column page_count int;
-- An address that fails again and again is left alone for a while.
alter table partner_address add column failures int not null default 0, add column waits_until timestamptz;
create index rate_limit_resets on rate_limit (resets_at);
-- The action in the record of decisions that an appeal is about.
alter table complaint add column about_decision text;
-- Whoever made a report without an account appeals with its code.
alter table complaint_appeal alter column raised_by drop not null;

alter table staff_approval add column ends_at timestamptz not null default now() + interval '30 days';
create unique index staff_approval_waiting on staff_approval (action, subject_id) where decision is null;

alter table legal_order drop constraint legal_order_subject_type_check;
alter table legal_order add constraint legal_order_subject_type_check
  check (subject_type in ('offer', 'media', 'property', 'account', 'conversation', 'review', 'locality_review', 'other'));

create function review_reply_only() returns trigger language plpgsql as $$
begin
  raise exception 'the person reviewed may change only the reply' using errcode = 'check_violation';
end $$;
revoke execute on function review_reply_only() from public;
create trigger review_reply_only before update on review for each row
  when (old.subject_id = current_account() and not acting_system()
    and to_jsonb(old) - 'reply' is distinct from to_jsonb(new) - 'reply')
  execute function review_reply_only();

-- A sold home leaves the search at once, not when the worker next runs. The worker still has to hear that one left.
alter table search_change add column gone boolean not null default false;

create or replace function mark_search(ids uuid[]) returns void
language sql security definer set search_path = public as $$
  with removed as (
    delete from search_row s where s.property_id = any(ids) and not exists (
      select 1 from offer o where o.property_id = s.property_id and o.intent = s.intent and o.status = 'live')
    returning s.property_id
  )
  insert into search_change (property_id, gone)
    select distinct id, exists (select 1 from removed r where r.property_id = id)
    from unnest(ids) as id where id is not null;
$$;
