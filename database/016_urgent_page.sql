-- Urgent complaints ----------------------------------------------------------

alter table complaint add column paged_at timestamptz;
comment on column complaint.paged_at is 'When the person on call heard of an urgent report.';
