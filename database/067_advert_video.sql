-- A short video in the advert of a business. It is made smaller by the worker, and the reviewer sees it before anybody else.

alter table campaign add column video_id uuid unique;
alter table campaign add column video_state text check (video_state in ('checking', 'ready', 'refused'));
alter table campaign add column video_reason text;
alter table campaign add column video_at timestamptz;
alter table campaign add constraint a_video_has_a_state check (
  (video_id is null) = (video_state is null) and (video_id is null or business_id is not null) and (video_reason is null or video_state = 'refused'));
comment on column campaign.video_id is 'Names the folder of its files: small.mp4 and poster.webp.';
