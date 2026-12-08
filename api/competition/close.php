<?php
declare(strict_types=1);
require_once __DIR__ . '/../../src/Database.php';
$db=Database::connection();
$method=$_SERVER['REQUEST_METHOD']??'GET';
if($method==='GET'){
  $row=$db->query('SELECT c.*,p.player_number,p.display_name FROM competition_records c LEFT JOIN players p ON p.id=c.winner_player_id ORDER BY c.id DESC LIMIT 1')->fetch();
  json_response(true,$row?:['status'=>'OPEN']);
}
if($method!=='POST')json_response(false,null,'Method not allowed',405);
$db->beginTransaction();
try{
  $existing=$db->query('SELECT c.*,p.player_number,p.display_name FROM competition_records c LEFT JOIN players p ON p.id=c.winner_player_id WHERE c.status="CLOSED" ORDER BY c.id DESC LIMIT 1 FOR UPDATE')->fetch();
  if($existing){$db->commit();json_response(true,$existing);}
  $bestAttempt=' AND NOT EXISTS (SELECT 1 FROM game_sessions better WHERE better.player_id=s.player_id AND better.outcome="COMPLETED" AND (better.adjusted_ms<s.adjusted_ms OR (better.adjusted_ms=s.adjusted_ms AND better.contact_count<s.contact_count) OR (better.adjusted_ms=s.adjusted_ms AND better.contact_count=s.contact_count AND better.id<s.id)))';
  $winner=$db->query('SELECT p.id,p.player_number,p.display_name,s.adjusted_ms best_ms,s.contact_count FROM players p JOIN game_sessions s ON s.player_id=p.id WHERE p.status="FINALIZED" AND s.outcome="COMPLETED"'.$bestAttempt.' ORDER BY s.adjusted_ms ASC,s.contact_count ASC,p.created_at ASC LIMIT 1')->fetch();
  if(!$winner){$db->rollBack();json_response(false,null,'No completed finalized player is available to become Grand Champion.',422);}
  $stmt=$db->prepare('INSERT INTO competition_records(status,winner_player_id,winner_best_ms,winner_contacts,closed_at) VALUES("CLOSED",?,?,?,NOW())');
  $stmt->execute([(int)$winner['id'],(int)$winner['best_ms'],(int)$winner['contact_count']]);
  $competitionId=(int)$db->lastInsertId();
  $ranking=$db->query('SELECT p.id,s.adjusted_ms best_ms,s.contact_count FROM players p JOIN game_sessions s ON s.player_id=p.id WHERE p.status="FINALIZED" AND s.outcome="COMPLETED"'.$bestAttempt.' ORDER BY s.adjusted_ms ASC,s.contact_count ASC,p.created_at ASC');
  $rankStmt=$db->prepare('INSERT INTO competition_rankings(competition_id,rank_position,player_id,best_ms,contact_count) VALUES(?,?,?,?,?)');$rank=1;
  foreach($ranking as $row){$rankStmt->execute([$competitionId,$rank++,(int)$row['id'],(int)$row['best_ms'],(int)$row['contact_count']]);}
  $winner['status']='CLOSED';$winner['closed_at']=date('Y-m-d H:i:s');$winner['winner_best_ms']=(int)$winner['best_ms'];$winner['winner_contacts']=(int)$winner['contact_count'];$db->commit();json_response(true,$winner);
}catch(Throwable $e){if($db->inTransaction())$db->rollBack();json_response(false,null,'Could not close competition.',500);}
