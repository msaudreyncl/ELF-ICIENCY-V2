'use strict';

const hardware = {
  context: null,
  prepared: false,
  preparing: false,
  starting: false,
  terminal: null,
  falseStart: false,
  reconciling: false,
  voidRequired: false,
  cancelling: false,
  reconnecting: false,
  resultError: '',
  storageKey: 'elficiency.hardware.attempt',
};
const serial = window.elfSerial;
const mode = $('gameMode');
const hardwareMode = () => mode.value === 'hardware';
const simulationStart = $('readyBtn').onclick;
const simulationAbort = $('abortBtn').onclick;
const cancelReady = $('cancelReadyBtn').onclick;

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
  mode.disabled = hardware.preparing || hardware.starting || hardware.cancelling ||
    Boolean(context && !context.result && !canCancelPreparation);
  $('connectHardwareBtn').hidden = !usingHardware || Boolean(serial.port);
  $('countdownReconnectBtn').hidden = $('reconnectHardwareBtn').hidden = !usingHardware || online || Boolean(serial.port);
  $('connectHardwareBtn').disabled = $('reconnectHardwareBtn').disabled = $('countdownReconnectBtn').disabled = hardware.reconnecting;
  $('resultReconnectBtn').hidden = !hardware.terminal || Boolean(context?.result) || online || Boolean(serial.port);
  $('resultReconnectBtn').disabled = hardware.reconnecting;
  $('cancelReadyBtn').disabled = hardware.preparing || hardware.starting || hardware.cancelling;
  $('activeMode').textContent = usingHardware ? 'ESP32' : 'MANUAL';
  $('retryHardwareBtn').hidden = !usingHardware || !hardware.voidRequired;
  $('retryHardwareBtn').disabled = !online || hardware.reconciling;
  $('cancelCountdownBtn').hidden = !usingHardware || serial.state !== 'COUNTDOWN';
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
  $('countdownHardwareStatus').hidden = !usingHardware || online;
  $('startInstruction').textContent = usingHardware
    ? 'Lift the ring if it is on START, then touch START and hold until GO.'
    : 'Press Start to begin the manual countdown.';
  $('abortBtn').disabled = usingHardware && (!online || !state.running);
  $('readyBtn').style.display = usingHardware ? 'none' : '';
  $('readyBtn').disabled = usingHardware || hardware.cancelling || hardware.starting;

  if (!usingHardware) hardwareMessage('');
  else if (hardware.voidRequired) hardwareMessage('The ESP32 lost this attempt. Confirm a technical void to retry.');
  else if (hardware.resultError) hardwareMessage(hardware.resultError);
  else if (!ElfSerial.isSupported()) hardwareMessage('Open this booth in Chrome or Edge on localhost or HTTPS.');
  else if (!online) hardwareMessage(serial.port ? 'Waiting for the ESP32 to respond.' : 'Connect the ESP32 over USB.');
  else if (!state.player?.id) hardwareMessage('A saved player registration is required for hardware play.');
  else if (hardware.preparing) hardwareMessage('Preparing the ESP32.');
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
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (state.running && serial.state === 'PLAYING') showScreen('active');
    }));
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
    !hardware.cancelling && !hardware.reconciling && !hardware.voidRequired;
}

