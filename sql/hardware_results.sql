-- Apply to an existing installation without resetting player records.
USE elficiency_db;

CREATE TABLE IF NOT EXISTS hardware_results (
  attempt_code VARCHAR(39) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  game_session_id BIGINT UNSIGNED NOT NULL UNIQUE,
  penalties INT UNSIGNED NOT NULL,
  contact_duration_ms INT UNSIGNED NOT NULL,
  device_seq INT UNSIGNED NULL,
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_hardware_result_session FOREIGN KEY (game_session_id) REFERENCES game_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB;
