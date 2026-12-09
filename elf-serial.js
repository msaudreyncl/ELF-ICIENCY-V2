/**
 * elf-serial.js
 * Web Serial link between the ELF-ICIENCY-V2 website and the ESP32 game controller.
 *
 * Protocol: newline-delimited JSON at 115200 baud. Requires firmware v2.1.0 (protocol 2).
 * Browser:  Chrome or Edge, served from http://localhost (XAMPP) or HTTPS.
 *
 * Load it before app.js in index.php:
 *   <script src="elf-serial.js"></script>
 *   <script src="app.js"></script>
 *
 * Game lifecycle, persistence and recovery are handled by hardware-game.js.
 */
(function (global) {
  'use strict';

  const BAUD_RATE = 115200;
  const ACK_TIMEOUT_MS = 2000;
  const STALE_AFTER_MS = 3000;
  const CLEANUP_TIMEOUT_MS = 1500;
  const OPEN_TIMEOUT_MS = 4000;
  const MAX_BUFFER = 8192;
  const MAX_COMMAND_LENGTH = 250; // firmware line buffer is 256 bytes
  const UINT32_MAX = 0xffffffff;

  const DEVICE_STATES = ['STANDBY', 'PREPARED', 'COUNTDOWN', 'PLAYING', 'FINISHED', 'TIMEOUT', 'ABORTED', 'RESULTS'];
  const ACTIVE_STATES = ['COUNTDOWN', 'PLAYING'];
  const RESULT_EVENTS = ['GAME_FINISHED', 'GAME_TIMEOUT', 'GAME_ABORTED'];
  const LIVE_EVENTS = ['GAME_UPDATE', 'CONTACT_DETECTED', 'CONTACT_RELEASED', 'PENALTY_ADDED'];

  const REASON_TEXT = {
    NOT_CONNECTED: 'The game hardware is not connected.',
    NOT_READY: 'Wait for the ESP32 status check before sending game commands.',
    TIMEOUT: 'The game hardware did not respond.',
    DISCONNECTED: 'The game hardware was disconnected.',
    WRITE_FAILED: 'Could not send the command to the game hardware.',
    TOO_LONG: 'The command is too long for the game hardware.',
    BOOTING: 'The game hardware is still starting up.',
    BUSY: 'A game is in progress on the hardware.',
    RESULT_NOT_ACKED: 'The previous result has not been saved yet.',
    BAD_ATTEMPT: 'The attempt ID is invalid.',
    BAD_CONFIG: 'The game settings are out of range.',
    ATTEMPT_MISMATCH: 'The hardware is prepared for a different attempt.',
    INVALID_STATE: 'That action is not available right now.',
    NOTHING_TO_ABORT: 'There is no game to abort.',
    UNKNOWN_ATTEMPT: 'The hardware has no result for that attempt.',
    UNKNOWN_CMD: 'The game hardware did not recognise the command.',
    BAD_JSON: 'Communication error with the game hardware.',
    LINE_TOO_LONG: 'Communication error with the game hardware.',
  };

  class ElfSerialError extends Error {
    constructor(cmd, reason, message) {
      super(message || REASON_TEXT[reason] || `${cmd} failed: ${reason}`);
      this.name = 'ElfSerialError';
      this.cmd = cmd;
      this.reason = reason;
    }
  }

  class ElfSerial {
    constructor() {
      this.port = null;
      this.reader = null;
      this.writer = null;
      this.encoder = new TextEncoder();

      this.listeners = new Map();
      this.pending = new Map();
      this.nextId = 1;

      this.state = 'DISCONNECTED';
      this.ready = false;
      this.stale = false;
      this.firmware = null;
      this.bootId = null;
      this.lastSequence = null;
      this.retiredBoots = new Set();
      this.currentAttempt = null;

      this.lastRxAt = 0;
      this.lastLive = null; // { elapsedMs, at }
      this.limitMs = 90000;

      this.resultHandler = null;
      this.resultsInFlight = new Set();
      this.resultsSaved = new Set();

      this._closing = false;
      this._cleanup = null;
      this._watchdog = null;
      this._readLoopDone = null;
      this._opening = false;
      this._openTask = null;
      this._nativeOpens = new WeakSet();
      this._linkGeneration = 0;
      this._preferredPort = null;
      this._arrivedPort = null;
      this._choosingPort = false;
      this._synchronized = false;
      this._statusProbe = null;
      this._lastVerifiedBoot = null;
      this.debug = false;

      if (ElfSerial.isSupported()) {
        navigator.serial.addEventListener('disconnect', (event) => {
          const port = event.port ?? event.target;
          this.trace('USB disconnect', { selected: port === this.port });
          if (this._arrivedPort === port) this._arrivedPort = null;
          if (this.port && port === this.port) this._handleLoss('UNPLUGGED');
        });
        navigator.serial.addEventListener('connect', (event) => {
          const port = event.port ?? event.target;
          if (typeof port?.open === 'function') this._arrivedPort = port;
          this.trace('USB connect', { selected: port === this._preferredPort, closing: this._closing });
          if (this.port && this.stale && (port === this.port || this.port.connected === false)) {
            this._handleLoss('UNPLUGGED');
          } else if (!this.port && !this._closing) {
            this.autoConnect().catch(() => {});
          }
        });
      }
    }

    trace(event, fields) {
      if (this.debug) console.debug('[ELF Serial]', event, fields);
    }

    static isSupported() {
      return typeof navigator !== 'undefined' && 'serial' in navigator;
    }

    static describe(reason) {
      return REASON_TEXT[reason] || reason;
    }

    /** Connected, finished booting, and heard from within the last 3 seconds. */
    get isOperational() {
      return !!this.port && this.ready && !this.stale;
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    /**
     * Subscribe to a firmware event type ('CONTACT_DETECTED', 'GAME_UPDATE', ...),
     * '*' for every message, or a link event: 'connected', 'ready', 'state',
     * 'link', 'disconnected', 'error', 'raw', 'result-error'.
     * Returns a function that unsubscribes.
     */
    on(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
      return () => this.listeners.get(type).delete(fn);
    }

    emit(type, payload) {
      const set = this.listeners.get(type);
      if (!set) return;
      for (const fn of set) {
        try {
          fn(payload);
        } catch (err) {
          console.error(`elf-serial: "${type}" listener failed`, err);
        }
      }
    }

    /**
     * Register the function that saves a final result. It receives the result
     * and must return a Promise. When it resolves, the ESP32 is told the result
     * is saved; when it throws, the ESP32 keeps resending and the save is retried.
     */
    onResult(handler) {
      this.resultHandler = handler;
    }

    // ------------------------------------------------------------------
    // Connection
    // ------------------------------------------------------------------

    /** Reconnect to a port the user already granted, without a prompt. */
    async autoConnect() {
      if (!ElfSerial.isSupported() || this.port || this._closing || this._opening || this._choosingPort) return false;
      const ports = await navigator.serial.getPorts();
      const connected = ports.filter(port => port.connected !== false);
      let port = connected.find(candidate => candidate === this._preferredPort);
      if (!port && this._preferredPort && connected.includes(this._arrivedPort)) {
        const { usbVendorId, usbProductId } = this._preferredPort.getInfo();
        if (usbVendorId !== undefined && usbProductId !== undefined) {
          const matches = ports.filter(candidate => {
            const info = candidate.getInfo();
            return info.usbVendorId === usbVendorId && info.usbProductId === usbProductId;
          });
          if (matches.length === 1 && matches[0] === this._arrivedPort) [port] = matches;
        }
      }
      if (!port && !this._preferredPort && connected.length === 1) [port] = connected;
      this.trace('Authorized ports', {
        count: ports.length, connected: connected.length, preferred: Boolean(this._preferredPort),
        arrived: Boolean(this._arrivedPort), selected: Boolean(port),
      });
      if (!port || this.port || this._closing || this._opening || this._choosingPort) return false;
      try {
        await this._open(port);
        return true;
      } catch (err) {
        this.trace('Automatic open failed', { error: err.message });
        this.emit('error', { message: err.message, error: err });
        return false;
      }
    }

    /** Ask the user to pick the ESP32 port. Must be called from a click handler. */
    async requestAndConnect() {
      if (!ElfSerial.isSupported()) {
        throw new Error('This browser cannot use USB serial. Open the site in Chrome or Edge.');
      }
      if (this._choosingPort) return;
      this._choosingPort = true;
      try {
        const port = await navigator.serial.requestPort();
        this.trace('Manual port selected', port.getInfo());
        if (this._openTask) await this._openTask.catch(() => {});
        if (this._cleanup) await this._cleanup;
        if (this.port === port && this.isOperational) return;
        await this._open(port);
      } finally {
        this._choosingPort = false;
      }
    }

    async disconnect() {
      await (this._cleanup ?? this._handleLoss('USER'));
    }

    _open(port) {
      if (this._openTask) return this._openTask;
      this._openTask = this._openPort(port).finally(() => { this._openTask = null; });
      return this._openTask;
    }

    async _openPort(port) {
      this._opening = true;
      try {
        if (this._closing) throw new Error('The USB serial connection is still closing.');
        if (this.port) await this.disconnect();
        this._setState('CONNECTING');
        this.trace('Opening port', { baudRate: BAUD_RATE, ...port.getInfo() });
        await this._openNative(port);

        this.port = port;
        this.bootId = null;
        this.lastSequence = null;
        this.retiredBoots.clear();
        this.lastLive = null;
        this.firmware = null;
        this.stale = false;
        this._synchronized = false;
        this.lastRxAt = performance.now();

        if (this.port !== port || !port.readable || !port.writable) {
          throw new ElfSerialError('CONNECT', 'DISCONNECTED');
        }
        this.writer = port.writable.getWriter();
        this._preferredPort = port;
        this._arrivedPort = null;
        const generation = ++this._linkGeneration;
        this._readLoopDone = this._readLoop(port, generation).catch(error => {
          this.trace('Serial reader failed', { error: error.message });
          if (generation === this._linkGeneration) this._handleLoss('READ_ENDED');
        });
        this._watchdog = setInterval(() => this._checkStale(), 500);

        this.emit('connected', { info: port.getInfo() });
        this.trace('Streams opened', { reader: Boolean(this.reader), writer: Boolean(this.writer) });
        // Signal changes are best-effort. A slow USB driver cannot block the handshake.
        port.setSignals?.({ dataTerminalReady: false, requestToSend: false })
          ?.catch(error => this.trace('Signal change failed', { error: error.message }));
        this._probeStatus();
      } catch (error) {
        this.trace('Port open failed', { error: error.message });
        if (this.port === port) await this._handleLoss('OPEN_FAILED');
        else if (!this._closing && !this.port) this._setState('DISCONNECTED');
        throw error;
      } finally {
        this._opening = false;
      }
    }

    async _openNative(port) {
      if (this._nativeOpens.has(port)) throw new Error('Chrome is still opening this serial port. Try again after reconnecting USB.');
      this._nativeOpens.add(port);
      let abandoned = false;
      let timer;
      const operation = Promise.resolve().then(() => port.open({ baudRate: BAUD_RATE, bufferSize: 8192 }));
      operation.then(() => {
        if (abandoned) return this._waitForCleanup(Promise.resolve().then(() => port.close()), 'Late port close');
      }, () => {}).finally(() => this._nativeOpens.delete(port));
      try {
        await Promise.race([
          operation,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              abandoned = true;
              reject(new Error('Chrome did not finish opening the serial port. Reconnect USB and select the ESP32 again.'));
            }, OPEN_TIMEOUT_MS);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }

    async _readLoop(port, generation) {
      let discardLine = false;
      let ended = false;

      // Non-fatal errors (framing, buffer overrun) leave port.readable usable with a
      // new stream, so keep taking a fresh reader until the port is really gone.
      while (!ended && !this._closing && this.port === port && port.readable) {
        const reader = port.readable.getReader();
        this.reader = reader;
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (this.reader !== reader || this.port !== port) break;
            if (done) {
              ended = true;
              break;
            }
            if (!value) continue;

            const fragments = decoder.decode(value, { stream: true }).split('\n');
            for (let i = 0; i < fragments.length; i++) {
              const fragment = fragments[i];
              if (buffer.length + fragment.length > MAX_BUFFER) {
                buffer = '';
                discardLine = true;
              }
              if (!discardLine) buffer += fragment;
              if (i === fragments.length - 1) break;

              const line = buffer.trim();
              buffer = '';
              discardLine = false;
              if (line) this._handleLine(line);
            }
          }
        } catch (err) {
          discardLine = true;
          if (!this._closing) this.emit('error', { message: err.message, error: err });
        } finally {
          if (this.reader === reader) {
            this.reader = null;
            reader.releaseLock();
          }
        }
      }

      if (generation === this._linkGeneration && !this._closing) this._handleLoss('READ_ENDED');
    }

    _checkStale() {
      if (!this.port) return;
      if (this.port.connected === false || !this.port.writable) {
        this._handleLoss('UNPLUGGED');
        return;
      }
      const silentMs = performance.now() - this.lastRxAt;
      if (!this.stale && silentMs > STALE_AFTER_MS) {
        this.stale = true;
        this._synchronized = false;
        this.emit('link', {
          ok: false,
          silentMs: Math.round(silentMs),
          wasActive: ACTIVE_STATES.includes(this.state),
          attempt: this.currentAttempt,
        });
      }
      if (!this._synchronized) this._probeStatus();
    }

    _probeStatus() {
      if (this._statusProbe || !this.port || !this.writer) return;
      const probe = this.getStatus();
      this._statusProbe = probe;
      probe.catch(error => this.trace('Status probe failed', { reason: error.reason })).finally(() => {
        if (this._statusProbe === probe) this._statusProbe = null;
      });
    }

    async _handleLoss(reason) {
      if (!this.port) return this._cleanup;

      const port = this.port;
      const reader = this.reader;
      const writer = this.writer;
      const readLoop = this._readLoopDone;
      const wasActive = ACTIVE_STATES.includes(this.state);
      const attempt = this.currentAttempt;

      this.port = null;
      this._linkGeneration++;
      this.reader = null;
      this.writer = null;
      this._readLoopDone = null;
      this._closing = true;
      clearInterval(this._watchdog);
      this._watchdog = null;
      this._synchronized = false;
      this._statusProbe = null;

      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new ElfSerialError(p.cmd, 'DISCONNECTED'));
      }
      this.pending.clear();
      this.lastLive = null;
      this._cleanup = this._closePort(port, reader, writer, readLoop);
      this._setState('DISCONNECTED');
      this.emit('disconnected', { reason, wasActive, attempt });

      try {
        await this._cleanup;
      } finally {
        this._cleanup = null;
        this._closing = false;
        this.stale = false;
      }

      if (reason === 'UNPLUGGED' || reason === 'READ_ENDED') this.autoConnect().catch(() => {});
    }

    async _closePort(port, reader, writer, readLoop) {
      const pending = [readLoop];
      for (const [stream, method] of [[reader, 'cancel'], [writer, 'abort']]) {
        if (!stream) continue;
        try {
          pending.push(stream[method]());
        } catch (error) {
          this.trace('Stream shutdown failed', { method, error: error.message });
        }
        try {
          stream.releaseLock();
        } catch (error) {
          this.trace('Stream unlock failed', { method, error: error.message });
        }
      }
      this.trace('Stream locks released', { reader: Boolean(reader), writer: Boolean(writer) });
      await this._waitForCleanup(Promise.allSettled(pending), 'Streams settled');
      await this._waitForCleanup(Promise.resolve().then(() => port.close()), 'Port close');
    }

    async _waitForCleanup(operation, label) {
      let timer;
      try {
        const outcome = await Promise.race([
          operation.then(() => 'complete', error => error.message),
          new Promise(resolve => { timer = setTimeout(() => resolve('timed out'), CLEANUP_TIMEOUT_MS); }),
        ]);
        this.trace(label, { outcome });
      } finally {
        clearTimeout(timer);
      }
    }

    // ------------------------------------------------------------------
    // Incoming messages
    // ------------------------------------------------------------------

    _handleLine(line) {
      // ESP32 boot ROM text and anything else that isn't JSON
      if (line[0] !== '{') {
        this.emit('raw', { line });
        return;
      }

      let msg;
      try {
        msg = JSON.parse(line);
      } catch (_) {
        this.emit('raw', { line });
        return;
      }
      if (!msg || typeof msg.type !== 'string') {
        this.emit('raw', { line });
        return;
      }

      if (msg.protocol !== 2 || typeof msg.boot_id !== 'string' || !/^[0-9a-f]{8}$/.test(msg.boot_id) ||
          !Number.isInteger(msg.seq) || msg.seq < 0 || msg.seq > UINT32_MAX) {
        if (msg.fw) this.emit('protocol-error', { firmware: msg.fw });
        return;
      }
      const pending = this.pending.get(msg.id);
      const statusReply = msg.type === 'ACK' && msg.cmd === 'GET_STATUS' && pending?.cmd === msg.cmd;
      if (msg.boot_id !== this.bootId) {
        if (this.retiredBoots.has(msg.boot_id)) return;
        if (this.bootId && !['BOOT', 'DEVICE_READY'].includes(msg.type) &&
            !(msg.type === 'ACK' && ['GET_STATUS', 'PING'].includes(msg.cmd) && this.pending.has(msg.id))) {
          this.emit('boot-mismatch', msg);
          this._probeStatus();
          return;
        }
        if (this.bootId) this.retiredBoots.add(this.bootId);
        this.bootId = msg.boot_id;
        this.lastSequence = null;
        this.lastLive = null;
        this._synchronized = false;
        this.currentAttempt = null;
      }
      const advance = (msg.seq - this.lastSequence) >>> 0;
      if (this.lastSequence !== null && (!advance || advance >= 0x80000000)) return;
      this.lastSequence = msg.seq;
      this.lastRxAt = performance.now();
      const synchronized = statusReply && DEVICE_STATES.includes(msg.state);
      const recovered = this.stale && synchronized;
      if (statusReply) this.trace('Protocol 2 status reply', {
        state: msg.state, bootId: msg.boot_id, previousBootId: this._lastVerifiedBoot, attempt: msg.attempt,
      });
      if (synchronized) {
        this._synchronized = true;
        this.stale = false;
        this._lastVerifiedBoot = msg.boot_id;
      }

      if (msg.type === 'ACK' || msg.type === 'NACK') this._settle(msg);
      if (msg.fw) this.firmware = msg.fw;
      if (msg.state) this.currentAttempt = msg.attempt || null;
      if (typeof msg.state === 'string') this._setState(msg.state);
      else if (msg.type === 'BOOT' || (msg.type === 'DEVICE_READY' && !this._synchronized)) this._setState('BOOT');

      if (msg.type === 'GAME_STARTED') {
        if (msg.limit_ms) this.limitMs = msg.limit_ms;
        this.lastLive = { elapsedMs: 0, at: performance.now() };
      } else if ((LIVE_EVENTS.includes(msg.type) || (msg.type === 'ACK' && msg.cmd === 'GET_STATUS')) &&
                 typeof msg.elapsed_ms === 'number') {
        this.lastLive = { elapsedMs: msg.elapsed_ms, at: performance.now() };
      } else if (RESULT_EVENTS.includes(msg.type) && msg.result) {
        this.lastLive = { elapsedMs: msg.elapsed_ms, at: performance.now() };
      }

      this.emit(msg.type, msg);
      this.emit('*', msg);

      if (recovered) this.emit('link', { ok: true });
      if (msg.type === 'DEVICE_READY') this._probeStatus();
      if (RESULT_EVENTS.includes(msg.type) && msg.result === true) this._handleResult(msg);
    }

    _setState(next) {
      const prev = this.state;
      const wasReady = this.ready;

      this.state = next;
      this.ready = !!this.port && this._synchronized && DEVICE_STATES.includes(next);
      if (next === 'STANDBY' || next === 'DISCONNECTED') this.currentAttempt = null;

      if (next !== prev) this.emit('state', { state: next, prev });
      if (this.ready !== wasReady) this.trace('Readiness changed', { ready: this.ready, state: next });
      if (this.ready && !wasReady) this.emit('ready', { state: next, firmware: this.firmware });
    }

    _settle(msg) {
      const p = this.pending.get(msg.id);
      if (!p || p.cmd !== msg.cmd) return;

      clearTimeout(p.timer);
      this.pending.delete(msg.id);

      if (msg.type === 'ACK') p.resolve(msg);
      else p.reject(new ElfSerialError(p.cmd, msg.reason || 'REJECTED'));
    }

    async _handleResult(msg) {
      const attempt = msg.attempt;
      if (!attempt) return;
      const resultKey = `${msg.boot_id}:${attempt}`;
      if (this.resultsInFlight.has(resultKey)) return;

      if (!this.resultsSaved.has(resultKey) && !this.resultHandler) {
        this.emit('result-error', {
          attempt,
          error: new Error('No result handler registered; call elfSerial.onResult().'),
        });
        return;
      }

      const result = {
        attempt,
        boot_id: msg.boot_id,
        finish_source: msg.finish_source,
        status: msg.status, // FINISHED | DNF | ABORTED
        elapsed_ms: msg.elapsed_ms,
        contacts: msg.contacts,
        penalties: msg.penalties,
        penalty_ms: msg.penalty_ms,
        adjusted_ms: msg.adjusted_ms,
        contact_duration_ms: msg.contact_duration_ms,
        seq: msg.seq,
      };

      this.resultsInFlight.add(resultKey);
      try {
        if (!this.resultsSaved.has(resultKey)) {
          await this.resultHandler(result);
          this.resultsSaved.add(resultKey);
        }
        if (this.bootId === msg.boot_id && this.port) {
          const reply = await this.ackResult(attempt);
          if (reply.boot_id === msg.boot_id) {
            this.emit('result-acknowledged', { attempt, bootId: reply.boot_id });
          }
        }
      } catch (error) {
        this.emit('result-error', { attempt, error });
      } finally {
        this.resultsInFlight.delete(resultKey);
      }
    }

    // ------------------------------------------------------------------
    // Commands
    // ------------------------------------------------------------------

    /** Send a command and resolve with its ACK, or reject with an ElfSerialError. */
    send(cmd, fields = {}, timeoutMs = ACK_TIMEOUT_MS) {
      const probe = cmd === 'PING' || cmd === 'GET_STATUS';
      if (!this.port || !this.writer) {
        if (probe) this.trace('Probe blocked before open', { cmd, opening: this._opening, closing: this._closing });
        return Promise.reject(new ElfSerialError(cmd, 'NOT_CONNECTED'));
      }
      if (!probe && !this.isOperational) return Promise.reject(new ElfSerialError(cmd, 'NOT_READY'));

      const id = this.nextId;
      this.nextId = this.nextId >= 1e9 ? 1 : this.nextId + 1;

      const line = JSON.stringify(Object.assign({}, fields, { protocol: 2, cmd, id })) + '\n';
      const bytes = this.encoder.encode(line);
      if (bytes.length > MAX_COMMAND_LENGTH) {
        return Promise.reject(new ElfSerialError(cmd, 'TOO_LONG'));
      }

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new ElfSerialError(cmd, 'TIMEOUT'));
        }, timeoutMs);

        this.pending.set(id, { cmd, resolve, reject, timer });

        if (probe) this.trace('Sending probe', { cmd, id });
        this.writer.write(bytes).catch((err) => {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(new ElfSerialError(cmd, 'WRITE_FAILED', err.message));
        });
      });
    }

    ping() {
      return this.send('PING');
    }

    /** Resolves with state, sensors, rules and any unsaved result. */
    getStatus() {
      return this.send('GET_STATUS');
    }

    async prepareGame(attempt, { limitMs, penaltyMs, continuousIntervalMs }) {
      const ack = await this.send('PREPARE_GAME', {
        attempt, limit_ms: limitMs, penalty_unit_ms: penaltyMs, continuous_interval_ms: continuousIntervalMs,
      });
      this.currentAttempt = attempt;
      if (ack.state === 'PREPARED') this.lastLive = null;
      this.limitMs = limitMs;
      return ack;
    }

    startGame(attempt = this.currentAttempt) {
      return this.send('START_GAME', { attempt });
    }

    finishGame(attempt, source) {
      return this.send('FINISH_GAME', { attempt, source });
    }

    abortGame(attempt = this.currentAttempt) {
      return this.send('ABORT_GAME', { attempt });
    }

    resetGame() {
      return this.send('RESET_GAME');
    }

    ackResult(attempt) {
      return this.send('RESULT_ACK', { attempt });
    }

    // ------------------------------------------------------------------
    // Display helper
    // ------------------------------------------------------------------

    /**
     * Elapsed time for the on-screen timer. Between ESP32 updates (every 200 ms)
     * it advances locally so the display runs smoothly; each update re-syncs it.
     * The value that gets saved always comes from the ESP32's final result.
     */
    liveElapsedMs() {
      if (!this.lastLive) return 0;
      if (this.state !== 'PLAYING') return this.lastLive.elapsedMs;
      const estimate = this.lastLive.elapsedMs + (performance.now() - this.lastLive.at);
      return Math.min(estimate, this.limitMs);
    }
  }

  global.ElfSerial = ElfSerial;
  global.ElfSerialError = ElfSerialError;
  global.elfSerial = new ElfSerial();
})(window);
