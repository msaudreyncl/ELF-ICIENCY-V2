<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/Database.php';
$db=Database::connection();
$sql = 'SELECT p.player_number, p.display_name, s.adjusted_ms AS best_ms, s.contact_count
    FROM players p JOIN game_sessions s ON s.player_id = p.id
    WHERE p.status = "FINALIZED" AND s.outcome = "COMPLETED"
    AND NOT EXISTS (
        SELECT 1 FROM game_sessions better
        WHERE better.player_id = s.player_id AND better.outcome = "COMPLETED"
        AND (better.adjusted_ms, better.contact_count, better.attempt_number)
            < (s.adjusted_ms, s.contact_count, s.attempt_number)
    )
    ORDER BY best_ms ASC, s.contact_count ASC, p.created_at ASC, p.id ASC';
json_response(true,$db->query($sql)->fetchAll());
