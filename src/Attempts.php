<?php
declare(strict_types=1);
require_once __DIR__ . '/../config/config.php';

function lock_attempt_player(PDO $db, int $player): bool {
    $stmt = $db->prepare('SELECT id FROM players WHERE id = ? FOR UPDATE');
    $stmt->execute([$player]);
    return $stmt->fetchColumn() !== false;
}

function next_attempt_number(PDO $db, int $player): int {
    $stmt = $db->prepare('SELECT COALESCE(MAX(attempt_number), 0) + 1 FROM game_sessions WHERE player_id = ?');
    $stmt->execute([$player]);
    return (int)$stmt->fetchColumn();
}

function insert_attempt(PDO $db, int $player, int $attempt, string $outcome, int $actual, int $contacts, int $penalty): array {
    $adjusted = $actual + $penalty;
    $qualification = prize_qualification($adjusted, $outcome);
    $stmt = $db->prepare('INSERT INTO game_sessions (player_id, attempt_number, outcome, actual_ms, contact_count, penalty_ms, adjusted_ms, qualification_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$player, $attempt, $outcome, $actual, $contacts, $penalty, $adjusted, $qualification]);
    $id = $db->lastInsertId();

    if ($attempt === MAX_ATTEMPTS) {
        $stmt = $db->prepare("UPDATE players SET status = 'PENDING_INFORMATION' WHERE id = ? AND status = 'IN_PROGRESS'");
        $stmt->execute([$player]);
    }

    return ['id' => (int)$id, 'adjusted_ms' => $adjusted, 'qualification' => $qualification];
}
