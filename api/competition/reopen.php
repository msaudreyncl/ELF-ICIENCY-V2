<?php
declare(strict_types=1);
require_once __DIR__ . '/../../src/Database.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'POST') !== 'POST') {
    json_response(false, null, 'Method not allowed', 405);
}

$db = Database::connection();
$db->beginTransaction();
try {
    $stmt = $db->query('SELECT id,status FROM competition_records ORDER BY id DESC LIMIT 1 FOR UPDATE');
    $record = $stmt->fetch();
    if (!$record) {
        $db->rollBack();
        json_response(false, null, 'No competition has been closed yet.', 404);
    }
    if ($record['status'] !== 'CLOSED') {
        $db->commit();
        json_response(true, ['status' => 'OPEN']);
    }

    $update = $db->prepare('UPDATE competition_records SET status="OPEN", closed_at=NULL WHERE id=?');
    $update->execute([(int)$record['id']]);
    $db->commit();
    json_response(true, ['status' => 'OPEN', 'competition_id' => (int)$record['id']]);
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    json_response(false, null, 'Could not reopen competition.', 500);
}
