-- A pause by staff stays on the offer whatever its seller does with it, until staff lift it.
alter table offer add column staff_hold text;
update offer set staff_hold = closed_reason where status = 'paused' and closed_reason like 'staff:%';

-- The project a seller names for a property that others share too. It counts when their right is proved, so it
-- is only a claim: the project may since have been merged, and is looked up again then.
alter table offer add column claimed_project_id uuid;

-- The registration number sent with a project paper. The shared property takes it when a reviewer passes the paper.
alter table authority add column reference text check (length(reference) <= 60);

-- A check cancelled because the pin moved had kept its end date, and still counted as passed.
update site_visit set expires_at = least(expires_at, cancelled_at) where result = 'passed' and cancelled_at is not null;
update live_video_check set expires_at = least(expires_at, cancelled_at) where result = 'passed' and cancelled_at is not null;
