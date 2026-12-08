<?php
declare(strict_types=1);
require_once __DIR__ . '/../../src/Database.php';
$db=Database::connection();
if(($_SERVER['REQUEST_METHOD']??'')!=='POST')json_response(false,null,'Method not allowed',405);
$body=request_json();require_fields($body,['player_id','prize_type']);
$player=(int)$body['player_id'];$type=strtoupper((string)$body['prize_type']);$claimed=!empty($body['claimed'])?1:0;
if(!in_array($type,['PRIZE_ELIGIBLE','PARTICIPATION_PRIZE','GRAND_CHAMPION'],true))json_response(false,null,'Invalid prize type.',422);
$db->beginTransaction();try{
  $find=$db->prepare('SELECT id FROM prize_claims WHERE player_id=? AND prize_type=? FOR UPDATE');$find->execute([$player,$type]);$id=$find->fetchColumn();
  if($claimed){if($id){$stmt=$db->prepare('UPDATE prize_claims SET claimed=1,claimed_at=COALESCE(claimed_at,NOW()) WHERE id=?');$stmt->execute([$id]);}else{$stmt=$db->prepare('INSERT INTO prize_claims(player_id,prize_type,claimed,claimed_at) VALUES(?,?,1,NOW())');$stmt->execute([$player,$type]);}}
  elseif($id){$db->prepare('UPDATE prize_claims SET claimed=0,claimed_at=NULL WHERE id=?')->execute([$id]);}
  $db->commit();json_response(true,['claimed'=>(bool)$claimed]);
}catch(Throwable $e){$db->rollBack();json_response(false,null,'Could not save claim status.',500);}
