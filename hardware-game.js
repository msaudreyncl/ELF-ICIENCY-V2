'use strict';

const hardware = {
  context: null,
  prepared: false,
  preparing: false,
  starting: false,
  terminal: null,
  falseStart: false,
  reconciling: false,
  recoveryNeeded: false,
  countdownInterrupted: false,
  preparationPaused: false,
  savingResult: null,
  voidRequired: false,
  voiding: false,
  voidBoot: null,
  cancelling: false,
  reconnecting: false,
  resultError: '',
  storageKey: 'elficiency.hardware.attempt',
};
const progressKey = 'elficiency.player.progress';
const progressScreens = ['ready', 'countdown', 'active', 'attempt-results', 'final-results', 'details'];
const serial = window.elfSerial;
const mode = $('gameMode');
const hardwareMode = () => mode.value === 'hardware';
const simulationStart = $('readyBtn').onclick;
const simulationAbort = $('abortBtn').onclick;

function saveHardwareContext(context) {
  localStorage.setItem(hardware.storageKey, JSON.stringify(context));
  hardware.context = context;
}

function hardwareMessage(message) {
  $('hardwareStatus').textContent = message;
  $('arenaHardwareStatus').textContent = message;
  $('countdownHardwareStatus').textContent = message;
}

function syncHardwareControls() {
  const usingHardware = hardwareMode();
  const online = serial.isOperational;
  const context = hardware.context;
  const canCancelPreparation = hardware.prepared && online && serial.state === 'PREPARED';
  mode.disabled = hardware.preparing || hardware.starting || hardware.cancelling || hardware.recoveryNeeded || hardware.voiding ||
    Boolean(context && !context.result && !canCancelPreparation);
  $('connectHardwareBtn').hidden = !usingHardware || online;
  $('countdownReconnectBtn').hidden = $('reconnectHardwareBtn').hidden = !usingHardware || online;
  $('countdownRecoverBtn').hidden = !usingHardware || !online || !hardware.countdownInterrupted;
  $('countdownRecoverBtn').disabled = hardware.reconciling;
  const opening = hardware.reconnecting;
  $('connectHardwareBtn').disabled = $('reconnectHardwareBtn').disabled = $('countdownReconnectBtn').disabled = opening;
  $('resultReconnectBtn').hidden = !hardware.terminal || Boolean(context?.result) || online;
  $('resultReconnectBtn').disabled = opening;
  $('cancelReadyBtn').disabled = hardware.preparing || hardware.starting || hardware.cancelling;
  $('activeMode').textContent = usingHardware ? 'ESP32' : 'MANUAL';
  $('retryHardwareBtn').hidden = !usingHardware || !hardware.voidRequired;
  $('retryHardwareBtn').disabled = !online || hardware.reconciling || hardware.voiding;
  $('cancelCountdownBtn').hidden = !usingHardware || !online || hardware.recoveryNeeded ||
    hardware.countdownInterrupted || serial.state !== 'COUNTDOWN' || !context?.bootId ||
    serial.bootId !== context.bootId || serial.currentAttempt !== context.code;
  $('cancelCountdownBtn').disabled = !online || hardware.cancelling;
  for (const id of ['finishBtn', 'contactBtn', 'undoContactBtn']) {
    $(id).style.display = usingHardware ? 'none' : '';
    $(id).disabled = usingHardware;
  }
  $('courseHint').textContent = usingHardware
    ? 'Touch the FINISH sensor to end the run.'
    : 'Record only validated buzzer / LED contacts';
  $('contactRule').textContent = usingHardware ? 'Detected by the ESP32' : '5 sec each';
  $('arenaHardwareStatus').hidden = !usingHardware;
  $('countdownHardwareStatus').hidden = !usingHardware || (online && !hardware.countdownInterrupted);
  $('startInstruction').textContent = usingHardware
    ? 'Lift the ring if it is on START, then touch START and hold until GO.'
    : 'Press Start to begin the manual countdown.';
  $('abortBtn').disabled = usingHardware && (!online || !state.running || hardware.recoveryNeeded);
  $('readyBtn').style.display = usingHardware && !hardware.preparationPaused ? 'none' : '';
  $('readyBtn').textContent = usingHardware ? 'PREPARE ESP32' : 'START';
  $('readyBtn').disabled = (usingHardware && (!hardware.preparationPaused || !online)) || hardware.cancelling || hardware.starting;

  if (!usingHardware) hardwareMessage('');
  else if (hardware.voidRequired) hardwareMessage('The ESP32 lost this attempt. Confirm a technical void to retry.');
  else if (hardware.resultError) hardwareMessage(hardware.resultError);
  else if (!ElfSerial.isSupported()) hardwareMessage('Open this booth in Chrome or Edge on localhost or HTTPS.');
  else if (!online) hardwareMessage(serial.port && !serial.stale ? 'Waiting for the ESP32 to respond.' : 'ESP32 disconnected. Reconnect over USB.');
  else if (!state.player?.id) hardwareMessage('A saved player registration is required for hardware play.');
  else if (hardware.recoveryNeeded) hardwareMessage('Checking the ESP32 for the current attempt.');
  else if (hardware.preparing) hardwareMessage('Preparing the ESP32.');
  else if (hardware.preparationPaused) hardwareMessage('Pre-GO attempt cancelled. Prepare again when ready.');
  else if (hardware.falseStart) hardwareMessage('False start. Return the ring to START and hold until GO.');
  else if (serial.state === 'PREPARED' && hardware.prepared) hardwareMessage('ESP32 ready. Touch START to begin.');
  else if (hardware.prepared && ['FINISHED', 'TIMEOUT', 'ABORTED', 'RESULTS'].includes(serial.state)) hardwareMessage('Saving the ESP32 result.');
  else if (hardware.prepared) hardwareMessage('ESP32 connected.');
  else hardwareMessage('Waiting for the ESP32 to become available.');
}

