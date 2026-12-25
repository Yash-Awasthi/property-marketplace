-- Many listings from one file: what a run needs to remember, and how a draft of it is taken back.

alter table listing_import add column archive_bytes bigint check (archive_bytes > 0);
-- True once the whole archive arrived and was found safe.
alter table listing_import add column archive_ready boolean not null default false;
-- Why a run waits or ended early, as an error code.
alter table listing_import add column stopped_code text;
-- When the row became a listing, for the number of one day.
alter table listing_import_row add column done_at timestamptz;
create index listing_import_row_done on listing_import_row (done_at) where done_at is not null;

-- The history of an offer is never changed. Only a draft from a file of this person, which no buyer
-- ever saw, is removed with its history. False when something still needs it, and nothing is removed.
create function drop_import_draft(target uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  place uuid;
  before text := coalesce(current_setting('app.retention', true), '');
begin
  select o.property_id into place from offer o
  where o.id = target and o.status = 'draft' and o.published_at is null
    and exists (select 1 from listing_import_row r join listing_import i on i.id = r.import_id
      where r.offer_id = target and i.account_id = current_account())
    and not exists (select 1 from conversation c where c.offer_id = target)
    and not exists (select 1 from media m where m.offer_id = target)
  for update of o;
  if place is null then return false; end if;
  perform set_config('app.retention', 'on', true);
  begin
    update listing_import_row set offer_id = null where offer_id = target;
    delete from offer_check where offer_id = target;
    delete from offer_day where offer_id = target;
    delete from authority where offer_id = target;
    delete from offer_paper where offer_id = target;
    delete from live_video_check where offer_id = target;
    delete from site_visit where offer_id = target;
    delete from property_submission where offer_id = target;
    delete from price_history where offer_id = target;
    delete from offer_event where offer_id = target;
    delete from offer where id = target;
  exception when foreign_key_violation then
    perform set_config('app.retention', before, true);
    return false;
  end;
  -- A record that only this draft made goes too. One that anything else names stays.
  begin
    if not exists (select 1 from offer where property_id = place)
      and exists (select 1 from property where id = place and details ->> 'addedBy' = current_account()::text) then
      delete from property_identity where property_id = place;
      delete from match_decision where property_id = place or candidate_id = place;
      delete from property_change where property_id = place;
      delete from property where id = place;
    end if;
  exception when foreign_key_violation then null;
  end;
  perform set_config('app.retention', before, true);
  return true;
end $$;
revoke execute on function drop_import_draft(uuid) from public;
grant execute on function drop_import_draft(uuid) to marketplace_app;