async function prepareHardware() {
  if (!readyForHardware() || serial.state !== 'STANDBY') return;
  if (hardware.context && !hardware.context.result &&
      (hardware.context.bootId || !Object.hasOwn(hardware.context, 'bootId'))) return;
  hardware.preparing = true;
  let context = hardware.context;
  try {
    if (!context || context.result) {
      const authorization = await attemptStatus(state.player.id, state.attempt);
      if (!authorization.available) throw new Error('This attempt is unavailable for the player.');
      context = {
        code: crypto.randomUUID(), bootId: null, player: state.player, number: state.attempt,
        attempts: state.attempts, result: null,
      };
      saveHardwareContext(context);
    }
    hardware.resultError = '';
    hardware.falseStart = false;
    syncHardwareControls();
    if (context.bootId || !Object.hasOwn(context, 'bootId')) return;
    state.elapsed = state.contacts = state.hardwarePenalty = state.hardwareUnits = 0;
    state.hardwareAdjusted = null;
    const ack = await serial.prepareGame(context.code, { limitMs: LIMIT, penaltyMs: PENALTY, continuousIntervalMs: 2000 });
    if (hardware.context?.code === context.code && !hardware.context.result) {
      saveHardwareContext({ ...hardware.context, bootId: ack.boot_id });
      hardware.prepared = true;
    }
  } catch (error) {
    hardwareMessage(error.message);
    if (error.reason === 'RESULT_NOT_ACKED') hardware.resultError = 'Waiting for the previous result to be saved.';
    else if (!['BUSY', 'TIMEOUT', 'DISCONNECTED', 'NOT_CONNECTED'].includes(error.reason)) hardware.resultError = error.message;
    if (error.reason === 'TIMEOUT' && serial.isOperational) reconcileHardware();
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
mode.onchange = async () => {
  if (!hardwareMode() && hardware.context && !hardware.context.result) {
    mode.value = 'hardware';
    if (!hardware.prepared || serial.state !== 'PREPARED' || hardware.cancelling) return;
    hardware.cancelling = true;
    syncHardwareControls();
    try {
      await serial.abortGame(hardware.context.code);
      if (hardware.context) return;
      mode.value = 'simulation';
    } catch (error) {
      toast(error.message);
      reconcileHardware();
    } finally {
      hardware.cancelling = false;
    }
  }
  state.hardwarePenalty = state.hardwareUnits = state.hardwareAdjusted = null;
  $('countdownCaption').textContent = 'Keep the ring steady...';
  hardware.resultError = '';
  syncHardwareControls();
  prepareHardware();
};

$('readyBtn').onclick = async () => {
  if (hardwareMode() || hardware.starting || !state.player?.id) return;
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
  if (!hardwareMode() || !hardware.context || hardware.context.result) return cancelReady();
  hardware.cancelling = true;
  syncHardwareControls();
  try {
    if (hardware.prepared && serial.state === 'PREPARED') {
      await serial.abortGame(hardware.context.code);
      if (hardware.context) return;
    }
    else if (hardware.voidRequired || !serial.isOperational || serial.state !== 'STANDBY') {
      return toast('Reconnect the ESP32 before cancelling this attempt.');
    }
    localStorage.removeItem(hardware.storageKey);
    hardware.context = null;
    hardware.prepared = false;
    hardware.resultError = '';
    syncHardwareControls();
    cancelReady();
  } catch (error) {
    toast(error.message);
  } finally {
    hardware.cancelling = false;
    syncHardwareControls();
  }
};

$('abortBtn').onclick = async () => {
  if (!hardwareMode()) return simulationAbort();
  try {
    await serial.abortGame(hardware.context.code);
  } catch (error) {
    toast(error.message);
  }
};

async function attemptStatus(player, number, code = '') {
  const response = await api(`record_result.php?player_id=${player}&attempt_number=${number}&attempt=${encodeURIComponent(code)}`);
  if (!response.ok) throw new Error(response.error === 'offline' ? 'Cannot verify the attempt with the database.' : response.error);
  return response.data;
}

async function reconcileHardware() {
  const context = hardware.context;
  if (!context || context.result || hardware.reconciling || hardware.voidRequired) return;
  hardware.reconciling = true;
  try {
    const status = await serial.getStatus();
    if (hardware.context?.code !== context.code || hardware.context.result) return;
    if (hardware.context.saved) {
      await acknowledgeSavedHardware(hardware.context, status.boot_id);
      return;
    }
    if (status.pending_result === context.code) return;
    if (status.attempt === context.code && ['PREPARED', 'COUNTDOWN', 'PLAYING'].includes(status.state) &&
        (!context.bootId || context.bootId === status.boot_id)) {
      if (!context.bootId) saveHardwareContext({ ...context, bootId: status.boot_id });
      hardware.prepared = true;
      hardware.resultError = '';
      return;
    }
    if (!context.bootId && Object.hasOwn(context, 'bootId')) return;
    if (status.state === 'BOOT') return;
    const stored = await attemptStatus(context.player.id, context.number, context.code);
    if (hardware.context?.code !== context.code || hardware.context.result) return;
    if (stored.result) {
      rememberSavedHardware(context, stored.attempts, context.bootId);
      await acknowledgeSavedHardware(hardware.context, status.boot_id);
    } else if (stored.available && ['STANDBY', 'RESULTS'].includes(status.state) && !status.pending_result) {
      stopHardwareTimer();
      hardware.prepared = false;
      hardware.terminal = null;
      hardware.voidRequired = true;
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
  if (!hardware.voidRequired || !serial.isOperational) return;
  if (!await arcadeConfirm({ title: 'VOID THIS RUN?', message: 'Retry the same attempt number without recording the lost run.', okLabel: 'VOID AND RETRY', tone: 'warn' })) return;
  hardware.voidRequired = false;
  localStorage.removeItem(hardware.storageKey);
  hardware.context = null;
  hardware.resultError = '';
  syncHardwareControls();
  prepareHardware();
};

$('cancelCountdownBtn').onclick = async () => {
  if (hardware.cancelling) return;
  hardware.cancelling = true;
  syncHardwareControls();
  try {
    await serial.abortGame(hardware.context.code);
  } catch (error) {
    toast(error.message);
    reconcileHardware();
  } finally {
    hardware.cancelling = false;
    syncHardwareControls();
    prepareHardware();
  }
};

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
    if (message.result === true && ['GAME_FINISHED', 'GAME_TIMEOUT', 'GAME_ABORTED'].includes(message.type)) {
      presentHardwareResult(message);
    } else if (!hardware.terminal) {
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
          hardware.falseStart = true;
          hardware.prepared = true;
          showScreen('ready');
          break;
        case 'GAME_STARTED':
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
          if (!message.result) {
            localStorage.removeItem(hardware.storageKey);
            hardware.context = null;
            hardware.prepared = false;
            showScreen('ready');
          }
          break;
        default:
          if (message.state === 'PREPARED') hardware.prepared = true;
          if (message.type === 'ACK' && message.cmd === 'GET_STATUS') {
            if (message.state === 'COUNTDOWN' && Number.isInteger(message.value)) {
              setLabels();
              $('countdownNumber').textContent = message.value || 'GO!';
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
  if (context && !context.result && !hardware.cancelling &&
      (message.state === 'STANDBY' || (message.state && context.bootId && context.bootId !== message.boot_id))) {
    hardware.prepared = false;
    reconcileHardware();
  }
  syncHardwareControls();
  if (message.state === 'STANDBY') prepareHardware();
});

serial.on('ready', () => { if (hardware.context) reconcileHardware(); });
serial.on('boot-mismatch', reconcileHardware);
serial.on('protocol-error', () => {
  hardware.resultError = 'Upload ELF-iciency firmware v2.1.0 to use Hardware Mode.';
  syncHardwareControls();
});
serial.on('link', ({ ok }) => {
  syncHardwareControls();
  if (ok) reconcileHardware();
});
serial.on('disconnected', () => {
  hardware.prepared = false;
  syncHardwareControls();
  if (hardware.context && !hardware.context.result) {
    toast('ESP32 disconnected. Reconnect to recover the attempt.');
  }
});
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
  const response = await api('record_result.php', {
    method: 'POST',
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({ ...result, player_id: context.player.id, attempt_number: context.number }),
  });
  if (!response.ok) throw new Error(response.error === 'offline' ? 'Result save unavailable. Retrying.' : response.error);
  if (hardware.context?.code === context.code && !hardware.context.result) {
    rememberSavedHardware(hardware.context, response.data?.attempts, result.boot_id);
  }
});

function rememberSavedHardware(context, attempts, bootId) {
  const saved = attempts?.find(attempt => attempt.attempt_code === context.code && Number(attempt.number) === context.number);
  if (!saved) throw new Error('The database did not confirm the saved attempt.');
  saveHardwareContext({ ...context, bootId, saved, attempts });
  hardware.terminal = saved;
  showAttemptResult(saved, true);
  $('resultTier').textContent = 'ACK PENDING';
  $('attemptResultCopy').textContent = 'Result saved. Waiting for the ESP32 acknowledgment.';
  syncHardwareControls();
}

async function acknowledgeSavedHardware(context, bootId) {
  if (bootId !== context.bootId) throw new Error('The original ESP32 boot is unavailable for acknowledgment.');
  const reply = await serial.ackResult(context.code);
  if (reply.boot_id === bootId && hardware.context?.code === context.code && !hardware.context.result) {
    completeHardwareAttempt(hardware.context);
  }
}

function completeHardwareAttempt(context) {
  const attempt = context.saved;
  saveHardwareContext({ ...context, result: attempt });
  stopHardwareTimer();
  hardware.prepared = hardware.voidRequired = hardware.falseStart = false;
  hardware.terminal = null;
  hardware.resultError = '';
  state.attempts = hardware.context.attempts;
  showAttemptResult(attempt, false, true);
  syncHardwareControls();
}

function dismissCompletedHardwareAttempt() {
  if (hardware.context?.result) saveHardwareContext({ ...hardware.context, dismissed: true });
}

$('registerBtn').addEventListener('click', dismissCompletedHardwareAttempt);
$('finalizeBtn').onclick = async () => {
  if (await finalize()) dismissCompletedHardwareAttempt();
};
const readyScreen = $('ready');
new MutationObserver(() => {
  if (!readyScreen.classList.contains('active-screen')) return;
  syncHardwareControls();
  prepareHardware();
}).observe(readyScreen, { attributes: true, attributeFilter: ['class'] });

try {
  hardware.context = JSON.parse(localStorage.getItem(hardware.storageKey));
} catch {
  hardware.context = null;
}
if (hardware.context && !hardware.context.dismissed) {
  state.player = hardware.context.player;
  state.attempt = hardware.context.number;
  state.attempts = hardware.context.attempts;
  $('playerNumber').textContent = state.player.number;
  $('playerGreeting').textContent = state.player.name;
  setLabels();
  if (hardware.context.result) showAttemptResult(hardware.context.result, false, true);
  else if (hardware.context.saved) {
    hardware.terminal = hardware.context.saved;
    showAttemptResult(hardware.terminal, true);
    $('resultTier').textContent = 'ACK PENDING';
    $('attemptResultCopy').textContent = 'Result saved. Waiting for the ESP32 acknowledgment.';
  }
  else showScreen('ready');
}
syncHardwareControls();
serial.autoConnect().catch(error => toast(error.message));
