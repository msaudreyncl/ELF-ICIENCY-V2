<?php
declare(strict_types=1);
require_once __DIR__ . '/../config/config.php';

final class Database {
    private static ?PDO $pdo = null;
    public static function connection(): PDO {
        if (self::$pdo) return self::$pdo;
        try {
            self::$pdo = new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
        } catch (Throwable $e) {
            json_response(false, null, 'Database unavailable. Create elficiency_db and import sql/schema.sql.', 503);
        }
        return self::$pdo;
    }
}
