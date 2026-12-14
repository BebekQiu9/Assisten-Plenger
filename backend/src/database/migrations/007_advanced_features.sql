-- ASSISTEN PLENGER — Phase 5 Advanced Features (Tickets, Forms, Stream Loyalty & Mini-Games)
-- Strictly separated scopes: Discord (server_id) vs Live Stream (stream_profile_id).

CREATE TABLE IF NOT EXISTS discord_tickets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL,
  ticket_number INT UNSIGNED NOT NULL,
  title VARCHAR(150) NOT NULL,
  opener_discord_id VARCHAR(32) NOT NULL,
  opener_username VARCHAR(120) NOT NULL,
  channel_id VARCHAR(32) NULL,
  status ENUM('open', 'closed') NOT NULL DEFAULT 'open',
  assigned_staff_username VARCHAR(120) NULL,
  transcript_text TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at TIMESTAMP NULL,
  UNIQUE KEY uq_discord_ticket_num (server_id, ticket_number),
  INDEX idx_discord_tickets_server_status (server_id, status),
  CONSTRAINT fk_discord_tickets_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS discord_forms (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  server_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(150) NOT NULL,
  description VARCHAR(500) NULL,
  destination_channel_id VARCHAR(32) NULL,
  questions_json JSON NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_discord_forms_server (server_id),
  CONSTRAINT fk_discord_forms_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS discord_form_submissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  form_id BIGINT UNSIGNED NOT NULL,
  server_id BIGINT UNSIGNED NOT NULL,
  submitter_name VARCHAR(120) NOT NULL,
  answers_json JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_form_sub_form (form_id),
  CONSTRAINT fk_form_sub_form FOREIGN KEY (form_id) REFERENCES discord_forms(id) ON DELETE CASCADE,
  CONSTRAINT fk_form_sub_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_loyalty_configs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL UNIQUE,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  currency_name VARCHAR(64) NOT NULL DEFAULT 'PlengerCoins',
  points_per_minute INT UNSIGNED NOT NULL DEFAULT 10,
  points_per_chat INT UNSIGNED NOT NULL DEFAULT 5,
  sub_multiplier INT UNSIGNED NOT NULL DEFAULT 2,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_stream_loyalty_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_loyalty_balances (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  viewer_name VARCHAR(120) NOT NULL,
  points INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stream_loyalty_viewer (stream_profile_id, viewer_name),
  INDEX idx_stream_loyalty_points (stream_profile_id, points),
  CONSTRAINT fk_stream_balance_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stream_minigame_configs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  game_key ENUM('roulette', 'duel', 'slots', 'heist') NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  min_bet INT UNSIGNED NOT NULL DEFAULT 10,
  max_bet INT UNSIGNED NOT NULL DEFAULT 1000,
  cooldown_seconds INT UNSIGNED NOT NULL DEFAULT 30,
  win_chance_percent INT UNSIGNED NOT NULL DEFAULT 45,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stream_minigame (stream_profile_id, game_key),
  CONSTRAINT fk_stream_minigame_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
