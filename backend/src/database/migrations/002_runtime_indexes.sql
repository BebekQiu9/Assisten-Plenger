-- ASSISTEN PLENGER — Phase 6 Production Composite Indexes
-- Optimizes periodic scheduler & notification poller queries under load.

ALTER TABLE timers
  ADD INDEX idx_timers_enabled_last_sent (enabled, last_sent_at);

ALTER TABLE notification_subscriptions
  ADD INDEX idx_notif_sub_enabled_checked (enabled, last_checked_at);

ALTER TABLE notification_deliveries
  ADD INDEX idx_notif_deliv_status_created (status, created_at);
