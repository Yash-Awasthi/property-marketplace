-- What visitors think of the site. It is not a report: nobody is accused and no deadline runs.

create table feedback (
  id         uuid primary key default uuidv7(),
  account_id uuid references account(id),
  rating     int not null check (rating between 1 and 5),
  body       text not null default '' check (length(body) <= 2000),
  page       text check (page ~ '^/' and length(page) <= 300),
  state      text not null default 'new' check (state in ('new', 'planned', 'done', 'closed')),
  note       text check (length(note) <= 500),
  decided_by uuid references account(id),
  created_at timestamptz not null default now(),
  constraint decided_by_somebody check ((state = 'new') = (decided_by is null))
);
create index feedback_new on feedback (created_at, id) where state = 'new';
create index feedback_account on feedback (account_id) where account_id is not null;
create index feedback_decider on feedback (decided_by) where decided_by is not null;
comment on table feedback is 'private';

alter table feedback enable row level security;
create policy worker_all on feedback to marketplace_worker using (true) with check (true);
create policy system_all on feedback to marketplace_app using ((select acting_system())) with check ((select acting_system()));
create policy staff_all on feedback to marketplace_app using ((select is_staff())) with check ((select is_staff()));
create policy own_read on feedback for select to marketplace_app using (account_id = (select current_account()));
grant select, insert, update on feedback to marketplace_app, marketplace_worker;
grant delete on feedback to marketplace_worker;

-- An advert is reported through the business behind it.
alter table complaint drop constraint complaint_subject_type_check;
alter table complaint add constraint complaint_subject_type_check
  check (subject_type in ('property', 'offer', 'account', 'message', 'media', 'review', 'locality_review', 'business', 'service'));
