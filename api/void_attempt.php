<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/Attempts.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') json_response(false, null, 'Method not allowed', 405);
$body = request_json();
$player = $body['player_id'] ?? null;
$number = $body['attempt_number'] ?? null;
$code = $body['attempt'] ?? null;
$replacement = $body['replacement'] ?? null;
$originalBoot = $body['original_boot_id'] ?? null;
$observedBoot = $body['observed_boot_id'] ?? null;
$lastState = $body['last_state'] ?? null;
if (($body['confirmed'] ?? null) !== true ||
    !is_int($player) || $player < 1 || !is_int($number) || $number < 1 || $number > MAX_ATTEMPTS ||
    !is_string($code) || !preg_match('/\A[A-Za-z0-9_-]{1,39}\z/', $code) ||
    !is_string($replacement) || !preg_match('/\A[A-Za-z0-9_-]{1,39}\z/', $replacement) || $replacement === $code ||
    !is_string($observedBoot) || !preg_match('/\A[0-9a-f]{8}\z/', $observedBoot) ||
    ($originalBoot !== null && (!is_string($originalBoot) || !preg_match('/\A[0-9a-f]{8}\z/', $originalBoot))) ||
    !in_array($lastState, [null, 'PREPARED', 'COUNTDOWN', 'PLAYING'], true)) {
    json_response(false, null, 'Invalid technical void confirmation.', 422);
}
$reason = $originalBoot !== null && $originalBoot !== $observedBoot ? 'ESP32_RESET' : 'EXECUTION_NOT_FOUND';

$db = Database::connection();
try {
    $db->beginTransaction();
    if (!lock_attempt_player($db, $player)) {
        $db->rollBack();
        json_response(false, null, 'Player was not found.', 404);
    }
    $existing = $db->prepare('SELECT player_id, attempt_number, replacement_code
        FROM hardware_attempt_voids WHERE attempt_code = ?');
    $existing->execute([$code]);
    $prior = $existing->fetch();
    if ($prior) {
        if ((int)$prior['player_id'] !== $player || (int)$prior['attempt_number'] !== $number ||
            $prior['replacement_code'] !== $replacement) {
            $db->rollBack();
            json_response(false, null, 'This execution already has a different technical void.', 409);
        }
    } else {
        $recorded = $db->prepare('SELECT 1 FROM hardware_results WHERE attempt_code IN (?, ?)');
        $recorded->execute([$code, $replacement]);
        if ($recorded->fetchColumn()) {
            $db->rollBack();
            json_response(false, null, 'A saved execution cannot be technically voided or reused.', 409);
        }
        $check = $db->prepare('SELECT status FROM players WHERE id = ?');
        $check->execute([$player]);
        if ($check->fetchColumn() !== 'IN_PROGRESS' || next_attempt_number($db, $player) !== $number) {
            $db->rollBack();
            json_response(false, null, 'This official attempt is no longer available to replay.', 409);
        }
        $insert = $db->prepare('INSERT INTO hardware_attempt_voids
            (attempt_code, replacement_code, player_id, attempt_number, reason, original_boot_id, observed_boot_id, last_state)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        $insert->execute([$code, $replacement, $player, $number, $reason, $originalBoot, $observedBoot, $lastState]);
    }
    $db->commit();
    json_response(true, ['replacement' => $replacement]);
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    error_log('void_attempt.php: ' . $e->getMessage());
    json_response(false, null, 'Could not record the technical void.', 500);
}
