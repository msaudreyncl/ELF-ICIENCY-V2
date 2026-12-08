<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/Database.php';
Database::connection();
json_response(true, ['status'=>'online','time'=>date(DATE_ATOM)]);
