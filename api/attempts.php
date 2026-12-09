<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/Attempts.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') json_response(false, null, 'Method not allowed', 405);
$body = request_json();
require_fields($body, ['player_id', 'attempt_number', 'outcome', 'actual_ms', 'contact_count']);
$player = (int)$body['player_id'];
$attempt = (int)$body['attempt_number'];
if ($attempt < 1 || $attempt > MAX_ATTEMPTS) json_response(false, null, 'Only two attempts are allowed.', 422);
$outcome = strtoupper((string)$body['outcome']);
if (!in_array($outcome, ['COMPLETED', 'TIMED_OUT', 'ABORTED'], true)) json_response(false, null, 'Invalid attempt outcome.', 422);
$actual = min(max(0, (int)$body['actual_ms']), TIME_LIMIT_MS);
$contacts = max(0, (int)$body['contact_count']);

$db = Database::connection();
try {
    $db->beginTransaction();
    if (!lock_attempt_player($db, $player)) {
        $db->rollBack();
        json_response(false, null, 'Player was not found.', 404);
    }
    $check = $db->prepare('SELECT g.id, g.outcome, g.actual_ms, g.contact_count, g.adjusted_ms,
        g.qualification_code, h.game_session_id AS hardware_id
        FROM game_sessions g LEFT JOIN hardware_results h ON h.game_session_id = g.id
        WHERE g.player_id = ? AND g.attempt_number = ?');
    $check->execute([$player, $attempt]);
    $prior = $check->fetch();
    if ($prior) {
        $db->commit();
        if ($prior['hardware_id'] !== null || $prior['outcome'] !== $outcome ||
            (int)$prior['actual_ms'] !== $actual || (int)$prior['contact_count'] !== $contacts) {
            json_response(false, null, 'This attempt is already recorded.', 409);
        }
        json_response(true, ['id' => (int)$prior['id'], 'adjusted_ms' => (int)$prior['adjusted_ms'],
            'qualification' => $prior['qualification_code']]);
    }
    if (next_attempt_number($db, $player) !== $attempt) {
        $db->rollBack();
        json_response(false, null, 'This attempt is unavailable.', 409);
    }
    $result = insert_attempt($db, $player, $attempt, $outcome, $actual, $contacts, $contacts * CONTACT_PENALTY_MS);
    $db->commit();
    json_response(true, $result);
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    json_response(false, null, 'Could not save attempt.', 500);
}