function stopHardwareTimer() {
  if (state.running) stopMusic();
  state.running = false;
  cancelAnimationFrame(hardware.frame);
  cancelAnimationFrame(hardware.transitionFrame);
}

function interruptCountdown() {
  hardware.countdownInterrupted = true;
  stopCountdownAudio();
  $('countdown').classList.toggle('is-recovering', true);
  $('countdownNumber').textContent = '—';
  $('countdownCaption').textContent = 'Countdown interrupted. Checking the ESP32.';
}

function clearCountdownInterruption() {
  hardware.countdownInterrupted = false;
  $('countdown').classList.toggle('is-recovering', false);
}

function tickHardwareTimer() {
  if (!state.running || !hardwareMode()) return;
  if (serial.isOperational && serial.state === 'PLAYING' && serial.currentAttempt === hardware.context?.code &&
      serial.bootId === hardware.context.bootId) {
    state.elapsed = serial.liveElapsedMs();
    updateActive();
  }
  hardware.frame = requestAnimationFrame(tickHardwareTimer);
}

function showHardwareArena(go = false) {
  if (state.running) return;
  setLabels();
  state.running = true;
  if (go) {
    $('countdownNumber').textContent = 'GO!';
    sfx('go');
  }
  if (go && $('countdown').classList.contains('active-screen')) {
    // Let the existing countdown paint GO while timing and music are already live.
    hardware.transitionFrame = requestAnimationFrame(() => {
      hardware.transitionFrame = requestAnimationFrame(() => {
        if (state.running && serial.isOperational && !hardware.countdownInterrupted &&
            serial.state === 'PLAYING') showScreen('active');
      });
    });
  } else {
    showScreen('active');
  }
  syncHardwareControls();
  updateActive();
  startMusic();
  cancelAnimationFrame(hardware.frame);
  hardware.frame = requestAnimationFrame(tickHardwareTimer);
}

function ownsAttempt(message) {
  const context = hardware.context;
  return hardwareMode() && context && !context.result && !hardware.voidRequired &&
    message.attempt === context.code && (!context.bootId || message.boot_id === context.bootId);
}

function readyForHardware() {
  return hardwareMode() && $('ready').classList.contains('active-screen') &&
    state.player?.id && serial.isOperational && !hardware.preparing && !hardware.prepared &&
    !hardware.cancelling && !hardware.reconciling && !hardware.recoveryNeeded && !hardware.voidRequired &&
    !hardware.voiding && !hardware.preparationPaused;
}

