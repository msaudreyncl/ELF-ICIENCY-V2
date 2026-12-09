-- Add technical-void auditing to an existing installation.
USE elficiency_db;

CREATE TABLE IF NOT EXISTS hardware_attempt_voids (
  attempt_code VARCHAR(39) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  replacement_code VARCHAR(39) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  player_id INT UNSIGNED NOT NULL,
  attempt_number TINYINT UNSIGNED NOT NULL,
  reason ENUM('ESP32_RESET','EXECUTION_NOT_FOUND') NOT NULL,
  original_boot_id CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NULL,
  observed_boot_id CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  last_state ENUM('PREPARED','COUNTDOWN','PLAYING') NULL,
  confirmed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_hardware_void_player FOREIGN KEY (player_id) REFERENCES players(id)
) ENGINE=InnoDB;
