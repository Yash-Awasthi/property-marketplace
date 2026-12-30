select expect('a video of an advert always has a state', exists (
  select 1 from pg_constraint where conname = 'a_video_has_a_state'));
