<?php
declare(strict_types=1);
?><!doctype html>
<html lang="en">

<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ELF-iciency Test</title>
  <meta name="description" content="The festive wire-loop arcade challenge.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link
    href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=DM+Mono:wght@500&family=Pixelify+Sans:wght@400;500;600;700&family=Press+Start+2P&family=VT323&display=swap"
    rel="stylesheet">
  <link rel="stylesheet" href="styles.css">
  <link rel="stylesheet" href="enhancements.css">
  <link rel="stylesheet" href="landing.css">
  <link rel="stylesheet" href="register.css">
  <link rel="stylesheet" href="ready.css">
  <link rel="stylesheet" href="play.css?v=<?= filemtime(__DIR__ . '/play.css') ?>">
  <link rel="stylesheet" href="results.css">
  <link rel="stylesheet" href="details.css">
  <link rel="stylesheet" href="leaderboard.css">
  <link rel="stylesheet" href="popups.css">
  <link rel="stylesheet" href="facilitator.css">
</head>

<body>
  <div class="snow" aria-hidden="true"></div>
  <main class="app-shell">
    <header class="topbar">
      <a class="brand" href="#home"><span class="brand-mark">✦</span><span>ELF<span
            class="brand-dash">-</span>iciency</span></a>
      <div class="topbar-actions"><span class="status-pill"><span class="status-dot"></span> <span
            id="boothStatus">BOOTH ONLINE</span></span><button class="icon-button" id="soundToggle"
          aria-label="Toggle sound">♬</button><button class="icon-button" id="facilitatorBtn"
          aria-label="Open facilitator controls">⚙</button></div>
    </header>

    <section id="home" class="screen active-screen">
      <div class="hero-grid">
        <div class="hero-copy">
          <p class="eyebrow"><span class="eyebrow-star">✦</span> NORTH POLE TRAINING PROGRAM</p>
          <h1 class="arcade-title"><img src="assets/images/logo.png" alt="ELF-iciency Test" onerror="this.hidden=true"><span>ELF-iciency<br><em>TEST</em></span></h1>
          <p class="hero-subtitle">Guide the ring. Dodge the wire.<br>Become the fastest elf in the workshop.</p><button
            class="primary-button" id="registerBtn">REGISTER TO PLAY <span>↗</span></button>
          <p class="microcopy"><span>◎</span> 2 attempts per player &nbsp;·&nbsp; 90 second time limit</p>
        </div>
        <div class="hero-art" aria-label="Decorative wire loop illustration">
          <div class="glow-orb"></div>
          <div class="ornament ornament-one">✦</div>
          <div class="ornament ornament-two">✧</div><svg class="wire-art" viewBox="0 0 540 360">
            <path class="wire-shadow" d="M44 249 C82 82 172 70 195 175 S299 312 338 166 S419 51 497 109" />
            <path class="wire-line" d="M44 249 C82 82 172 70 195 175 S299 312 338 166 S419 51 497 109" />
            <circle class="start-dot" cx="44" cy="249" r="9" />
            <circle class="finish-dot" cx="497" cy="109" r="9" /><text x="27" y="287">START</text><text x="466"
              y="82">FINISH</text>
          </svg>
          <div class="ring-illustration"><span></span></div>
          <div class="hero-sticker"><strong>2</strong><span>ATTEMPTS<br>TO WIN</span></div>
        </div>
      </div>
      <div class="home-lower">
        <div class="feature-row">
          <div class="feature"><span class="feature-icon">◷</span>
            <div><strong>LIVE TIMER</strong><small>Every second counts</small></div>
          </div>
          <div class="feature"><span class="feature-icon">♢</span>
            <div><strong>REAL CONTACTS</strong><small>Don't touch the wire</small></div>
          </div>
          <div class="feature"><span class="feature-icon">♛</span>
            <div><strong>WIN A PRIZE</strong><small>Beat the clock</small></div>
          </div>
        </div><button class="leaderboard-link" id="leaderboardBtn">VIEW LEADERBOARD <span>→</span></button>
      </div>
    </section>

    <section id="register" class="screen">
      <div class="center-card narrow-card"><span class="section-kicker">STEP 01 / PLAYER REGISTRATION</span>
        <h2>What should we<br>call you, elf?</h2>
        <p class="muted">Choose a display name. Your full details can be saved after both attempts.</p><label
          class="input-label" for="playerName">YOUR ELF NAME</label><input id="playerName" maxlength="18"
          placeholder="e.g. Holly Jolly" autocomplete="off">
        <div class="form-actions"><button class="ghost-button back-home">BACK</button><button class="primary-button"
            id="savePlayerBtn">LET'S GO <span>↗</span></button></div>
      </div>
    </section>

    <section id="ready" class="screen">
      <div class="center-card ready-card"><span class="section-kicker">PLAYER READY</span>
        <div class="player-badge"><span id="playerNumber">DSP-10000</span></div>
        <h2>Welcome, <span id="playerGreeting">elf</span>.</h2>
        <p class="muted">Your mission: guide the ring from start to finish without touching the wire.</p>
        <div class="attempt-label">ATTEMPT <strong id="attemptNumber">1</strong> OF 2 <span class="attempt-dot"></span>
          <span id="livesRemaining">2 LIVES REMAINING</span></div>
        <div class="ready-instruction"><span class="ready-light"></span>
          <div><strong>RETURN THE RING TO START</strong><small id="startInstruction">Touch START and hold until GO.</small></div>
        </div>
        <label for="gameMode">Game mode</label>
        <select id="gameMode"><option value="hardware">ESP32</option><option value="simulation">Manual</option></select>
        <p class="muted" id="hardwareStatus" role="status"></p>
        <button class="text-button" id="retryHardwareBtn" hidden>VOID AND RETRY ATTEMPT</button>
        <button class="text-button" id="connectHardwareBtn">CONNECT ESP32</button>
        <button class="primary-button wide" id="readyBtn">START</button>
        <button class="text-button back-home" id="cancelReadyBtn">CANCEL</button>
      </div>
    </section>

    <section id="countdown" class="screen">
      <div class="countdown-content"><span class="section-kicker">ATTEMPT <span id="countdownAttempt">1</span> / GET
          SET, <span id="countdownName">ELF</span></span>
        <p id="countdownHardwareStatus" class="muted" role="status" hidden></p>
        <div class="countdown-recovery-actions">
          <button class="text-button" id="countdownReconnectBtn" hidden>RECONNECT ESP32</button>
          <button class="text-button" id="countdownRecoverBtn" hidden>RECOVER ATTEMPT</button>
        </div>
        <div class="countdown-number" id="countdownNumber">3</div>
        <p class="countdown-caption" id="countdownCaption">Keep the ring steady...</p>
        <button class="text-button" id="cancelCountdownBtn" hidden>CANCEL PRE-GO ATTEMPT</button>
      </div>
    </section>

    <section id="active" class="screen">
      <div class="game-header">
        <div><span class="section-kicker">LIVE RUN / <span id="activePlayer">P-001 / PLAYER</span></span>
          <h2>Stay in the lane.</h2>
          <div class="active-attempt">ATTEMPT <strong id="activeAttempt">1</strong> OF 2</div>
        </div><button class="abort-button" id="abortBtn">ABORT RUN</button>
      </div>
      <div class="game-board">
        <div class="timer-panel"><span class="panel-label">TIME ELAPSED</span>
          <div class="timer" id="timer">00:00.0</div>
          <div class="time-bar"><span id="timeBarFill"></span></div>
          <div class="timer-meta"><span>LIMIT <strong>01:30</strong></span><span>MODE <strong id="activeMode">SIMULATION</strong></span>
          </div>
        </div>
        <div class="stats-grid">
          <div class="stat-card"><span class="panel-label">CONTACTS</span><strong id="contacts">0</strong><small id="contactRule">5 sec each</small></div>
          <div class="stat-card"><span class="panel-label">PENALTY</span><strong
              id="penalty">+00:00.0</strong><small id="penaltyRule">added to final time</small></div>
          <div class="stat-card"><span class="panel-label">ADJUSTED TIME</span><strong
              id="adjustedTime">00:00.0</strong><small>official score</small></div>
          <div class="stat-card"><span class="panel-label">REMAINING</span><strong id="remainingTime">01:30.0</strong><small>time left</small></div>
        </div>
      </div>
      <button class="text-button" id="retryManualSaveBtn" hidden>RETRY SAVING RESULT</button>
      <p id="arenaHardwareStatus" class="muted" role="status" hidden></p>
      <button class="text-button" id="reconnectHardwareBtn" hidden>RECONNECT ESP32</button>
      <div class="course-control">
        <div class="course-track">
          <div class="track-line"></div>
          <div class="track-start"></div>
          <div class="track-finish"></div>
          <div class="track-ring" id="trackRing"></div>
        </div>
        <div class="course-copy"><strong>FACILITATOR CONTROLS</strong><span id="courseHint">Record only validated buzzer / LED contacts</span></div>
        <div class="control-buttons"><button id="contactBtn" class="control-button danger">TOUCH WIRE
            <span>⚡</span></button><button id="undoContactBtn" class="control-button undo">UNDO LAST
            <span>↶</span></button><button id="finishBtn" class="control-button success">CROSS FINISH
            <span>↗</span></button></div>
      </div>
    </section>

    <section id="attempt-results" class="screen">
      <div class="results-layout">
        <div class="result-hero"><span class="section-kicker">RUN COMPLETE / <span
              id="resultPlayer">PLAYER</span></span>
          <div class="result-medal">✦</div>
          <h2>Nice work,<br><em>speedy elf.</em></h2>
          <p class="muted" id="attemptResultCopy" role="status">Your first attempt has been recorded. You still have one life
            remaining!</p>
          <button class="text-button" id="resultReconnectBtn" hidden>RECONNECT ESP32</button>
        </div>
        <div class="result-card">
          <div class="result-time"><span>ADJUSTED TIME</span><strong id="resultTime">00:42.0</strong><b
              id="resultTier">PRIZE ELIGIBLE</b></div>
          <div class="result-details">
            <div><span>RAW TIME</span><strong id="resultRaw">00:37.0</strong></div>
            <div><span>CONTACTS</span><strong id="resultContacts">1</strong></div>
            <div><span>PENALTY</span><strong id="resultPenalty">+00:05.0</strong></div>
          </div>
          <div class="life-callout" id="lifeCallout">♥ 1 LIFE REMAINING</div><button class="primary-button wide"
            id="nextAttemptBtn">PLAY SECOND ATTEMPT <span>↗</span></button><button class="text-button"
            id="skipAttemptBtn">SKIP SECOND ATTEMPT</button>
          <button class="primary-button wide" id="continueSummaryBtn" style="display: none">CONTINUE <span>↗</span></button>
        </div>
      </div>
    </section>

    <section id="final-results" class="screen">
      <div class="final-layout">
        <div class="result-hero"><span class="section-kicker">TRAINING COMPLETE / <span
              id="finalPlayer">PLAYER</span></span>
          <div class="result-medal">✦</div>
          <h2>You've completed<br>the <em>ELF-iciency Test!</em></h2>
          <p class="muted">2 OF 2 ATTEMPTS COMPLETED</p>
        </div>
        <div class="final-card">
          <div class="attempt-summary" id="attemptSummary"></div>
          <div class="official-best"><span>BEST ADJUSTED TIME</span><strong id="bestTime">—</strong><b
              id="bestPrize">PRIZE ELIGIBLE</b></div>
          <div class="rank-preview">POTENTIAL LEADERBOARD RANK <strong id="resultRank">#2</strong></div><button
            class="primary-button wide" id="saveDetailsBtn">SAVE MY PLAYER DETAILS <span>↗</span></button>
          <p class="form-note">Complete your information to finalize your leaderboard entry and prize eligibility.</p>
        </div>
      </div>
    </section>

    <section id="details" class="screen">
      <div class="center-card details-card"><span class="section-kicker">FINAL STEP / PLAYER INFORMATION</span>
        <h2>Make it<br><em>official.</em></h2>
        <p class="muted">Save your details to secure your place on the leaderboard and allow us to contact you if you
          win.</p>
        <div class="identity-strip"><span>PLAYER NUMBER <strong id="detailsNumber">DSP-10000</strong></span><span>DISPLAY
            NAME <strong id="detailsDisplayName">PLAYER</strong></span></div>
        <div class="details-form"><label>FULL NAME<input id="fullName"
              placeholder="Your full name"></label><label>PROGRAM<input id="program"
              placeholder="e.g. BS Information Technology"></label><label>YEAR AND SECTION<input id="yearSection"
              placeholder="e.g. 2-4"></label><label>GCASH NUMBER<input id="gcashNumber" placeholder="09XX XXX XXXX"
              inputmode="tel"></label><label>GCASH ACCOUNT NAME<input id="gcashName"
              placeholder="Account holder name"></label></div><label class="consent"><input type="checkbox"
            id="consent"> <span>I agree to the collection of my information for competition records and prize
            distribution.</span></label><button class="primary-button wide" id="finalizeBtn">FINALIZE PLAYER RECORD
          <span>↗</span></button>
      </div>
    </section>

    <section id="leaderboard" class="screen">
      <div class="board-header">
        <div><span class="section-kicker">WORKSHOP RECORDS / OFFICIAL</span>
          <h2>Hall of Elves</h2>
          <p class="muted">Who will become the fastest elf?</p>
        </div><button class="ghost-button back-home">BACK HOME</button>
      </div>
      <div class="podium" id="podium"></div>
      <div class="leaderboard-table" id="leaderboardTable"></div>
      <p class="board-note"><span>◎</span> Best adjusted time wins. Contacts add 5 seconds. Personal information is
        private.</p><div class="competition-controls"><button class="primary-button" id="closeCompetitionBtn">CLOSE COMPETITION</button><button class="ghost-button" id="reopenCompetitionBtn" hidden>REOPEN COMPETITION</button></div>
    </section>

    <section id="facilitator" class="screen">
      <div class="board-header">
        <div><span class="section-kicker">BOOTH CONTROL / DEV TOOLS</span>
          <h2>Facilitator panel</h2>
          <p class="muted">Manage player records and prize claims.</p>
        </div><button class="ghost-button back-home">CLOSE</button>
      </div>
      <div class="facilitator-tabs"><button class="admin-tab active" data-panel="records">PLAYER RECORDS</button><button
          class="admin-tab" data-panel="settings">GAME SETTINGS</button></div>
      <div class="admin-panel" id="records">
        <div class="admin-card wide-admin">
          <div class="admin-heading">
            <div><span class="panel-label">PLAYER RECORDS</span><strong>Participant overview</strong></div><div class="admin-actions"><input id="recordSearch" placeholder="Search records"><select id="claimFilter"><option value="ALL">All claims</option><option value="UNCLAIMED">Unclaimed</option><option value="CLAIMED">Claimed</option></select><button
              class="ghost-button" id="exportBtn">EXPORT RECORDS</button></div>
          </div>
          <div class="admin-table" id="adminTable">
            <div class="admin-row admin-head"><span>PLAYER NUMBER</span><span>FULL NAME</span><span>DISPLAY NAME</span><span>PROGRAM</span><span>YEAR / SECTION</span><span>GCASH NUMBER</span><span>GCASH ACCOUNT</span><span>ATTEMPTS USED</span><span>FIRST RESULT</span><span>SECOND RESULT</span><span>BEST ADJUSTED TIME</span><span>PRIZE LABEL</span><span>PRIZE CLAIMED</span><span>CLAIM DATE / TIME</span></div>
          </div>
        </div>
      </div>
      <div class="admin-panel hidden" id="settings">
        <div class="admin-card wide-admin"><span class="panel-label">GAME CONSTANTS</span><strong>Simulation
            settings</strong>
          <div class="constant"><span>Attempts per player</span><b>2</b></div>
          <div class="constant"><span>Time limit</span><b>90 seconds</b></div>
          <div class="constant"><span>Contact penalty</span><b>5 seconds</b></div>
          <div class="constant"><span>Prize qualification</span><b>Completed: Prize Eligible · Timed out: Participation Prize</b></div>
        </div>
      </div>

    </section>
  </main>
  <div class="toast" id="toast" role="status"></div><div class="champion-modal" id="championModal" hidden><div class="champion-card"><div class="champion-confetti">✦ ✧ ✦ ✧ ✦</div><div class="champion-trophy">🏆</div><h2>CONGRATULATIONS!</h2><strong id="championName"></strong><p>THE ELF-ICIENCY GRAND CHAMPION</p><div class="champion-stats"><span>BEST ADJUSTED TIME <b id="championTime"></b></span><span>WIRE CONTACTS <b id="championContacts"></b></span><span>RANK <b>#1</b></span></div><button class="primary-button" id="closeChampionModal">CONTINUE</button></div></div>
  <script>
  (()=>{
    const header=document.querySelector('.topbar'), home=document.getElementById('home');
    header.innerHTML=`<a class="brand" href="#home">ELF-iciency</a><div class="topbar-actions"><span class="status-pill"><span class="status-dot"></span><span id="boothStatus">BOOTH ONLINE</span></span><button class="icon-button" id="soundToggle" aria-label="Toggle sound"><img class="lp-ico ico-on" src="assets/icons/sound-on.png" alt="" onerror="this.style.visibility='hidden'"><img class="lp-ico ico-off" src="assets/icons/sound-off.png" alt="" onerror="this.style.visibility='hidden'"></button><button class="icon-button" id="facilitatorBtn" aria-label="Open facilitator controls"><img class="lp-ico" src="assets/icons/settings.png" alt="" onerror="this.style.visibility='hidden'"></button></div>`;
    home.innerHTML=`<div class="lp-sparkles" aria-hidden="true"><i style="--x:5%;--y:24%;--s:12px"></i><i style="--x:12%;--y:11%;--s:8px;--c:#8f8cff"></i><i style="--x:3%;--y:46%;--s:8px;--c:#8f8cff"></i><i style="--x:9%;--y:68%;--s:8px;--c:#8f8cff"></i><i style="--x:80%;--y:9%;--s:12px"></i><i style="--x:91%;--y:26%;--s:8px;--c:#8f8cff"></i><i style="--x:96%;--y:47%;--s:8px;--c:#8f8cff"></i><i style="--x:85%;--y:76%;--s:8px;--c:#8f8cff"></i></div><div class="lp-stage"><img class="lp-lights" src="assets/images/christmas-lights.png" alt=""><div class="lp-hero"><img class="lp-wave lp-wave--l" src="assets/images/waveform.png" alt=""><h1 class="lp-logo"><img src="assets/images/logo.png" alt="ELF-iciency Test"></h1><img class="lp-wave lp-wave--r" src="assets/images/waveform.png" alt=""></div><p class="lp-subtitle">THE DSP WIRE-LOOP CHALLENGE</p><div class="lp-main"><div class="lp-scope" aria-label="Decorative wire loop illustration"><div class="lp-scope__screen"><svg viewBox="0 0 860 290" preserveAspectRatio="xMidYMid meet"><defs><filter id="lpGlow"><feGaussianBlur stdDeviation="5" result="b"></feGaussianBlur><feMerge><feMergeNode in="b"></feMergeNode><feMergeNode in="SourceGraphic"></feMergeNode></feMerge></filter><path id="lpWire" d="M100 175 C130 105 165 60 215 60 C290 60 295 230 370 230 C445 230 450 60 525 60 C600 60 605 230 680 230 C710 230 735 205 750 170" fill="none"></path></defs><use href="#lpWire" stroke="#ffd65a" stroke-width="12" opacity=".45" filter="url(#lpGlow)"></use><use href="#lpWire" stroke="#ffd65a" stroke-width="5"></use><rect x="64" y="156" width="40" height="48" fill="#39ef8c"></rect><text x="84" y="236" text-anchor="middle" fill="#39ef8c">START</text><rect x="746" y="148" width="40" height="48" fill="#ff3d57"></rect><text x="766" y="228" text-anchor="middle" fill="#ff3d57">FINISH</text><g><circle r="22" fill="#06151d" stroke="#fff0c2" stroke-width="6"></circle><circle r="8" fill="#0d3440"></circle><animateMotion dur="9s" repeatCount="indefinite" calcMode="spline" keyPoints="0;1;0" keyTimes="0;.5;1" keySplines=".45 0 .55 1;.45 0 .55 1"><mpath href="#lpWire"></mpath></animateMotion></g></svg></div></div><div class="lp-stats"><div class="lp-badge"><img src="assets/images/heart-full.png" alt=""><span><b id="lpAttempts">2</b> ATTEMPTS</span></div><div class="lp-badge"><img src="assets/images/stopwatch.png" alt=""><span><b class="lp-time" id="lpLimit">01:30</b> LIMIT</span></div><div class="lp-badge"><img src="assets/images/gift.png" alt=""><span class="lp-prize">PARTICIPATION<br>PRIZE</span></div></div></div><div class="lp-cta"><span class="lp-chev lp-chev--l"></span><button class="lp-btn lp-btn--primary" id="registerBtn"><span class="lp-dash"></span><img src="assets/images/play.png" alt=""><span>REGISTER TO PLAY</span><span class="lp-dash"></span></button><span class="lp-chev lp-chev--r"></span></div><button class="lp-btn lp-btn--ghost" id="leaderboardBtn"><img src="assets/images/trophy.png" alt=""><span>VIEW LEADERBOARD</span></button></div><img class="lp-village" src="assets/images/christmas-village.png" alt="">`;
    home.querySelectorAll('img[src^="assets/images/"]').forEach(img=>{const n=img.src.split('/').pop();if(['sound-on.png','sound-off.png','settings.png','heart-full.png','stopwatch.png','gift.png','play.png','trophy.png'].includes(n))img.src=`assets/icons/${n}`});
    const finish=home.querySelectorAll('svg text')[1]; if(finish)finish.setAttribute('y','254');
    const l=document.getElementById('lpLimit'); if(l&&typeof LIMIT!=='undefined') l.textContent=formatTime(LIMIT).slice(0,5);
  })();
  </script>
  <script src="dialog.js"></script>
  <script src="elf-serial.js?v=<?= filemtime(__DIR__ . '/elf-serial.js') ?>"></script>
  <script src="app.js?v=<?= filemtime(__DIR__ . '/app.js') ?>"></script>
  <script src="hardware-game.js?v=<?= filemtime(__DIR__ . '/hardware-game.js') ?>"></script>
  <script>
    document.getElementById('soundToggle').onclick=()=>{state.sound=!state.sound;document.getElementById('soundToggle').classList.toggle('is-off',!state.sound);if(state.sound){resumeAudio();if(state.running)startMusic();sfx('click')}else stopMusic()};
  </script>
  <script>(()=>{const b=document.getElementById('closeCompetitionBtn'),reopen=document.getElementById('reopenCompetitionBtn'),m=document.getElementById('championModal'),nameEl=document.getElementById('championName'),timeEl=document.getElementById('championTime'),contactsEl=document.getElementById('championContacts'),closeEl=document.getElementById('closeChampionModal'),setOpen=()=>{b.disabled=false;b.hidden=false;b.textContent='CLOSE COMPETITION';reopen.hidden=true},show=w=>{if(!w||w.status!=='CLOSED')return setOpen();nameEl.textContent=w.display_name||'—';timeEl.textContent=formatTime(w.winner_best_ms);contactsEl.textContent=w.winner_contacts??'—';b.disabled=true;b.hidden=true;reopen.hidden=false};b.onclick=async()=>{if(!confirm('Close the competition and finalize the current Top 1 as Grand Champion?'))return;const r=await api('competition/close.php',{method:'POST'});if(!r.ok)return toast(r.error);show(r.data);m.hidden=false};reopen.onclick=async()=>{if(!confirm('Reopen the competition? Existing participant records, attempts, scores, claims, and rankings will remain unchanged.'))return;const r=await api('competition/reopen.php',{method:'POST'});if(!r.ok)return toast(r.error);setOpen();toast('Competition reopened. Existing records were preserved.')};closeEl.onclick=()=>m.hidden=true;api('competition/close.php').then(r=>{if(r.ok)show(r.data)})})();</script>
  <script>
    (() => {
      const closeButton = document.getElementById('closeCompetitionBtn');
      const reopenButton = document.getElementById('reopenCompetitionBtn');
      const championModal = document.getElementById('championModal');
      const championName = document.getElementById('championName');
      const championTime = document.getElementById('championTime');
      const championContacts = document.getElementById('championContacts');
      if (closeButton) closeButton.onclick = async () => {
        if (!await arcadeConfirm({title:'CLOSE COMPETITION?',message:'Finalize the current Top 1 as the Grand Champion.',okLabel:'CLOSE IT',tone:'danger'})) return;
        const r = await api('competition/close.php',{method:'POST'});
        if (!r.ok) return toast(r.error);
        const winner = r.data;
        championName.textContent = winner.display_name || '—';
        championTime.textContent = formatTime(winner.winner_best_ms);
        championContacts.textContent = winner.winner_contacts ?? '—';
        closeButton.disabled = true;
        closeButton.hidden = true;
        reopenButton.hidden = false;
        championModal.hidden = false;
      };
      if (reopenButton) reopenButton.onclick = async () => {
        if (!await arcadeConfirm({title:'REOPEN COMPETITION?',message:'Existing records, attempts, scores, claims and rankings will stay unchanged.',okLabel:'REOPEN',tone:'info'})) return;
        const r = await api('competition/reopen.php',{method:'POST'});
        if (!r.ok) return toast(r.error);
        closeButton.disabled = false;
        closeButton.hidden = false;
        reopenButton.hidden = true;
        toast('Competition reopened. Existing records were preserved.');
      };
    })();
  </script>
</body>

</html>
