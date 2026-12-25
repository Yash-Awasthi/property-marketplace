-- Offices at work: colleagues share listings and chats by their rights. A row of an office opens only
-- for the people who work there now, also when somebody forgot to hand it over.

-- The office of a person, if they have this right in it. Owners and managers have all of them.
create function office_for(wanted text) returns uuid
language sql stable security definer set search_path = public as $$
  select m.organisation_id from organisation_member m join organisation o on o.id = m.organisation_id
  where m.account_id = current_account() and m.left_at is null and o.closed_at is null
    and (m.role in ('owner', 'manager')
      or case wanted when 'list' then m.may_list when 'chat' then m.may_chat when 'numbers' then m.may_numbers end)
$$;

-- An office stands beside a seller by name only once its registration was checked.
create function office_name(target uuid) returns text
language sql stable security definer set search_path = public as $$
  select o.name from organisation o
  where o.id = target and o.closed_at is null and exists (
    select 1 from verification v
    where v.organisation_id = o.id and v.kind in ('rera_agent', 'business') and v.result = 'passed'
      and v.revoked_at is null and coalesce(v.expires_at > now(), true))
$$;
revoke execute on function office_for(text), office_name(uuid) from public;
grant execute on function office_for(text), office_name(uuid) to marketplace_app, marketplace_worker;

create function colleagues(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organisation_member x join organisation_member y using (organisation_id)
    where x.account_id = a and y.account_id = b and x.left_at is null and y.left_at is null)
$$;

