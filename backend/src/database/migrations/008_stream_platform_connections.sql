-- ASSISTEN PLENGER — Sprint 3 YouTube OAuth 2.0 Platform Connections
-- Stores AES-256-GCM encrypted OAuth tokens per streamer profile & platform.

CREATE TABLE IF NOT EXISTS stream_platform_connections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stream_profile_id BIGINT UNSIGNED NOT NULL,
  platform ENUM('youtube', 'twitch', 'tiktok', 'kick') NOT NULL,
  access_token_encrypted TEXT NOT NULL,
  refresh_token_encrypted TEXT NULL,
  token_expires_at TIMESTAMP NULL,
  external_channel_id VARCHAR(128) NULL,
  external_channel_title VARCHAR(200) NULL,
  scopes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stream_platform_conn (stream_profile_id, platform),
  CONSTRAINT fk_stream_platform_conn_profile FOREIGN KEY (stream_profile_id) REFERENCES stream_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
