<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/Database.php';
$db = Database::connection();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'POST') {
    $body = request_json(); require_fields($body, ['display_name']);
    do {
        $number = 'DSP-'.random_int(10000, 99999);
        $exists = $db->prepare('SELECT COUNT(*) FROM players WHERE player_number = ?');
        $exists->execute([$number]);
    } while ((int)$exists->fetchColumn() > 0);
    $stmt = $db->prepare('INSERT INTO players (player_number, display_name, status) VALUES (?, ?, "IN_PROGRESS")'); $stmt->execute([$number, trim($body['display_name'])]);
    json_response(true, ['id'=>(int)$db->lastInsertId(), 'number'=>$number, 'display_name'=>trim($body['display_name'])]);
}
if ($method === 'PUT') {
    $body = request_json(); require_fields($body, ['id','full_name','program','year_section','gcash_number','gcash_account_name']);
    if (empty($body['consent'])) json_response(false, null, 'Privacy consent is required.', 422);
    $player = filter_var($body['id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($player === false) json_response(false, null, 'Invalid player ID.', 422);
    $stmt = $db->prepare('UPDATE players p
        SET full_name=?, program=?, year_section=?, gcash_number=?, gcash_account_name=?, consent_at=NOW(), status="FINALIZED"
        WHERE p.id=? AND EXISTS (SELECT 1 FROM game_sessions s WHERE s.player_id=p.id)');
    $stmt->execute([$body['full_name'], $body['program'], $body['year_section'], $body['gcash_number'], $body['gcash_account_name'], $player]);
    if ($stmt->rowCount() === 0) {
        $check = $db->prepare('SELECT status FROM players WHERE id=?');
        $check->execute([$player]);
        $status = $check->fetchColumn();
        if ($status === false) json_response(false, null, 'Player was not found.', 404);
        if ($status !== 'FINALIZED') json_response(false, null, 'Save a gameplay attempt before finalizing player details.', 409);
    }
    json_response(true, ['id' => $player]);
}
if ($method === 'GET') json_response(true, $db->query('SELECT id, player_number, display_name, status, created_at FROM players ORDER BY created_at DESC')->fetchAll());
json_response(false, null, 'Method not allowed', 405);
