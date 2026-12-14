-- ASSISTEN PLENGER — Phase 3 Live Stream Panel Foundation (BotRix Reference)
-- Strictly separated from Discord guild tables (user/streamer-scoped).

CREATE TABLE IF NOT EXISTS stream_profiles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  active_platform ENUM('youtube', 'twitch', 'kick', 'tiktok') NOT NULL DEFAULT 'youtube',
  broadcast_language VARCHAR(16) NOT NULL DEFAULT 'id',
  channel_handle VARCHAR(120) NULL,
  channel_id VARCHAR(120) NULL,
  donation_link VARCHAR(500) NULL,
  is_live TINYINT(1) NOT NULL DEFAULT 0,
  live_title VARCHAR(255) NULL,
  live_category VARCHAR(120) NULL,
  live_started_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_stream_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_moderation_configs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL UNIQUE,
  caps_enabled TINYINT(1) NOT NULL DEFAULT 0,
  caps_config_json JSON NULL,
  links_enabled TINYINT(1) NOT NULL DEFAULT 0,
  links_config_json JSON NULL,
  emotes_enabled TINYINT(1) NOT NULL DEFAULT 0,
  emotes_config_json JSON NULL,
  symbols_enabled TINYINT(1) NOT NULL DEFAULT 0,
  symbols_config_json JSON NULL,
  bad_words_enabled TINYINT(1) NOT NULL DEFAULT 0,
  bad_words_config_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_stream_mod_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_commands (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  `trigger` VARCHAR(64) NOT NULL,
  response VARCHAR(500) NOT NULL,
  permission_level ENUM('everyone', 'member', 'vip', 'moderator', 'broadcaster') NOT NULL DEFAULT 'everyone',
  cooldown_seconds INT UNSIGNED NOT NULL DEFAULT 10,
  only_when_live TINYINT(1) NOT NULL DEFAULT 1,
  usage_count INT UNSIGNED NOT NULL DEFAULT 0,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stream_command_trigger (stream_profile_id, `trigger`),
  INDEX idx_stream_commands_profile (stream_profile_id),
  CONSTRAINT fk_stream_commands_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_timers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  message VARCHAR(500) NOT NULL,
  interval_seconds INT UNSIGNED NOT NULL DEFAULT 900,
  min_chat_lines INT UNSIGNED NOT NULL DEFAULT 5,
  only_when_live TINYINT(1) NOT NULL DEFAULT 1,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  last_sent_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_stream_timers_profile (stream_profile_id),
  CONSTRAINT fk_stream_timers_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
