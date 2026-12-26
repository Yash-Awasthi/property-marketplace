-- A review is about the person who met the buyer, also after the listing went to a colleague. Saved with the first
-- answer about the visit. Earlier visits take the seller the chat has now.
alter table visit add column seller_id uuid references account(id);
update visit v set seller_id = c.seller_id from conversation c where c.id = v.conversation_id and v.said_at is not null;
create index visit_seller on visit (seller_id) where seller_id is not null;

create or replace function review_needs_visit() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from visit v join conversation c on c.id = v.conversation_id
    where v.id = new.visit_id and v.status = 'completed'
      and ((new.author_id = c.buyer_id and new.subject_id = coalesce(v.seller_id, c.seller_id))
        or (new.author_id = coalesce(v.seller_id, c.seller_id) and new.subject_id = c.buyer_id))
  ) then
    raise exception 'a review needs a completed visit between these people' using errcode = 'check_violation';
  end if;
  return new;
end $$;