async function prepareHardware() {
  if (!readyForHardware() || serial.state !== 'STANDBY') return;
  if (hardware.context && !hardware.context.result && !hardware.context.unsent) return;
  hardware.preparing = true;
  syncHardwareControls();
  let context = hardware.context;
  try {
    if (!context || context.result) {
      const player = state.player;
      const number = state.attempt;
      const authorization = await attemptStatus(player.id, number);
      if (!authorization.available) throw new Error('This attempt is unavailable for the player.');
      if (state.player !== player || state.attempt !== number || !hardwareMode() ||
          !$('ready').classList.contains('active-screen')) return;
      context = {
        code: crypto.randomUUID(), bootId: null, unsent: true, player, number,
        attempts: state.attempts, result: null,
      };
      saveHardwareContext(context);
    }
    hardware.resultError = '';
    hardware.falseStart = false;
    syncHardwareControls();
    if (!serial.isOperational || serial.state !== 'STANDBY') return;
    context = { ...context, bootId: serial.bootId, unsent: false };
    saveHardwareContext(context);
    state.elapsed = state.contacts = state.hardwarePenalty = state.hardwareUnits = 0;
    state.hardwareAdjusted = null;
    const ack = await serial.prepareGame(context.code, { limitMs: LIMIT, penaltyMs: PENALTY, continuousIntervalMs: 2000 });
    if (hardware.context?.code === context.code && !hardware.context.result) {
      if (ack.boot_id !== context.bootId) throw new Error('The ESP32 restarted during preparation.');
      if (!hardware.context.lastState) saveHardwareContext({ ...hardware.context, lastState: ack.state });
      hardware.prepared = true;
    }
  } catch (error) {
    hardwareMessage(error.message);
    if (error.reason === 'RESULT_NOT_ACKED') hardware.resultError = 'Waiting for the previous result to be saved.';
    else if (!['BUSY', 'TIMEOUT', 'DISCONNECTED', 'NOT_CONNECTED'].includes(error.reason)) hardware.resultError = error.message;
    if (context && !context.unsent && !context.result) hardware.recoveryNeeded = true;
  } finally {
    hardware.preparing = false;
    syncHardwareControls();
  }
}

async function connectHardware() {
  if (hardware.reconnecting) return;
  hardware.reconnecting = true;
  resumeAudio();
  syncHardwareControls();
  try {
    await serial.requestAndConnect();
  } catch (error) {
    if (error.name !== 'NotFoundError') toast(error.message);
  } finally {
    hardware.reconnecting = false;
    syncHardwareControls();
  }
}

$('connectHardwareBtn').onclick = $('reconnectHardwareBtn').onclick = $('countdownReconnectBtn').onclick = connectHardware;
$('resultReconnectBtn').onclick = connectHardware;
$('countdownRecoverBtn').onclick = reconcileHardware;
mode.onchange = async () => {
  if (!hardwareMode() && hardware.context && !hardware.context.result) {
    mode.value = 'hardware';
    if (!hardware.prepared || serial.state !== 'PREPARED' || hardware.cancelling) return;
    return sendPreGoCancellation('manual');
  }
  state.hardwarePenalty = state.hardwareUnits = state.hardwareAdjusted = null;
  $('countdownCaption').textContent = 'Keep the ring steady...';
  hardware.resultError = '';
  syncHardwareControls();
  prepareHardware();
};

$('readyBtn').onclick = async () => {
  if (hardwareMode()) {
    if (!hardware.preparationPaused || !serial.isOperational) return;
    hardware.preparationPaused = false;
    window.rememberBoothProgress('ready');
    return prepareHardware();
  }
  if (hardware.starting || !state.player?.id) return;
  resumeAudio();
  hardware.starting = true;
  syncHardwareControls();
  try {
    const authorization = await attemptStatus(state.player.id, state.attempt);
    if (!authorization.available) throw new Error('This attempt is unavailable for the player.');
    if (hardwareMode() || !$('ready').classList.contains('active-screen')) return;
    dismissCompletedHardwareAttempt();
    simulationStart();
  } catch (error) {
    toast(error.message);
  } finally {
    hardware.starting = false;
    syncHardwareControls();
  }
};

$('cancelReadyBtn').onclick = async () => {
  if (!hardwareMode() || !hardware.context || hardware.context.result) {
    dismissCompletedHardwareAttempt();
    localStorage.removeItem(progressKey);
    return showScreen('home');
  }
  if (hardware.context.unsent) return finishPreGoCancellation('home');
  if (!hardware.prepared || serial.state !== 'PREPARED' || !serial.isOperational) {
    return toast('Recover the ESP32 before cancelling this attempt.');
  }
  await sendPreGoCancellation('home');
};

$('abortBtn').onclick = async () => {
  if (!hardwareMode()) return simulationAbort();
  if (!hardware.context || !serial.isOperational || hardware.recoveryNeeded || !state.running) return;
  try {
    await serial.abortGame(hardware.context.code);
  } catch (error) {
    toast(error.message);
    hardware.recoveryNeeded = true;
    reconcileHardware();
  }
};

