-- ASSISTEN PLENGER — Phase 4 Live Stream Alerts & Widgets (BotRix Reference)
-- Tokenized OBS Browser Sources with encrypted token storage & rotation.

CREATE TABLE IF NOT EXISTS stream_overlay_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL UNIQUE,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  token_ciphertext TEXT NOT NULL,
  rotated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_overlay_tokens_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_alert_configs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  event_type ENUM('subscription', 'super_chat', 'tip', 'member', 'gifted_member', 'jewels', 'follow') NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  style VARCHAR(32) NOT NULL DEFAULT 'compact',
  duration_ms INT UNSIGNED NOT NULL DEFAULT 5000,
  template_text VARCHAR(255) NOT NULL DEFAULT '{actor} baru saja mengirim {event}!',
  settings_json JSON NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stream_alert_event (stream_profile_id, event_type),
  CONSTRAINT fk_alert_configs_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_alert_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  event_type ENUM('subscription', 'super_chat', 'tip', 'member', 'gifted_member', 'jewels', 'follow') NOT NULL,
  actor_name VARCHAR(120) NOT NULL,
  amount_display VARCHAR(64) NULL,
  message VARCHAR(500) NULL,
  is_test TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('queued', 'played', 'skipped') NOT NULL DEFAULT 'played',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_alert_events_profile_created (stream_profile_id, created_at),
  CONSTRAINT fk_alert_events_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_widget_configs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  widget_type ENUM('activity_feed', 'chat_overlay', 'donation_goal', 'emote_combo', 'end_credits', 'cloud_tts') NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  settings_json JSON NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stream_widget_type (stream_profile_id, widget_type),
  CONSTRAINT fk_widget_configs_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
