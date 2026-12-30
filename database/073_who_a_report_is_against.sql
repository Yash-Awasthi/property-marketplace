-- An upheld report keeps who it was against, because the picture or message it names may be deleted before it.
-- When the report itself goes, the account keeps only the time from which its deals count again.
alter table complaint add column against_id uuid references account(id);
comment on column complaint.against_id is 'Set when the report is upheld and names one person.';
create index complaint_against on complaint (against_id) where against_id is not null;
alter table account add column trust_from timestamptz;
comment on column account.trust_from is 'Deals confirmed before this do not count: a report about a false listing was upheld then.';

create function takes_trust(category text) returns boolean language sql immutable as $$
  select category in ('fraud', 'fake_listing', 'already_sold', 'wrong_details', 'false_photo')
$$;

create function set_against() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.against_id := case when new.outcome = 'upheld' then coalesce(new.against_id, person_behind(new.subject_id)) end;
  return new;
end $$;
create trigger complaint_against before insert or update of outcome on complaint for each row execute function set_against();

create function keep_trust_from() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update account set trust_from = greatest(trust_from, old.resolved_at) where id = old.against_id;
  return null;
end $$;
create trigger complaint_gone after delete on complaint for each row
  when (old.outcome = 'upheld' and old.against_id is not null and takes_trust(old.category))
  execute function keep_trust_from();
revoke execute on function set_against(), keep_trust_from() from public;

update complaint set against_id = person_behind(subject_id) where outcome = 'upheld';

create or replace function confirmed_deals(who uuid) returns table (deals int, by_paper boolean)
language sql stable security definer set search_path = public as $$
  with since as (
    select greatest((select trust_from from account where id = who), (select max(c.resolved_at) from complaint c
      where c.against_id = who and c.outcome = 'upheld' and takes_trust(c.category))) as at
  ), good as (
    select d.id, d.buyer_id, d.by_paper, o.property_id from deal d join offer o on o.id = d.offer_id, since
    where d.seller_id = who and d.counts and (since.at is null or d.confirmed_at > since.at)
  ), apart as (
    select g.* from good g where g.buyer_id is null or not exists (
      select 1 from fraud_signal s where s.kind = 'linked_accounts' and not s.was_wrong
        and strpos(s.fingerprint, g.buyer_id::text) > 0
        and (strpos(s.fingerprint, who::text) > 0
          or exists (select 1 from good other where other.buyer_id < g.buyer_id and strpos(s.fingerprint, other.buyer_id::text) > 0)))
  )
  select count(distinct coalesce(buyer_id, property_id))::int, coalesce(bool_or(apart.by_paper), false) from apart
$$;
drop function about_seller(uuid, uuid);
