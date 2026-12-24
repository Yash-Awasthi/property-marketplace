-- Opening and closing a state: asked by one person, decided by another.

create table state_rule_proposal (
  id             uuid primary key default uuidv7(),
  state_code     text not null,
  open_to_public boolean not null,
  rules          jsonb not null,
  sources        jsonb not null,
  reviewed_by    text not null,
  effective_from date not null,
  reason         text not null,
  requested_by   uuid not null references account(id),
  created_at     timestamptz not null default now(),
  decision       text check (decision in ('approved', 'refused')),
  decided_by     uuid references account(id),
  decided_at     timestamptz,
  constraint proposal_needs_second_person check (decision <> 'approved' or decided_by <> requested_by),
  check ((decision is null) = (decided_by is null) and (decision is null) = (decided_at is null))
);
create unique index state_rule_proposal_waiting on state_rule_proposal (state_code) where decision is null;

-- The offers of a state are checked again in groups after a new version starts. These say how far that is.
alter table state_rule_set add column applied_at timestamptz;
alter table state_rule_set add column applied_upto uuid;
update state_rule_set set applied_at = now();

grant select, insert, update on state_rule_proposal to marketplace_app, marketplace_worker;
