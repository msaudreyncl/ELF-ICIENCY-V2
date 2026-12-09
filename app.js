const screens=['home','register','ready','countdown','active','attempt-results','final-results','details','leaderboard','facilitator'];
const LIMIT=90000,PENALTY=5000,state={player:null,attempt:1,attempts:[],elapsed:0,contacts:0,running:false,timer:null,sound:true,records:[]};
const $=id=>document.getElementById(id),api=async(p,o={})=>{try{return await (await fetch(`api/${p}`,{headers:{'Content-Type':'application/json'},...o})).json()}catch(e){return{ok:false,error:'offline'}}};
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
function showScreen(n){screens.forEach(s=>$(s)?.classList.toggle('active-screen',s===n));window.scrollTo({top:0,behavior:'smooth'});window.rememberBoothProgress?.(n)}
function toast(m){const e=$('toast');e.textContent=m;e.classList.add('show');setTimeout(()=>e.classList.remove('show'),2200)}
function formatTime(ms){if(ms==null||Number.isNaN(Number(ms)))return'—';const v=Math.max(0,Math.round(Number(ms))),m=Math.floor(v/60000),s=Math.floor(v%60000/1000),t=Math.floor(v%1000/100);return`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}.${t}`}
const audio={ctx:null,master:null,music:null,musicTimer:null,lastBeat:-1,duckTimer:null,countdown:null};
function ensureAudio(){if(!state.sound)return null;if(audio.ctx)return audio.ctx;const C=window.AudioContext||window.webkitAudioContext;if(!C)return null;audio.ctx=new C();audio.master=audio.ctx.createGain();audio.master.gain.value=.9;audio.master.connect(audio.ctx.destination);return audio.ctx}
function resumeAudio(){const c=ensureAudio();if(c?.state==='suspended')c.resume();return c}
function envelope(g,when,duration,peak=1){g.gain.cancelScheduledValues(when);g.gain.setValueAtTime(.0001,when);g.gain.exponentialRampToValueAtTime(Math.max(.0001,peak),when+.012);g.gain.exponentialRampToValueAtTime(.0001,when+duration)}
function tone(freq,duration,type='sine',gain=.18,when,destination){const c=resumeAudio();if(!c)return;const t=when??c.currentTime,o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(freq,t);o.connect(g);g.connect(destination||audio.master);envelope(g,t,duration,gain);o.start(t);o.stop(t+duration+.03)}
function noise(duration,gain=.15,when,frequency=1800,destination){const c=resumeAudio();if(!c)return;const t=when??c.currentTime,b=c.createBuffer(1,c.sampleRate*duration,c.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*(1-i/d.length);const s=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();s.buffer=b;f.type='bandpass';f.frequency.value=frequency;f.Q.value=.8;s.connect(f);f.connect(g);g.connect(destination||audio.master);envelope(g,t,duration,gain);s.start(t);s.stop(t+duration+.02)}
function stopCountdownAudio() {
  audio.countdown?.disconnect();
  audio.countdown = null;
}
function duckMusic(){if(!audio.music||!audio.ctx)return;const t=audio.ctx.currentTime;audio.music.gain.cancelScheduledValues(t);audio.music.gain.linearRampToValueAtTime(.16,t+.025);clearTimeout(audio.duckTimer);audio.duckTimer=setTimeout(()=>{if(audio.music&&audio.ctx)audio.music.gain.linearRampToValueAtTime(.42,audio.ctx.currentTime+.28)},380)}
function sfx(kind){const c=resumeAudio();if(!c)return;const t=c.currentTime;if(kind==='click')tone(520,.055,'triangle',.12,t);else if(kind==='ready'){tone(523,.12,'sine',.2,t);tone(659,.16,'sine',.2,t+.1);tone(784,.22,'sine',.22,t+.2)}else if(kind==='countdown'){if(!audio.countdown){audio.countdown=c.createGain();audio.countdown.connect(audio.master)}tone(440,.11,'square',.22,t,audio.countdown);noise(.045,.08,t,1100,audio.countdown)}else if(kind==='go'){tone(523,.1,'square',.25,t);tone(784,.18,'square',.25,t+.08);tone(1047,.3,'triangle',.22,t+.16)}else if(kind==='contact'){noise(.2,.48,t,900);tone(240,.28,'sawtooth',.28,t+.025);tone(120,.2,'square',.2,t+.12);duckMusic()}else if(kind==='finish'){tone(659,.16,'triangle',.26,t);tone(784,.16,'triangle',.26,t+.12);tone(988,.24,'triangle',.3,t+.24);tone(1319,.42,'sine',.25,t+.38)}else if(kind==='timeout'){tone(392,.16,'sawtooth',.22,t);tone(277,.28,'sawtooth',.22,t+.14);tone(185,.4,'triangle',.2,t+.3)}else if(kind==='best'){tone(988,.12,'sine',.2,t);tone(1319,.16,'sine',.2,t+.1);tone(1760,.32,'sine',.18,t+.2)}else if(kind==='rank'){tone(523,.12,'triangle',.25,t);tone(659,.12,'triangle',.25,t+.1);tone(784,.18,'triangle',.25,t+.2);tone(1047,.45,'sine',.24,t+.34)}else if(kind==='saved'){tone(784,.1,'sine',.18,t);tone(1047,.2,'sine',.16,t+.1)} }
function musicStep(){if(!audio.music||!state.running)return;const c=audio.ctx,elapsed=state.elapsed,bpm=elapsed<30000?114:elapsed<60000?128:elapsed<80000?142:158,beatMs=60000/bpm,beat=Math.floor(elapsed/beatMs);if(beat===audio.lastBeat)return;audio.lastBeat=beat;const t=c.currentTime,bar=beat%8,level=elapsed<30000?1:elapsed<60000?1.15:elapsed<80000?1.3:1.45,notes=[261.63,329.63,392,329.63,293.66,349.23,440,349.23];tone(notes[bar]*2,.16,'triangle',.08*level,t,audio.music);tone(notes[bar],.22,'sawtooth',.055*level,t,audio.music);if(beat%2===0)noise(.07,.16*level,t,110);else noise(.045,.09*level,t,2400);if(beat%4===0)tone(1318,.2,'sine',.1*level,t,audio.music);if(elapsed>=60000&&beat%2===0)tone(196,.12,'square',.06*level,t,audio.music);if(elapsed>=80000)tone(1600,.06,'square',.1,t,audio.music)}
function startMusic(){stopMusic();const c=resumeAudio();if(!c)return;audio.music=c.createGain();audio.music.gain.value=.42;audio.music.connect(audio.master);audio.lastBeat=-1;audio.musicTimer=setInterval(musicStep,70);musicStep()}
function stopMusic(){if(audio.musicTimer){clearInterval(audio.musicTimer);audio.musicTimer=null}audio.music=null;audio.lastBeat=-1}
function wireFeedback(message='+5 SECONDS'){const board=document.querySelector('.game-board');if(!board)return;board.classList.remove('wire-hit');void board.offsetWidth;board.classList.add('wire-hit');const e=document.createElement('div');e.className='penalty-float';e.textContent=message;board.append(e);setTimeout(()=>e.remove(),850)}
function setLabels(){const n=state.player?.name?.toUpperCase()||'PLAYER',p=state.player?.number||'DSP-10000';$('attemptNumber').textContent=state.attempt;$('livesRemaining').textContent=`${Math.max(0,3-state.attempt)} ${state.attempt===1?'LIVES':'LIFE'} REMAINING`;$('activeAttempt').textContent=state.attempt;$('activePlayer').textContent=`${p} / ${n}`;$('countdownAttempt').textContent=state.attempt;$('countdownName').textContent=n;$('resultPlayer').textContent=n;$('finalPlayer').textContent=n;$('detailsNumber').textContent=p;$('detailsDisplayName').textContent=state.player?.name||'PLAYER'}
function updateActive(){const penalty=state.hardwarePenalty ?? state.contacts*PENALTY,adj=state.hardwareAdjusted ?? state.elapsed+penalty,left=Math.max(0,LIMIT-state.elapsed);$('timer').textContent=formatTime(state.elapsed);$('remainingTime').textContent=formatTime(left);$('contacts').textContent=state.contacts;$('penalty').textContent=`+${formatTime(penalty)}`;$('penaltyRule').textContent=state.hardwareUnits==null?'added to final time':`${state.hardwareUnits} penalty unit${state.hardwareUnits===1?'':'s'}`;$('adjustedTime').textContent=formatTime(adj);$('timeBarFill').style.width=`${Math.min(100,state.elapsed/LIMIT*100)}%`;document.querySelector('.timer-panel')?.classList.toggle('urgent',left<=30000)}
async function createPlayer(name) {
  const response = await api('players.php', { method: 'POST', body: JSON.stringify({ display_name: name }) });
  if (!response.ok || !response.data?.id) throw new Error(response.error === 'offline' ? 'Could not reach player registration. Try again.' : response.error || 'Could not register player.');
  const player = response.data;
  return { ...player, name: player.display_name, number: String(player.number || player.player_number) };
}
async function registerPlayer() {
  const button = $('savePlayerBtn');
  if (button.disabled) return;
  button.disabled = true;
  try {
    state.player = await createPlayer($('playerName').value.trim() || 'Holly Jolly');
    state.attempt = 1;
    state.attempts = [];
    $('playerNumber').textContent = state.player.number;
    $('playerGreeting').textContent = state.player.name;
    setLabels();
    showScreen('ready');
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}
async function saveManualResult() {
  const attempt = state.manualResult;
  if (!attempt || $('retryManualSaveBtn').disabled) return;
  const button = $('retryManualSaveBtn');
  button.disabled = true;
  const response = await api('attempts.php', {
    method: 'POST',
    body: JSON.stringify({ player_id: state.player.id, attempt_number: attempt.number, outcome: attempt.outcome,
      actual_ms: attempt.raw_ms, contact_count: attempt.contacts }),
  });
  button.disabled = false;
  button.hidden = response.ok;
  if (!response.ok) {
    toast(response.error === 'offline' ? 'Could not save the result. Retry when the database is online.' : response.error);
    return;
  }
  state.attempts.push(attempt);
  state.manualResult = null;
  showAttemptResult(attempt);
}
$('retryManualSaveBtn').onclick = saveManualResult;
function startRun() {
  state.elapsed = state.contacts = 0;
  state.manualStartedAt = performance.now();
  state.running = true;
  setLabels();
  showScreen('active');
  updateActive();
  startMusic();
  state.timer = setInterval(() => {
    state.elapsed = Math.min(LIMIT, Math.round(performance.now() - state.manualStartedAt));
    updateActive();
    if (state.elapsed >= LIMIT) finishRun(false, 'TIMED_OUT');
  }, 50);
}
async function finishRun(done = true, forced) {
  if (!state.running) return;
  state.elapsed = Math.min(LIMIT, Math.round(performance.now() - state.manualStartedAt));
  clearInterval(state.timer);
  state.running = false;
  stopMusic();
  const outcome = state.elapsed >= LIMIT ? 'TIMED_OUT' : forced || (done ? 'COMPLETED' : 'ABORTED');
  sfx(outcome === 'COMPLETED' ? 'finish' : outcome === 'TIMED_OUT' ? 'timeout' : 'click');
  state.manualResult = {
    number: state.attempt, raw_ms: state.elapsed, contacts: state.contacts, outcome,
    penalty_ms: state.contacts * PENALTY, adjusted_ms: state.elapsed + state.contacts * PENALTY,
  };
  window.rememberBoothProgress?.('active');
  updateActive();
  await saveManualResult();
}
function showAttemptResult(attempt, pending = false, offerSummary = false) {
  const first = Number(attempt.number) === 1;
  for (const id of ['lifeCallout', 'nextAttemptBtn', 'skipAttemptBtn']) {
    $(id).style.display = !pending && first ? '' : 'none';
  }
  $('continueSummaryBtn').style.display = !pending && !first && offerSummary ? '' : 'none';
  if (!pending && !first && !offerSummary) return showFinalResults();
  const completed = attempt.outcome === 'COMPLETED';
  $('resultRaw').textContent = formatTime(attempt.raw_ms);
  $('resultTime').textContent = completed ? formatTime(attempt.adjusted_ms) : '—';
  $('resultContacts').textContent = attempt.contacts;
  $('resultPenalty').textContent = `+${formatTime(attempt.penalty_ms)}`;
  $('resultTier').textContent = pending ? 'SAVE PENDING' : completed ? 'PRIZE ELIGIBLE' : 'PARTICIPATION PRIZE';
  $('attemptResultCopy').textContent = pending ? 'Saving the ESP32 result.' : first
    ? 'Your attempt was recorded. You still have one attempt remaining.'
    : 'Both attempts were recorded. Continue to your game summary.';
  showScreen('attempt-results');
}
function showFinalResults(){const best=state.attempts.filter(a=>a.outcome==='COMPLETED').sort((a,b)=>a.adjusted_ms-b.adjusted_ms)[0];$('attemptSummary').innerHTML=state.attempts.map(a=>`<div class="attempt-summary-row"><div><span>ATTEMPT ${String(a.number).padStart(2,'0')}</span><strong>${a.outcome==='COMPLETED'?formatTime(a.adjusted_ms):a.outcome.replace('_',' ')}</strong></div><div><small>${a.contacts} contact${a.contacts===1?'':'s'}</small><b>${a.outcome==='COMPLETED'?'PRIZE ELIGIBLE':'PARTICIPATION PRIZE'}</b></div></div>`).join('');$('bestTime').textContent=best?formatTime(best.adjusted_ms):'—';$('bestPrize').textContent=best?'PRIZE ELIGIBLE':'PARTICIPATION PRIZE';showScreen('final-results')}
function beginCountdown(){resumeAudio();sfx('ready');setLabels();showScreen('countdown');let n=3;$('countdownNumber').textContent=n;sfx('countdown');const id=setInterval(()=>{if(--n===0){clearInterval(id);$('countdownNumber').textContent='GO!';sfx('go');startRun()}else{$('countdownNumber').textContent=n;sfx('countdown')}},1000)}
async function loadLeaderboard(){const r=await api('leaderboard.php'),rows=r.ok&&r.data?r.data:[];$('podium').innerHTML=rows.slice(0,3).map((p,i)=>`<div class="podium-place place-${i+1}"><strong>${esc(p.display_name)}</strong><small>${formatTime(p.best_ms)}</small><b>${String(i+1).padStart(2,'0')}</b></div>`).join('');$('leaderboardTable').innerHTML='<div class="board-row header"><span>RANK</span><span>PLAYER</span><span>BEST TIME</span><span>CONTACTS</span></div>'+rows.slice(3).map((p,i)=>`<div class="board-row"><span>${String(i+4).padStart(2,'0')}</span><span>${esc(p.player_number)} · ${esc(p.display_name)}</span><span>${formatTime(p.best_ms)}</span><span>${esc(p.contact_count)}</span></div>`).join('')}
function resultLabel(v){if(!v)return'—';const[o,ms,c]=String(v).split('|');return o==='COMPLETED'?`${formatTime(ms)} · ${c} contact${c==='1'?'':'s'}`:o.replace('_',' ')}
function renderRecords(){const q=($('recordSearch')?.value||'').toLowerCase(),f=$('claimFilter')?.value||'ALL',rows=state.records.filter(p=>(!q||Object.values(p).join(' ').toLowerCase().includes(q))&&(f==='ALL'||(f==='CLAIMED'?Number(p.participation_claimed):!Number(p.participation_claimed))));$('adminTable').innerHTML='<div class="admin-row admin-head"><span>PLAYER NUMBER</span><span>FULL NAME</span><span>DISPLAY NAME</span><span>PROGRAM</span><span>YEAR / SECTION</span><span>GCASH NUMBER</span><span>GCASH ACCOUNT</span><span>ATTEMPTS USED</span><span>FIRST RESULT</span><span>SECOND RESULT</span><span>BEST ADJUSTED TIME</span><span>PRIZE LABEL</span><span>PRIZE CLAIMED</span><span>CLAIM DATE / TIME</span></div>'+rows.map(p=>`<div class="admin-row"><span>${esc(p.player_number)}</span><span>${esc(p.full_name)}</span><span>${esc(p.display_name)}</span><span>${esc(p.program)}</span><span>${esc(p.year_section)}</span><span>${esc(p.gcash_number)}</span><span>${esc(p.gcash_account_name)}</span><span>${p.attempts_used||0}/2</span><span>${esc(resultLabel(p.first_result))}</span><span>${esc(resultLabel(p.second_result))}</span><span>${formatTime(p.best_ms)}</span><span>${esc(p.prize_label)}</span><span><select class="claim-select" data-id="${p.id}" data-type="${p.claim_type}"><option value="0" ${!Number(p.participation_claimed)?'selected':''}>NO</option><option value="1" ${Number(p.participation_claimed)?'selected':''}>YES</option></select></span><span>${esc(p.claimed_at)}</span></div>`).join('')||'<div class="empty-state">No participant records found.</div>'}
async function loadAdmin(){const r=await api('admin/records.php');state.records=r.ok&&r.data?r.data:[];renderRecords();const g=$('grandChampionPlayer');if(g)g.innerHTML='<option value="">SELECT TOP 1 PLAYER</option>'+state.records.map(p=>`<option value="${p.id}">${esc(p.player_number)} · ${esc(p.display_name)}</option>`).join('')}
async function claim(id,type,claimed){if(!claimed&&!await arcadeConfirm({title:'UNDO CLAIM?',message:'This marks the prize as not claimed again.',okLabel:'UNDO',tone:'warn'}))return loadAdmin();const r=await api('prizes/claim.php',{method:'POST',body:JSON.stringify({player_id:id,prize_type:type,claimed})});if(!r.ok)toast(r.error||'Unable to save claim');await loadAdmin()}
async function finalize() {
  if (!$('consent').checked) return toast('Please accept the privacy consent first');
  const button = $('finalizeBtn');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const details = {
      id: state.player.id, full_name: $('fullName').value, program: $('program').value,
      year_section: $('yearSection').value, gcash_number: $('gcashNumber').value,
      gcash_account_name: $('gcashName').value, consent: true,
    };
    const response = await api('players.php', { method: 'PUT', body: JSON.stringify(details) });
    if (!response.ok || Number(response.data?.id) !== Number(details.id)) {
      return toast(response.error === 'offline' ? 'Could not save player details. Try again.' : response.error || 'Could not save player details.');
    }
    sfx('saved');
    await loadLeaderboard();
    showScreen('leaderboard');
    return true;
  } finally {
    button.disabled = false;
  }
}
$('continueSummaryBtn').onclick = showFinalResults;
$('registerBtn').onclick=()=>showScreen('register');$('savePlayerBtn').onclick=registerPlayer;$('readyBtn').onclick=beginCountdown;$('contactBtn').onclick=()=>{if(!state.running)return;state.contacts++;updateActive();toast('Contact recorded · +5 second penalty')};$('undoContactBtn').onclick=()=>{if(state.running&&state.contacts){state.contacts--;updateActive()}};$('finishBtn').onclick=()=>finishRun(true);$('abortBtn').onclick=()=>finishRun(false);$('nextAttemptBtn').onclick=()=>{state.attempt=2;setLabels();showScreen('ready')};$('skipAttemptBtn').onclick=showFinalResults;$('saveDetailsBtn').onclick=()=>{showScreen('details')};$('finalizeBtn').onclick=finalize;$('leaderboardBtn').onclick=()=>{loadLeaderboard();showScreen('leaderboard')};$('facilitatorBtn').onclick=()=>{loadAdmin();showScreen('facilitator')};$('recordSearch').oninput=renderRecords;$('claimFilter').onchange=renderRecords;document.addEventListener('change',e=>{if(e.target.matches('.claim-select'))claim(e.target.dataset.id,e.target.dataset.type,e.target.value==='1')});document.querySelectorAll('.back-home').forEach(b=>b.onclick=()=>showScreen('home'));document.querySelectorAll('.admin-tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.admin-tab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.admin-panel').forEach(x=>x.classList.add('hidden'));b.classList.add('active');$(b.dataset.panel).classList.remove('hidden')});loadLeaderboard();
$('contactBtn').onclick=()=>{if(!state.running)return;state.contacts++;updateActive();sfx('contact');wireFeedback();toast('Contact recorded · +5 second penalty')};$('soundToggle').onclick=()=>{state.sound=!state.sound;$('soundToggle').textContent=state.sound?'♬':'♩';if(state.sound){resumeAudio();if(state.running)startMusic();sfx('click')}else stopMusic()};$('savePlayerBtn').addEventListener('click',()=>sfx('click'));$('readyBtn').addEventListener('click',()=>sfx('click'));$('finishBtn').addEventListener('click',()=>sfx('click'));$('nextAttemptBtn').addEventListener('click',()=>sfx('click'));$('skipAttemptBtn').addEventListener('click',()=>sfx('click'));$('leaderboardBtn').addEventListener('click',()=>sfx('click'));$('facilitatorBtn').addEventListener('click',()=>sfx('click'));
