<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/Attempts.php';

function saved_attempts(PDO $db, int $player): array {
    $query = $db->prepare('SELECT g.attempt_number AS number, g.outcome, g.actual_ms AS raw_ms,
        g.contact_count AS contacts, g.penalty_ms, g.adjusted_ms, g.qualification_code AS qualification,
        h.attempt_code, h.penalties, h.contact_duration_ms
        FROM game_sessions g LEFT JOIN hardware_results h ON h.game_session_id = g.id
        WHERE g.player_id = ? ORDER BY g.attempt_number');
    $query->execute([$player]);
    return $query->fetchAll();
}

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
    $player = filter_input(INPUT_GET, 'player_id', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    $number = filter_input(INPUT_GET, 'attempt_number', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => MAX_ATTEMPTS]]);
    $code = $_GET['attempt'] ?? '';
    if (!$player || !$number || !is_string($code) || ($code !== '' && !preg_match('/\A[A-Za-z0-9_-]{1,39}\z/', $code))) {
        json_response(false, null, 'Invalid player or attempt.', 422);
    }
    $db = Database::connection();
    $query = $db->prepare('SELECT id, status FROM players WHERE id = ?');
    $query->execute([$player]);
    $record = $query->fetch();
    if (!$record) json_response(false, null, 'Player was not found.', 404);
    $attempts = $code === '' ? [] : saved_attempts($db, $player);
    $result = null;
    foreach ($attempts as $saved) {
        if ($saved['attempt_code'] === $code && (int)$saved['number'] === $number) {
            $result = $saved;
            break;
        }
    }
    $available = $record['status'] === 'IN_PROGRESS' && next_attempt_number($db, $player) === $number;
    json_response(true, ['available' => $available, 'result' => $result, 'attempts' => $result ? $attempts : []]);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') json_response(false, null, 'Method not allowed', 405);
$body = request_json();
$code = $body['attempt'] ?? null;
if (!is_string($code) || !preg_match('/\A[A-Za-z0-9_-]{1,39}\z/', $code)) {
    json_response(false, null, 'Invalid hardware attempt code.', 422);
}

$fields = [
    'player_id' => [1, 4294967295],
    'attempt_number' => [1, MAX_ATTEMPTS],
    'elapsed_ms' => [0, TIME_LIMIT_MS],
    'contacts' => [0, TIME_LIMIT_MS],
    'penalties' => [0, TIME_LIMIT_MS],
    'penalty_ms' => [0, TIME_LIMIT_MS * CONTACT_PENALTY_MS],
    'adjusted_ms' => [0, TIME_LIMIT_MS * (1 + CONTACT_PENALTY_MS)],
    'contact_duration_ms' => [0, TIME_LIMIT_MS],
];
if (isset($body['seq'])) $fields['seq'] = [0, 4294967295];
$values = [];
foreach ($fields as $field => [$min, $max]) {
    $value = $body[$field] ?? null;
    if (!is_int($value) || $value < $min || $value > $max) {
        json_response(false, null, "Invalid $field.", 422);
    }
    $values[$field] = $value;
}

$outcomes = ['FINISHED' => 'COMPLETED', 'DNF' => 'TIMED_OUT', 'ABORTED' => 'ABORTED'];
$status = $body['status'] ?? null;
$finishSource = $body['finish_source'] ?? null;
if ($status === 'FINISHED' && $finishSource !== 'SENSOR') {
    json_response(false, null, 'Hardware completion requires the physical FINISH sensor.', 422);
}
if (!is_string($status) || !isset($outcomes[$status])
    || $values['penalties'] < $values['contacts']
    || $values['contact_duration_ms'] > $values['elapsed_ms']
    || $values['penalties'] - $values['contacts'] > intdiv($values['contact_duration_ms'], CONTINUOUS_PENALTY_INTERVAL_MS)
    || (!$values['contacts'] && $values['contact_duration_ms'] !== 0)
    || ($status === 'FINISHED' && $values['elapsed_ms'] >= TIME_LIMIT_MS)
    || ($status !== 'FINISHED' && $finishSource !== null)
    || $values['penalty_ms'] !== $values['penalties'] * CONTACT_PENALTY_MS
    || $values['adjusted_ms'] !== $values['elapsed_ms'] + $values['penalty_ms']
    || ($status === 'DNF' && $values['elapsed_ms'] !== TIME_LIMIT_MS)) {
    json_response(false, null, 'Invalid hardware score.', 422);
}

$db = Database::connection();
try {
    $db->beginTransaction();
    $player = $values['player_id'];
    $attempt = $values['attempt_number'];
    if (!lock_attempt_player($db, $player)) {
        $db->rollBack();
        json_response(false, null, 'Player was not found.', 404);
    }

    $void = $db->prepare('SELECT 1 FROM hardware_attempt_voids WHERE attempt_code = ?');
    $void->execute([$code]);
    if ($void->fetchColumn()) {
        $db->rollBack();
        json_response(false, null, 'This execution was technically voided.', 409);
    }
    $replacement = $db->prepare('SELECT player_id, attempt_number FROM hardware_attempt_voids WHERE replacement_code = ?');
    $replacement->execute([$code]);
    $authorization = $replacement->fetch();
    if ($authorization && ((int)$authorization['player_id'] !== $player || (int)$authorization['attempt_number'] !== $attempt)) {
        $db->rollBack();
        json_response(false, null, 'This replacement belongs to a different official attempt.', 409);
    }

    $lookup = $db->prepare('SELECT g.player_id, g.attempt_number, g.outcome, g.actual_ms, g.contact_count,
        g.penalty_ms, g.adjusted_ms, h.penalties, h.contact_duration_ms
        FROM hardware_results h JOIN game_sessions g ON g.id = h.game_session_id WHERE h.attempt_code = ?');
    $lookup->execute([$code]);
    $existing = $lookup->fetch();
    if ($existing) {
        $expected = [$player, $attempt, $outcomes[$status], $values['elapsed_ms'], $values['contacts'],
            $values['penalty_ms'], $values['adjusted_ms'], $values['penalties'], $values['contact_duration_ms']];
        if (array_map('strval', array_values($existing)) !== array_map('strval', $expected)) {
            $db->rollBack();
            json_response(false, null, 'Hardware attempt code is already assigned to a different result.', 409);
        }
        $attempts = saved_attempts($db, $player);
        $db->commit();
        json_response(true, ['duplicate' => true, 'attempts' => $attempts]);
    }
    $playerStatus = $db->prepare('SELECT status FROM players WHERE id = ?');
    $playerStatus->execute([$player]);
    if ($playerStatus->fetchColumn() !== 'IN_PROGRESS' || next_attempt_number($db, $player) !== $attempt) {
        $db->rollBack();
        json_response(false, null, 'Attempt is unavailable for this player.', 409);
    }

    $result = insert_attempt($db, $player, $attempt, $outcomes[$status], $values['elapsed_ms'], $values['contacts'], $values['penalty_ms']);
    $stmt = $db->prepare('INSERT INTO hardware_results (attempt_code, game_session_id, penalties, contact_duration_ms, device_seq) VALUES (?, ?, ?, ?, ?)');
    $stmt->execute([$code, $result['id'], $values['penalties'], $values['contact_duration_ms'], $values['seq'] ?? null]);
    $attempts = saved_attempts($db, $player);
    $db->commit();
    json_response(true, ['duplicate' => false, 'attempts' => $attempts] + $result);
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    error_log('record_result.php: ' . $e->getMessage());
    json_response(false, null, 'Could not save the hardware result.', 500);
}
