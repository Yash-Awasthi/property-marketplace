-- A confirmed report about a chat message counts against its sender, as one about a listing or a picture does.

-- The person behind what a report names, or null when it names no one person, such as a property with several sellers.
create function person_behind(subject uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select id from account where id = subject),
    (select seller_id from offer where id = subject),
    (select o.seller_id from media m join offer o on o.id = m.offer_id where m.id = subject),
    (select sender_id from message where id = subject))
$$;
revoke execute on function person_behind(uuid) from public;
grant execute on function person_behind(uuid) to marketplace_app, marketplace_worker;

create or replace function about_seller(subject uuid, who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(person_behind(subject) = who, false)
$$;
