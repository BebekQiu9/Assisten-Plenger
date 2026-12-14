-- ASSISTEN PLENGER — Dyno-Style Server Management Tables
-- Discord snowflake IDs strictly use VARCHAR(32).

CREATE TABLE IF NOT EXISTS welcome_configs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL UNIQUE,
  welcome_enabled TINYINT(1) NOT NULL DEFAULT 0,
  welcome_channel_id VARCHAR(32) NULL,
  welcome_message TEXT NULL,
  welcome_use_embed TINYINT(1) NOT NULL DEFAULT 1,
  welcome_embed_color VARCHAR(16) NOT NULL DEFAULT '#10b981',
  auto_role_id VARCHAR(32) NULL,
  goodbye_enabled TINYINT(1) NOT NULL DEFAULT 0,
  goodbye_channel_id VARCHAR(32) NULL,
  goodbye_message TEXT NULL,
  goodbye_use_embed TINYINT(1) NOT NULL DEFAULT 1,
  goodbye_embed_color VARCHAR(16) NOT NULL DEFAULT '#ef4444',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_welcome_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS moderation_cases (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL,
  case_number INT UNSIGNED NOT NULL,
  action ENUM('warn', 'timeout', 'kick', 'ban', 'purge') NOT NULL,
  target_discord_id VARCHAR(32) NULL,
  target_username VARCHAR(120) NULL,
  moderator_discord_id VARCHAR(32) NOT NULL,
  moderator_username VARCHAR(120) NOT NULL,
  reason TEXT NULL,
  duration_seconds INT UNSIGNED NULL,
  channel_id VARCHAR(32) NULL,
  metadata_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mod_case_server_num (server_id, case_number),
  INDEX idx_mod_cases_server_created (server_id, created_at),
  INDEX idx_mod_cases_target (server_id, target_discord_id),
  CONSTRAINT fk_mod_cases_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS server_logging_configs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL UNIQUE,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  log_channel_id VARCHAR(32) NULL,
  log_message_delete TINYINT(1) NOT NULL DEFAULT 1,
  log_message_edit TINYINT(1) NOT NULL DEFAULT 1,
  log_member_join TINYINT(1) NOT NULL DEFAULT 1,
  log_member_leave TINYINT(1) NOT NULL DEFAULT 1,
  log_member_ban TINYINT(1) NOT NULL DEFAULT 1,
  log_member_unban TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_server_logging_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS afk_statuses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL,
  user_discord_id VARCHAR(32) NOT NULL,
  username VARCHAR(120) NOT NULL,
  reason VARCHAR(255) NOT NULL DEFAULT 'AFK',
  set_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_afk_server_user (server_id, user_discord_id),
  INDEX idx_afk_server (server_id),
  CONSTRAINT fk_afk_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
