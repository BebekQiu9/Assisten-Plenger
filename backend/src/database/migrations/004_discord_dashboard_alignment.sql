-- ASSISTEN PLENGER — Phase 2 Discord Dashboard Alignment (Dyno Reference)
-- Additive & backwards-compatible with 001–003.

CREATE TABLE IF NOT EXISTS server_settings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL UNIQUE,
  language ENUM('id', 'en') NOT NULL DEFAULT 'id',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Jakarta',
  command_prefix VARCHAR(8) NOT NULL DEFAULT '!',
  bot_nickname VARCHAR(64) NULL,
  manager_role_ids_json JSON NULL,
  updates_channel_id VARCHAR(32) NULL,
  disable_module_warnings TINYINT(1) NOT NULL DEFAULT 0,
  log_retention_days INT UNSIGNED NOT NULL DEFAULT 30,
  default_cooldown_seconds INT UNSIGNED NOT NULL DEFAULT 10,
  allow_role_mentions TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_server_settings_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Migrate any legacy system_settings stored in integrations into server_settings safely
INSERT IGNORE INTO server_settings (
  server_id,
  language,
  timezone,
  log_retention_days,
  default_cooldown_seconds,
  allow_role_mentions
)
SELECT
  i.server_id,
  CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(i.settings_json, '$.language')) = 'en' THEN 'en' ELSE 'id' END,
  COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(i.settings_json, '$.timezone')), 'null'), 'Asia/Jakarta'),
  COALESCE(CAST(JSON_EXTRACT(i.settings_json, '$.logRetentionDays') AS UNSIGNED), 30),
  COALESCE(CAST(JSON_EXTRACT(i.settings_json, '$.defaultCooldownSeconds') AS UNSIGNED), 10),
  CASE WHEN JSON_EXTRACT(i.settings_json, '$.allowRoleMentions') = false THEN 0 ELSE 1 END
FROM integrations i
WHERE i.provider = 'system_settings';

CREATE TABLE IF NOT EXISTS server_modules (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL,
  module_key VARCHAR(48) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_server_modules_key (server_id, module_key),
  INDEX idx_server_modules_server (server_id),
  CONSTRAINT fk_server_modules_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE,
  CONSTRAINT fk_server_modules_actor FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS server_daily_stats (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL,
  stat_date DATE NOT NULL,
  member_count INT UNSIGNED NOT NULL DEFAULT 0,
  online_count INT UNSIGNED NOT NULL DEFAULT 0,
  joins_count INT UNSIGNED NOT NULL DEFAULT 0,
  leaves_count INT UNSIGNED NOT NULL DEFAULT 0,
  messages_count INT UNSIGNED NOT NULL DEFAULT 0,
  active_chatters_count INT UNSIGNED NOT NULL DEFAULT 0,
  automod_actions_count INT UNSIGNED NOT NULL DEFAULT 0,
  mod_actions_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_server_daily_stats_date (server_id, stat_date),
  INDEX idx_server_daily_stats_date (stat_date),
  CONSTRAINT fk_server_daily_stats_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS server_daily_chatters (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL,
  stat_date DATE NOT NULL,
  user_discord_id VARCHAR(32) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_server_daily_chatter (server_id, stat_date, user_discord_id),
  INDEX idx_server_daily_chatters_date (stat_date),
  CONSTRAINT fk_server_daily_chatters_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
