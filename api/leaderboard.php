<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/Database.php';
$db=Database::connection();
$sql='SELECT p.player_number,p.display_name,MIN(s.adjusted_ms) best_ms,MIN(s.contact_count) contact_count FROM players p JOIN game_sessions s ON s.player_id=p.id WHERE p.status="FINALIZED" AND s.outcome="COMPLETED" GROUP BY p.id,p.player_number,p.display_name,p.created_at ORDER BY best_ms ASC,contact_count ASC, p.created_at ASC';
json_response(true,$db->query($sql)->fetchAll());
