<?php
declare(strict_types=1);
require_once __DIR__ . '/../../src/Database.php';
$db=Database::connection();
$sql='SELECT p.id,p.player_number,p.full_name,p.display_name,p.program,p.year_section,p.gcash_number,p.gcash_account_name,
COUNT(s.id) attempts_used,
MAX(CASE WHEN s.attempt_number=1 THEN CONCAT(s.outcome,"|",s.adjusted_ms,"|",s.contact_count) END) first_result,
MAX(CASE WHEN s.attempt_number=2 THEN CONCAT(s.outcome,"|",s.adjusted_ms,"|",s.contact_count) END) second_result,
MIN(CASE WHEN s.outcome="COMPLETED" THEN s.adjusted_ms END) best_ms,
CASE WHEN SUM(CASE WHEN s.outcome="COMPLETED" THEN 1 ELSE 0 END)>0 THEN "Prize Eligible" ELSE "Participation Prize" END prize_label,
CASE WHEN SUM(CASE WHEN s.outcome="COMPLETED" THEN 1 ELSE 0 END)>0 THEN "PRIZE_ELIGIBLE" ELSE "PARTICIPATION_PRIZE" END claim_type,
COALESCE(pc.claimed,0) participation_claimed,pc.claimed_at,
COALESCE(gc.claimed,0) grand_champion_claimed,gc.claimed_at grand_champion_claimed_at
FROM players p LEFT JOIN game_sessions s ON s.player_id=p.id
LEFT JOIN (SELECT player_id,MAX(claimed) claimed,MAX(claimed_at) claimed_at FROM prize_claims WHERE prize_type IN ("PRIZE_ELIGIBLE","PARTICIPATION_PRIZE") GROUP BY player_id) pc ON pc.player_id=p.id
LEFT JOIN prize_claims gc ON gc.player_id=p.id AND gc.prize_type="GRAND_CHAMPION"
GROUP BY p.id,p.player_number,p.full_name,p.display_name,p.program,p.year_section,p.gcash_number,p.gcash_account_name,p.created_at,pc.claimed,pc.claimed_at,gc.claimed,gc.claimed_at
ORDER BY p.created_at DESC';
json_response(true,$db->query($sql)->fetchAll());