async function attemptStatus(player, number, code = '') {
  const response = await api(`record_result.php?player_id=${player}&attempt_number=${number}&attempt=${encodeURIComponent(code)}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(response.error === 'offline' ? 'Cannot verify the attempt with the database.' : response.error);
  return response.data;
}

async function reconcileHardware() {
  const context = hardware.context;
  if (!context || context.result || context.unsent || !serial.isOperational ||
      hardware.reconciling || hardware.cancelling || hardware.voiding) return;
  hardware.reconciling = true;
  hardware.recoveryNeeded = true;
  hardware.voidRequired = false;
  syncHardwareControls();
  try {
    const status = await serial.getStatus();
    serial.trace('Reconcile attempt', {
      expectedBootId: context.bootId, expectedAttempt: context.code, actualBootId: status.boot_id,
      actualAttempt: status.attempt, state: status.state, pendingResult: status.pending_result,
    });
    if (hardware.context?.code !== context.code || hardware.context.result ||
        status.boot_id !== serial.bootId || !serial.isOperational) return;
    if (!hardware.context.saved && hardware.context.pendingResult) await persistPendingHardware();
    if (hardware.context?.code !== context.code || hardware.context.result) return;
    if (hardware.context.saved) {
      await recoverSavedHardware(hardware.context, status);
      return;
    }
    if (status.pending_result === context.code) {
      hardware.resultError = '';
      // GET_STATUS prompts retransmission. Keep probing if the frame is lost.
      return;
    }
    if (status.attempt === context.code && ['PREPARED', 'COUNTDOWN', 'PLAYING'].includes(status.state) &&
        (!context.bootId || context.bootId === status.boot_id)) {
      if (status.state !== serial.state || status.attempt !== serial.currentAttempt) return;
      saveHardwareContext({
        ...hardware.context, bootId: status.boot_id, lastState: status.state,
        cancellation: null, cancellationConfirmed: false,
      });
      hardware.prepared = true;
      hardware.resultError = '';
      hardware.recoveryNeeded = false;
      clearCountdownInterruption();
      if (status.state === 'PREPARED') {
        stopHardwareTimer();
        showScreen('ready');
      } else if (status.state === 'COUNTDOWN') {
        stopHardwareTimer();
        $('countdownNumber').textContent = Math.max(1, status.value);
        $('countdownCaption').textContent = 'Hold START until GO.';
        showScreen('countdown');
      } else {
        updateHardwareMeasurements(status);
        showHardwareArena();
        showScreen('active');
      }
      return;
    }
    if (status.state === 'BOOT') return;
    const stored = await attemptStatus(context.player.id, context.number, context.code);
    if (hardware.context?.code !== context.code || hardware.context.result || status.boot_id !== serial.bootId) return;
    if (stored.result) {
      rememberSavedHardware(context, stored.attempts, context.bootId);
      await recoverSavedHardware(hardware.context, status);
    } else if (stored.available && status.state === 'STANDBY' && serial.state === 'STANDBY' &&
               !status.pending_result && !hardware.context.pendingResult && !hardware.context.saved) {
      const latest = hardware.context;
      if (latest.cancellation && latest.cancellationConfirmed && latest.bootId === status.boot_id) {
        finishPreGoCancellation(latest.cancellation);
        return;
      }
      stopHardwareTimer();
      hardware.prepared = false;
      hardware.terminal = null;
      hardware.recoveryNeeded = false;
      hardware.voidRequired = true;
      hardware.voidBoot = status.boot_id;
      clearCountdownInterruption();
      showScreen('ready');
    } else if (!stored.available) {
      hardware.resultError = 'This attempt is no longer available. Check the player record.';
    } else {
      hardware.resultError = 'The ESP32 is busy with another attempt.';
    }
  } catch (error) {
    hardware.resultError = error.message;
    if (hardware.context?.saved && !hardware.context.result) {
      $('attemptResultCopy').textContent = `Result saved. ${error.message}`;
    }
  } finally {
    hardware.reconciling = false;
    syncHardwareControls();
  }
}

$('retryHardwareBtn').onclick = async () => {
  if (!hardware.voidRequired || !serial.isOperational || hardware.voiding || hardware.reconciling) return;
  const context = hardware.context;
  if (!await arcadeConfirm({ title: 'VOID THIS RUN?', message: 'Record this technical failure and authorize a fresh run for the same official attempt.', okLabel: 'VOID AND RETRY', tone: 'warn' })) return;
  await reconcileHardware();
  if (!hardware.voidRequired || !serial.isOperational || hardware.context?.code !== context.code ||
      serial.bootId !== hardware.voidBoot || serial.state !== 'STANDBY') return;
  hardware.voiding = true;
  syncHardwareControls();
  try {
    const request = hardware.context.voidRequest ?? {
      confirmed: true, player_id: Number(context.player.id), attempt_number: context.number,
      attempt: context.code, replacement: crypto.randomUUID(), original_boot_id: context.bootId ?? null,
      observed_boot_id: hardware.voidBoot, last_state: context.lastState ?? null,
    };
    saveHardwareContext({ ...hardware.context, voidRequest: request });
    const response = await api('void_attempt.php', {
      method: 'POST', body: JSON.stringify(request), signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || response.data?.replacement !== request.replacement) {
      throw new Error(response.error === 'offline' ? 'Could not verify the technical void. Retry when the database is online.' :
        response.error || 'Could not verify the technical void.');
    }
    saveHardwareContext({
      code: request.replacement, bootId: null, unsent: true, player: context.player,
      number: context.number, attempts: context.attempts, result: null,
    });
    hardware.voidRequired = hardware.recoveryNeeded = false;
    hardware.resultError = '';
  } catch (error) {
    toast(error.message);
    hardware.resultError = error.message;
  } finally {
    hardware.voiding = false;
    syncHardwareControls();
  }
  prepareHardware();
};

$('cancelCountdownBtn').onclick = () => sendPreGoCancellation('ready');

function finishPreGoCancellation(destination) {
  localStorage.removeItem(hardware.storageKey);
  hardware.context = null;
  hardware.prepared = hardware.recoveryNeeded = hardware.voidRequired = hardware.falseStart = false;
  hardware.preparationPaused = destination === 'ready';
  clearCountdownInterruption();
  stopCountdownAudio();
  hardware.resultError = '';
  if (destination === 'home') {
    localStorage.removeItem(progressKey);
    showScreen('home');
  }
  else {
    if (destination === 'manual') {
      mode.value = 'simulation';
      state.hardwarePenalty = state.hardwareUnits = state.hardwareAdjusted = null;
      $('countdownCaption').textContent = 'Keep the ring steady...';
    }
    showScreen('ready');
  }
  syncHardwareControls();
}

async function sendPreGoCancellation(destination) {
  const context = hardware.context;
  if (hardware.cancelling || hardware.recoveryNeeded || !context || !serial.isOperational ||
      serial.bootId !== context.bootId || serial.currentAttempt !== context.code ||
      !['PREPARED', 'COUNTDOWN'].includes(serial.state)) return;
  hardware.cancelling = true;
  syncHardwareControls();
  try {
    saveHardwareContext({ ...context, cancellation: destination, cancellationConfirmed: false });
    const ack = await serial.abortGame(context.code);
    if (hardware.context?.code === context.code && !hardware.context.result) {
      // If the event was dropped, only a same-boot standby ACK confirms pre-GO cancellation.
      if (ack.boot_id === context.bootId && ack.state === 'STANDBY') {
        saveHardwareContext({ ...hardware.context, cancellationConfirmed: true });
      }
      hardware.recoveryNeeded = true;
    }
  } catch (error) {
    toast(error.message);
    hardware.recoveryNeeded = true;
  } finally {
    hardware.cancelling = false;
    syncHardwareControls();
    if (hardware.recoveryNeeded) reconcileHardware();
    else prepareHardware();
  }
}

function updateHardwareMeasurements(message) {
  state.elapsed = message.elapsed_ms;
  state.contacts = message.contacts;
  state.hardwareUnits = message.penalties;
  state.hardwarePenalty = message.penalty_ms;
  updateActive();
}

$('finishBtn').onclick = () => { if (!hardwareMode()) finishRun(true); };
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || hardwareMode() || !state.running || !$('active').classList.contains('active-screen') ||
      event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog, [role="dialog"], [role="alertdialog"]') ||
      document.querySelector('dialog[open], [role="alertdialog"][aria-modal="true"]')) return;
  event.preventDefault();
  if (!event.repeat) finishRun(true);
});

const hardwareOutcomes = { FINISHED: 'COMPLETED', DNF: 'TIMED_OUT', ABORTED: 'ABORTED' };

function presentHardwareResult(message) {
  if (hardware.terminal) return;
  const outcome = hardwareOutcomes[message.status];
  if (!outcome) return;
  stopHardwareTimer();
  clearCountdownInterruption();
  stopCountdownAudio();
  state.hardwareAdjusted = message.adjusted_ms;
  updateHardwareMeasurements(message);
  hardware.terminal = {
    number: hardware.context.number, outcome, raw_ms: message.elapsed_ms,
    contacts: message.contacts, penalties: message.penalties,
    penalty_ms: message.penalty_ms, adjusted_ms: message.adjusted_ms,
  };
  showAttemptResult(hardware.terminal, true);
  sfx(outcome === 'COMPLETED' ? 'finish' : outcome === 'TIMED_OUT' ? 'timeout' : 'click');
}

serial.on('*', message => {
  if (ownsAttempt(message)) {
    const lastState = message.type === 'COUNTDOWN' ? 'COUNTDOWN' :
      message.type === 'GAME_STARTED' || message.type === 'GAME_UPDATE' ? 'PLAYING' : message.state;
    if (['PREPARED', 'COUNTDOWN', 'PLAYING'].includes(lastState) && hardware.context.lastState !== lastState) {
      saveHardwareContext({ ...hardware.context, lastState });
    }
  }
  if (ownsAttempt(message)) {
    if (message.result === true && ['GAME_FINISHED', 'GAME_TIMEOUT', 'GAME_ABORTED'].includes(message.type)) {
      presentHardwareResult(message);
    } else if (!hardware.terminal && (!hardware.countdownInterrupted || message.type === 'GAME_ABORTED')) {
      switch (message.type) {
        case 'COUNTDOWN':
          hardware.falseStart = false;
          setLabels();
          $('countdownNumber').textContent = message.value;
          $('countdownCaption').textContent = 'Hold START until GO.';
          if (!$('countdown').classList.contains('active-screen')) showScreen('countdown');
          sfx('countdown');
          break;
        case 'FALSE_START':
          stopCountdownAudio();
          hardware.falseStart = true;
          hardware.prepared = true;
          showScreen('ready');
          break;
        case 'GAME_STARTED':
          stopCountdownAudio();
          state.elapsed = message.elapsed_ms;
          showHardwareArena(true);
          break;
        case 'GAME_UPDATE':
        case 'CONTACT_DETECTED':
        case 'CONTACT_RELEASED':
        case 'PENALTY_ADDED':
          updateHardwareMeasurements(message);
          if (message.type === 'GAME_UPDATE' && serial.state === 'PLAYING') showHardwareArena();
          if (message.type === 'CONTACT_DETECTED') {
            sfx('contact');
            wireFeedback();
          } else if (message.reason === 'CONTINUOUS_2S') wireFeedback();
          break;
        case 'GAME_ABORTED':
          if (message.result === false && message.started === false) {
            finishPreGoCancellation(hardware.context.cancellation ?? 'ready');
          }
          break;
        default:
          if (message.state === 'PREPARED') hardware.prepared = true;
          if (message.type === 'ACK' && message.cmd === 'GET_STATUS') {
            if (message.state === 'COUNTDOWN' && Number.isInteger(message.value)) {
              setLabels();
              $('countdownNumber').textContent = Math.max(1, message.value);
              $('countdownCaption').textContent = 'Hold START until GO.';
              if (!$('countdown').classList.contains('active-screen')) showScreen('countdown');
            }
            if (message.state === 'PLAYING' && Number.isInteger(message.elapsed_ms)) {
              updateHardwareMeasurements(message);
              showHardwareArena();
            }
          }
      }
    }
  }
  const context = hardware.context;
  if (context && !context.result && !context.unsent && !hardware.cancelling && !hardware.voiding &&
      ((message.state === 'STANDBY' && hardware.prepared) ||
       (message.state && context.bootId && context.bootId !== message.boot_id && !hardware.voidRequired))) {
    hardware.prepared = false;
    hardware.recoveryNeeded = true;
    if (hardwareMode()) stopHardwareTimer();
    reconcileHardware();
  }
  syncHardwareControls();
  if (message.state === 'STANDBY') prepareHardware();
});

serial.on('ready', () => {
  reconcileHardware();
  prepareHardware();
});
serial.on('boot-mismatch', () => {
  hardwareLinkInterrupted();
  syncHardwareControls();
  reconcileHardware();
});
serial.on('protocol-error', () => {
  hardware.resultError = 'Upload ELF-iciency firmware v2.1.0 to use Hardware Mode.';
  syncHardwareControls();
});
serial.on('link', ({ ok }) => {
  if (!ok) hardwareLinkInterrupted();
  syncHardwareControls();
  if (ok) reconcileHardware();
});
serial.on('disconnected', () => {
  hardwareLinkInterrupted();
  syncHardwareControls();
  if (hardware.context && !hardware.context.result) {
    toast('ESP32 disconnected. Reconnect to recover the attempt.');
  }
});

function hardwareLinkInterrupted() {
  const context = hardware.context;
  if (!context || context.result || context.unsent) return;
  hardware.prepared = hardware.voidRequired = false;
  hardware.recoveryNeeded = true;
  if (hardwareMode()) {
    stopHardwareTimer();
    if ($('countdown').classList.contains('active-screen') || context.lastState === 'COUNTDOWN') interruptCountdown();
  }
  if (hardware.terminal) {
    $('attemptResultCopy').textContent = context.saved
      ? 'Result saved. Reconnect to confirm the ESP32 acknowledgment.'
      : 'Result pending. Reconnect the ESP32 to recover the run.';
  }
}
serial.on('result-error', ({ attempt, error }) => {
  const context = hardware.context;
  if (!context || context.code !== attempt || context.result) return;
  const changed = hardware.resultError !== error.message;
  hardware.resultError = error.message;
  if (hardware.terminal) {
    $('attemptResultCopy').textContent = `${context.saved ? 'Result saved.' : 'Result pending.'} ${error.message}`;
  }
  syncHardwareControls();
  if (changed) toast(error.message);
  if (context.saved && error.reason === 'TIMEOUT' && serial.isOperational) reconcileHardware();
});

serial.on('result-acknowledged', ({ attempt, bootId }) => {
  const context = hardware.context;
  if (context?.code === attempt && context.bootId === bootId && context.saved && !context.result) {
    completeHardwareAttempt(context);
  }
});

serial.onResult(async result => {
  const context = hardware.context;
  if (!context || result.attempt !== context.code || (context.bootId && result.boot_id !== context.bootId)) {
    throw new Error('The ESP32 result belongs to another browser session. Reconnect from the original booth browser.');
  }
  if (context.result || context.saved) return;
  if (!context.pendingResult) {
    saveHardwareContext({ ...context, bootId: result.boot_id, pendingResult: result });
  }
  await persistPendingHardware();
});

function persistPendingHardware() {
  const context = hardware.context;
  if (hardware.savingResult) return hardware.savingResult;
  if (!context?.pendingResult || context.saved) return Promise.resolve();
  hardware.savingResult = (async () => {
    const response = await api('record_result.php', {
      method: 'POST', signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ ...context.pendingResult, player_id: context.player.id, attempt_number: context.number }),
    });
    if (!response.ok) throw new Error(response.error === 'offline' ? 'Result save unavailable. Retrying.' : response.error);
    if (hardware.context?.code !== context.code) throw new Error('The result no longer matches the current player session.');
    rememberSavedHardware(hardware.context, response.data?.attempts, context.bootId);
  })().finally(() => { hardware.savingResult = null; });
  return hardware.savingResult;
}

function rememberSavedHardware(context, attempts, bootId) {
  const saved = attempts?.find(attempt => attempt.attempt_code === context.code && Number(attempt.number) === context.number);
  if (!saved) throw new Error('The database did not confirm the saved attempt.');
  saveHardwareContext({ ...context, bootId, saved, attempts, pendingResult: null });
  hardware.terminal = saved;
  hardware.resultError = '';
  hardware.recoveryNeeded = true;
  hardware.voidRequired = false;
  showAttemptResult(saved, true);
  $('resultTier').textContent = 'ACK PENDING';
  $('attemptResultCopy').textContent = 'Result saved. Waiting for the ESP32 acknowledgment.';
  syncHardwareControls();
}

async function recoverSavedHardware(context, status) {
  const bootId = status.boot_id;
  if (bootId !== context.bootId) {
    if (status.state !== 'STANDBY' || status.pending_result || status.attempt ||
        serial.bootId !== bootId || serial.state !== 'STANDBY') {
      throw new Error('Waiting for the restarted ESP32 to become idle.');
    }
    // The original result was committed. A reset clears the device's RAM, so
    // there is no retained result on the new boot to acknowledge.
    completeHardwareAttempt(context);
    return;
  }
  const reply = await serial.ackResult(context.code);
  if (reply.boot_id === bootId && hardware.context?.code === context.code && !hardware.context.result) {
    completeHardwareAttempt(hardware.context);
  }
}

function completeHardwareAttempt(context) {
  const attempt = context.saved;
  saveHardwareContext({ ...context, result: attempt });
  stopHardwareTimer();
  clearCountdownInterruption();
  hardware.prepared = hardware.voidRequired = hardware.falseStart = hardware.recoveryNeeded = false;
  hardware.terminal = null;
  hardware.resultError = '';
  state.attempts = hardware.context.attempts;
  showAttemptResult(attempt, false, true);
  syncHardwareControls();
}

function dismissCompletedHardwareAttempt() {
  if (hardware.context?.result) saveHardwareContext({ ...hardware.context, dismissed: true });
}

window.rememberBoothProgress = screen => {
  if (!progressScreens.includes(screen) || !state.player?.id) return;
  localStorage.setItem(progressKey, JSON.stringify({
    player: state.player, attempt: state.attempt, attempts: state.attempts,
    screen, mode: mode.value, manualResult: state.manualResult ?? null, preparationPaused: hardware.preparationPaused,
  }));
};

const registerNewPlayer = $('registerBtn').onclick;
$('registerBtn').onclick = () => {
  if (hardware.context && !hardware.context.result) {
    if (hardware.terminal) {
      showAttemptResult(hardware.terminal, true);
      if (hardware.context.saved) {
        $('resultTier').textContent = 'ACK PENDING';
        $('attemptResultCopy').textContent = 'Result saved. Reconnect to confirm the ESP32 acknowledgment.';
      }
    }
    else if (hardware.countdownInterrupted && !hardware.voidRequired) showScreen('countdown');
    else showScreen('ready');
    syncHardwareControls();
    if (serial.isOperational) reconcileHardware();
    return toast('Resolve the current ESP32 attempt before registering another player.');
  }
  if (state.manualResult) {
    return toast('Recover the current attempt before registering another player.');
  }
  dismissCompletedHardwareAttempt();
  hardware.preparationPaused = false;
  localStorage.removeItem(progressKey);
  registerNewPlayer();
};
$('finalizeBtn').onclick = async () => {
  if (await finalize()) {
    dismissCompletedHardwareAttempt();
    localStorage.removeItem(progressKey);
  }
};
const readyScreen = $('ready');
new MutationObserver(() => {
  if (!readyScreen.classList.contains('active-screen')) return;
  syncHardwareControls();
  prepareHardware();
}).observe(readyScreen, { attributes: true, attributeFilter: ['class'] });

function readBoothStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

const progress = readBoothStorage(progressKey);
hardware.context = readBoothStorage(hardware.storageKey);
const current = hardware.context?.dismissed ? null : hardware.context;
const tracked = current && (!current.result || !progress?.player || current.player.id === progress.player.id);
if (tracked || progress?.player?.id) {
  const session = tracked ? current : progress;
  const samePlayer = progress?.player?.id === session.player.id;
  const savedScreen = samePlayer ? progress.screen : null;
  state.player = session.player;
  state.attempt = tracked && !current.result ? current.number : samePlayer ? progress.attempt : current.number;
  state.attempts = session.attempts;
  mode.value = tracked && !current.result ? 'hardware' : samePlayer ? progress.mode : 'hardware';
  hardware.preparationPaused = Boolean(samePlayer && progress.preparationPaused);
  $('playerNumber').textContent = state.player.number;
  $('playerGreeting').textContent = state.player.name;
  setLabels();

  if (tracked && !current.result) {
    hardware.recoveryNeeded = !current.unsent;
    if (current.saved) {
      hardware.terminal = current.saved;
      showAttemptResult(current.saved, true);
      $('resultTier').textContent = 'ACK PENDING';
      $('attemptResultCopy').textContent = 'Result saved. Waiting for the ESP32 acknowledgment.';
    } else if (current.pendingResult) {
      presentHardwareResult(current.pendingResult);
    } else {
      showScreen(['active', 'countdown'].includes(savedScreen) ? savedScreen : 'ready');
      if (savedScreen === 'countdown') interruptCountdown();
      if (savedScreen === 'active') {
        for (const id of ['timer', 'remainingTime', 'contacts', 'penalty', 'adjustedTime']) $(id).textContent = '—';
      }
    }
  } else if (samePlayer && progress.manualResult) {
    state.manualResult = progress.manualResult;
    state.elapsed = state.manualResult.raw_ms;
    state.contacts = state.manualResult.contacts;
    showScreen('active');
    updateActive();
    $('retryManualSaveBtn').hidden = false;
  } else if (savedScreen === 'final-results' || savedScreen === 'details') {
    showFinalResults();
    if (savedScreen === 'details') showScreen('details');
  } else if (tracked && current.result && state.attempt === current.number) {
    showAttemptResult(current.result, false, true);
  } else if (savedScreen === 'attempt-results' && state.attempts.length) {
    showAttemptResult(state.attempts.at(-1));
  } else {
    showScreen('ready');
    if (mode.value === 'simulation' && ['active', 'countdown'].includes(savedScreen)) {
      toast('The interrupted manual run has no saved result. Start when ready.');
    }
  }
}
syncHardwareControls();
serial.autoConnect().catch(error => toast(error.message));

setInterval(async () => {
  const context = hardware.context;
  if (!context || context.result || hardware.voiding) return;
  if (!serial.port && !hardware.reconnecting) await serial.autoConnect().catch(() => {});
  if (context.pendingResult) {
    try {
      await persistPendingHardware();
    } catch (error) {
      serial.emit('result-error', { attempt: context.code, error });
      return;
    }
  }
  if (hardware.recoveryNeeded && serial.isOperational) await reconcileHardware();
}, 3000);
