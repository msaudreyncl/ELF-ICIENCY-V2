<?php
declare(strict_types=1);
require_once __DIR__ . '/../../src/Database.php';
require_once __DIR__ . '/../../src/Attempts.php';
$db=Database::connection();
if(($_SERVER['REQUEST_METHOD']??'')!=='POST')json_response(false,null,'Method not allowed',405);
$body=request_json();require_fields($body,['player_id','prize_type']);
$player=(int)$body['player_id'];$type=strtoupper((string)$body['prize_type']);$claimed=!empty($body['claimed'])?1:0;
if(!in_array($type,['PRIZE_ELIGIBLE','PARTICIPATION_PRIZE','GRAND_CHAMPION'],true))json_response(false,null,'Invalid prize type.',422);
$db->beginTransaction();try{
  if (!lock_attempt_player($db, $player)) {
    $db->rollBack();
    json_response(false, null, 'Player was not found.', 404);
  }
  if ($claimed) {
    if ($type !== 'GRAND_CHAMPION') {
      $other = $db->prepare('SELECT 1 FROM prize_claims
          WHERE player_id=? AND prize_type IN ("PRIZE_ELIGIBLE", "PARTICIPATION_PRIZE") AND prize_type<>? AND claimed=1');
      $other->execute([$player, $type]);
      if ($other->fetchColumn()) {
        $db->rollBack();
        json_response(false, null, 'This player already claimed a standard prize.', 409);
      }
    }
    $stmt = $db->prepare('INSERT INTO prize_claims (player_id, prize_type, claimed, claimed_at)
        VALUES (?, ?, 1, NOW())
        ON DUPLICATE KEY UPDATE claimed=1, claimed_at=COALESCE(claimed_at, NOW())');
    $stmt->execute([$player, $type]);
  } else {
    $db->prepare('UPDATE prize_claims SET claimed=0, claimed_at=NULL WHERE player_id=? AND prize_type=?')
        ->execute([$player, $type]);
  }
  $db->commit();json_response(true,['claimed'=>(bool)$claimed]);
}catch(Throwable $e){$db->rollBack();json_response(false,null,'Could not save claim status.',500);}
