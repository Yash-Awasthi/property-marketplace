-- The video check of land is a call between the seller and one reviewer. No other staff open it.
do $$
declare
  me constant text := '(select current_account())';
  office constant text := '(select my_office())';
  my_chat constant text := format(
    'buyer_id = %1$s or (organisation_id is null and seller_id = %1$s) or (organisation_id = %2$s and seller_id = %1$s) or organisation_id = (select office_for(''chat''))', me, office);
  mine constant text := format(
    'conversation_id in (select id from conversation where (%2$s) and %1$s in (buyer_id, seller_id))
      or live_video_check_id in (select l.id from live_video_check l join offer o on o.id = l.offer_id
        where l.reviewer_id = %1$s or o.seller_id = %1$s)', me, my_chat);
begin
  execute format('alter policy own_read on call_record using (%s)', mine);
  execute format('alter policy own_insert on call_record with check (%s)', mine);
  execute format('alter policy own_update on call_record using (%s) with check (%s)', mine, mine);
  execute format('alter policy own_delete on call_record using (%s)', mine);
end $$;