-- Chats and papers have no rule for the program itself. The next functions change only what an office needs.
-- Who bought here before joining cannot be both sides of a chat, so that chat stays and closes with its seller.
create function give_chats(of_offer uuid, from_account uuid, to_account uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not acting_system() or not colleagues(from_account, to_account) then
    raise exception 'chats go only between colleagues' using errcode = '42501';
  end if;
  -- Who blocked the seller blocked the office's side of this chat.
  insert into account_block (blocker_id, blocked_id)
    select c.buyer_id, to_account from conversation c
    join account_block b on b.blocker_id = c.buyer_id and b.blocked_id = from_account
    where c.offer_id = of_offer and c.buyer_id <> to_account
    on conflict do nothing;
  -- The yes to calls was the first seller's own.
  update conversation set seller_id = to_account, seller_allows_calls = false
    where offer_id = of_offer and seller_id = from_account and buyer_id <> to_account;
end $$;

create function free_chats(office uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not acting_system() or exists (select 1 from organisation_member where organisation_id = office and left_at is null) then
    raise exception 'somebody still works here' using errcode = '42501';
  end if;
  update conversation set organisation_id = null where organisation_id = office;
end $$;

-- This moves only the papers that colleagues of one office hand over:
-- a paper that proves something else of the first person stays with them.
create function give_papers(papers uuid[], from_account uuid, to_account uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not acting_system() or not colleagues(from_account, to_account) then
    raise exception 'papers go only between colleagues' using errcode = '42501';
  end if;
  update document d set account_id = to_account
  where d.id = any(papers) and d.account_id = from_account
    and not exists (select 1 from authority a join offer o on o.id = a.offer_id where a.document_id = d.id and o.seller_id = from_account)
    and not exists (select 1 from offer_paper p join offer o on o.id = p.offer_id where p.document_id = d.id and o.seller_id = from_account)
    and not exists (select 1 from verification v where v.document_id = d.id and v.account_id = from_account);
end $$;
revoke execute on function colleagues(uuid, uuid), give_chats(uuid, uuid, uuid), free_chats(uuid), give_papers(uuid[], uuid, uuid) from public;
grant execute on function give_chats(uuid, uuid, uuid), free_chats(uuid), give_papers(uuid[], uuid, uuid) to marketplace_app;

-- A chat belongs to the office of its offer, whoever starts it.
create function chat_office() returns trigger language plpgsql as $$
begin
  new.organisation_id := (select organisation_id from offer where id = new.offer_id);
  return new;
end $$;
create trigger chat_office before insert on conversation for each row execute function chat_office();

-- The check of an office counts for the listings of all who work there.
create or replace function verification_changes_search() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform mark_search(array(select property_id from offer
    where status = 'live' and (seller_id = new.account_id or organisation_id = new.organisation_id)));
  return null;
end $$;

-- The inbox of an office, in the order of conversation_seller_last.
drop index conversation_organisation;
create index conversation_organisation on conversation (organisation_id, last_message_at desc nulls last, id)
  where organisation_id is not null;

do $$
declare
  t record;
  me constant text := '(select current_account())';
  office constant text := '(select my_office())';
  my_offer constant text := format(
    '(organisation_id is null and seller_id = %1$s) or (organisation_id = %2$s and seller_id = %1$s) or organisation_id = (select office_for(''list''))', me, office);
  my_chat constant text := format(
    'buyer_id = %1$s or (organisation_id is null and seller_id = %1$s) or (organisation_id = %2$s and seller_id = %1$s) or organisation_id = (select office_for(''chat''))', me, office);
  my_offers constant text := format('offer_id in (select id from offer where %s)', my_offer);
  my_chats constant text := format('conversation_id in (select id from conversation where %s)', my_chat);
  -- The two people of a call. A colleague does not listen in.
  my_calls constant text := format('conversation_id in (select id from conversation where (%s) and %s in (buyer_id, seller_id))', my_chat, me);
  my_visits constant text := format('visit_id in (select v.id from visit v where v.%s)', my_chats);
  sides constant text := format('conversation_id in (select id from conversation where (%s) and buyer_id <> %s)', my_chat, me);
begin
  for t in select * from (values
    ('offer',                format('status <> ''draft'' or published_at is not null or %s', my_offer),
                             format('(%s) and (organisation_id is null or organisation_id = %s)', my_offer, office)),
    ('offer_check',          my_offers, null),
    ('authority',            format('granted_by = %s or %s', me, my_offers), format('granted_by = %s or %s', me, my_offers)),
    ('offer_paper',          my_offers, my_offers),
    ('live_video_check',     my_offers, my_offers),
    ('site_visit',           my_offers, my_offers),
    ('media',                format('(state = ''ready'' and hidden_until is null) or %s', my_offers), my_offers),
    ('project_unit_type',    format('offer_id in (select id from offer where status not in (''draft'', ''checking'') or %s)', my_offer), my_offers),
    ('project_progress',     format('offer_id in (select id from offer where status not in (''draft'', ''checking'') or %s)', my_offer), my_offers),
    ('project_registration', format('offer_id in (select id from offer where status not in (''draft'', ''checking'') or %s)', my_offer), my_offers),
    ('visit',                my_chats, my_chats),
    ('visit_share',          my_visits, my_visits),
    ('call_record',          format('%s or live_video_check_id in (select id from live_video_check)', my_calls),
                             format('%s or live_video_check_id in (select id from live_video_check)', my_calls)),
    ('lead',                 sides, sides),
    ('lead_note',            sides, sides),
    -- The registration of an office stays with the office when the person who sent it leaves.
    ('verification',         format('case when organisation_id is null then account_id = %s else organisation_id = %s end', me, office),
                             format('account_id = %s and (organisation_id is null or organisation_id = %s)', me, office))
  ) as x(name, own_read, own_write)
  loop
    execute format('alter policy own_read on %I using (%s)', t.name, t.own_read);
    if t.own_write is not null then
      execute format('alter policy own_insert on %I with check (%s)', t.name, t.own_write);
      execute format('alter policy own_update on %I using (%s) with check (%s)', t.name, t.own_write, t.own_write);
      execute format('alter policy own_delete on %I using (%s)', t.name, t.own_write);
    end if;
  end loop;

  execute format('alter policy members_read on conversation using (%s or staff_may_open(''conversation'', id))', my_chat);
  execute format('alter policy members_update on conversation using (%s) with check (%s)', my_chat, my_chat);
  execute format('alter policy members_send on message with check (sender_id = %s and %s)', me, my_chats);
end $$;
