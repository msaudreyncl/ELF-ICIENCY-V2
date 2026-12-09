<?php
declare(strict_types=1);

const DB_HOST = '127.0.0.1';
const DB_NAME = 'elficiency_db';
const DB_USER = 'root';
const DB_PASS = '';
const MAX_ATTEMPTS = 2;
const TIME_LIMIT_MS = 90000;
const CONTACT_PENALTY_MS = 5000;
const CONTINUOUS_PENALTY_INTERVAL_MS = 2000;
const COUNTDOWN_SECONDS = 3;

function prize_qualification(int $adjustedMs, string $outcome): string {
    return $outcome === 'COMPLETED' ? 'PRIZE_ELIGIBLE' : 'PARTICIPATION_PRIZE';
}

function json_response(bool $ok, mixed $data = null, ?string $error = null, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => $ok, 'data' => $data, 'error' => $error], JSON_UNESCAPED_UNICODE);
    exit;
}

function request_json(): array {
    $raw = file_get_contents('php://input') ?: '{}';
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function require_fields(array $data, array $fields): void {
    foreach ($fields as $field) if (!isset($data[$field]) || trim((string)$data[$field]) === '') json_response(false, null, "Missing field: {$field}", 422);
}
