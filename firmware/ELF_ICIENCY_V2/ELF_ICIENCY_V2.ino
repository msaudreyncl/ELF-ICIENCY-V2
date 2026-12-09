/*
 * ELF-iciency Test
 * ESP32-Based Christmas Buzz Wire Game
 * Firmware v2.1.0 - integrated with the ELF-ICIENCY-V2 website
 *
 * Link:     USB serial, 115200 baud, newline-delimited JSON (one object per line)
 * Website -> ESP32:  {"cmd":"PREPARE_GAME","id":7,"attempt":"...", ...}
 * ESP32 -> Website:  {"type":"CONTACT_DETECTED","seq":42,"t_ms":123456,"attempt":"...", ...}
 * Every command is answered with an ACK or NACK carrying the same "id".
 *
 * The ESP32 is the source of truth for gameplay: timer, contacts, penalties, result.
 * The website is the source of truth for players, attempts, prizes and the leaderboard.
 *
 * Requires the ArduinoJson library v7
 * (Arduino IDE > Library Manager > "ArduinoJson" by Benoit Blanchon).
 *
 * Bench testing without the website: open Serial Monitor at 115200, set the
 * line ending to "Newline", and send for example:
 *   {"cmd":"GET_STATUS","id":1}
 *   {"cmd":"PREPARE_GAME","id":2,"attempt":"TEST-1"}
 * Touch and hold the physical START sensor until GO, then touch FINISH to end.
 *   {"cmd":"ABORT_GAME","id":4,"attempt":"TEST-1"}
 *   {"cmd":"RESULT_ACK","id":5,"attempt":"TEST-1"}
 *   {"cmd":"RESET_GAME","id":6}
 */

#include <ArduinoJson.h>

// ========================================
// PIN CONFIGURATION (team-tested standalone wiring)
// ========================================

const int NUM_LEDS = 12;

const int ledPins[NUM_LEDS] = {
  13, 14, 26, 4, 16, 17,
  5, 18, 19, 23, 22, 21
};

const int BUZZER_PIN = 27;
const int START_PIN = 25;
const int CONTACT_PIN = 32;
const int FINISH_PIN = 33;

// ========================================
// FIRMWARE / PROTOCOL
// ========================================

const char* FW_VERSION = "2.1.0";
const unsigned long BAUD_RATE = 115200;

const unsigned long HEARTBEAT_MS = 1000;      // longest silence allowed while idle
const unsigned long UPDATE_MS = 200;          // GAME_UPDATE rate during play
const unsigned long RESULT_RESEND_MS = 1000;  // resend final result until RESULT_ACK

// ========================================
// FIXED GAME TIMING
// ========================================

const unsigned long COUNTDOWN_MS = 3000;
const unsigned long WARNING_HOLD = 200;
const unsigned long DEBOUNCE_MS = 20;
const unsigned long BOOT_ALL_ON_MS = 2000;
const unsigned long BOOT_ANIM_MS = 4400;
const unsigned long RESULTS_HOLD_MS = 5000;

// ========================================
// OFFICIAL GAME RULES
// PREPARE_GAME may state these values, which are fixed for official play.
// ========================================

const unsigned long DEFAULT_LIMIT_MS = 90000;
const unsigned long DEFAULT_PENALTY_MS = 5000;
const unsigned long CONTINUOUS_INTERVAL_MS = 2000;

// ========================================
// DSP CONFIGURATION (unchanged)
// ========================================

const int FILTER_SIZE = 10;
const unsigned long SAMPLE_INTERVAL = 2;

int samples[FILTER_SIZE] = {0};
int sampleIndex = 0;
int sampleSum = 0;

float filteredSignal = 0;

bool contactDetected = false;
bool previousContact = false;

unsigned long lastSampleTime = 0;
unsigned long lastContactTime = 0;

unsigned long contactStartTime = 0;
unsigned long totalContactDuration = 0;

bool contactTiming = false;

// ========================================
// TYPES
// ========================================

enum GameState {
  BOOT,
  STANDBY,         // idle, no attempt prepared
  PREPARED,
  COUNTDOWN,
  PLAYING,
  SUCCESS,
  TIMEOUT,
  ABORTED,
  RESULTS
};

enum EndStatus {
  END_FINISHED,
  END_DNF,
  END_ABORTED
};

struct Sensor {
  int pin;
  bool rawState;
  bool stableState;
  unsigned long lastChange;
};

struct GameResult {
  bool pending = false;
  char attempt[40] = "";
  const char* status = "";
  const char* eventType = "";
  unsigned long elapsedMs = 0;
  unsigned long penaltyMs = 0;
  unsigned long adjustedMs = 0;
  unsigned long contactDurationMs = 0;
  int contacts = 0;
  int penalties = 0;
  const char* finishSource = nullptr;
  unsigned long lastSent = 0;
  int sendCount = 0;
};

// ========================================
// GAME STATE VARIABLES
// ========================================

GameState gameState = BOOT;

unsigned long stateStartTime = 0;
unsigned long gameStartTime = 0;
unsigned long elapsedTime = 0;
unsigned long lastUpdateTime = 0;

int contactCount = 0;    // every validated contact
int penaltyCount = 0;    // initial and recurring penalty units
unsigned long nextPenaltyElapsed = 0;
int lastCountdown = -1;

bool hasContact = false;
bool startArmed = false;
bool finishArmed = false;

Sensor startSensor = {START_PIN, HIGH, HIGH, 0};
Sensor finishSensor = {FINISH_PIN, HIGH, HIGH, 0};

char currentAttempt[40] = "";
GameResult lastResult;


// Protocol state
uint32_t txSeq = 0;
char bootId[9];
constexpr size_t TX_SLOTS = 24;
constexpr size_t TX_LINE = 640;
char txLines[TX_SLOTS][TX_LINE];
size_t txLengths[TX_SLOTS];
size_t txHead = 0, txCount = 0, txOffset = 0;
unsigned long lastTxTime = 0;

char lineBuf[256];
size_t lineLen = 0;
bool lineOverflow = false;

// ========================================
// STATE NAMES
// ========================================

const char* stateName(GameState s) {
  switch (s) {
    case BOOT:           return "BOOT";
    case STANDBY:        return "STANDBY";
    case PREPARED:       return "PREPARED";
    case COUNTDOWN:      return "COUNTDOWN";
    case PLAYING:        return "PLAYING";
    case SUCCESS:        return "FINISHED";
    case TIMEOUT:        return "TIMEOUT";
    case ABORTED:        return "ABORTED";
    case RESULTS:        return "RESULTS";
  }
  return "UNKNOWN";
}

bool isPrePlayState(GameState s) { return s == PREPARED || s == COUNTDOWN; }

// ========================================
// PROTOCOL OUTPUT
// ========================================

void beginEvent(JsonDocument& doc, const char* type) {
  doc["type"] = type;
  doc["protocol"] = 2;
  doc["boot_id"] = bootId;
  doc["seq"] = ++txSeq;
  doc["t_ms"] = millis();

  if (currentAttempt[0] != '\0') {
    doc["attempt"] = currentAttempt;
  }
}

void sendDoc(JsonDocument& doc) {
  if (txCount == TX_SLOTS) return;
  size_t slot = (txHead + txCount) % TX_SLOTS;
  size_t length = serializeJson(doc, txLines[slot], TX_LINE);
  if (length >= TX_LINE - 1) return;
  txLines[slot][length] = '\n';
  txLengths[slot] = length + 1;
  txCount++;
  lastTxTime = millis();
}

void flushSerialOutput() {
  if (!txCount) return;
  size_t length = min((size_t)Serial.availableForWrite(), txLengths[txHead] - txOffset);
  if (!length) return;
  txOffset += Serial.write(reinterpret_cast<const uint8_t*>(txLines[txHead] + txOffset), length);
  if (txOffset == txLengths[txHead]) {
    txOffset = 0;
    txHead = (txHead + 1) % TX_SLOTS;
    txCount--;
  }
}

void sendEvent(const char* type) {
  JsonDocument doc;
  beginEvent(doc, type);
  sendDoc(doc);
}

void beginReply(JsonDocument& doc, bool ok,
                const char* cmd, long id) {
  beginEvent(doc, ok ? "ACK" : "NACK");
  doc["cmd"] = cmd;
  doc["id"] = id;
}

void sendAck(const char* cmd, long id) {
  JsonDocument doc;
  beginReply(doc, true, cmd, id);
  doc["state"] = stateName(gameState);
  sendDoc(doc);
}

void sendNack(const char* cmd, long id, const char* reason) {
  JsonDocument doc;
  beginReply(doc, false, cmd, id);
  doc["reason"] = reason;
  doc["state"] = stateName(gameState);
  sendDoc(doc);
}

void sendSensorEvent(const char* sensor, bool touched) {
  JsonDocument doc;
  beginEvent(doc, "SENSOR");
  doc["sensor"] = sensor;
  doc["touched"] = touched;
  sendDoc(doc);
}

void sendHeartbeat() {
  JsonDocument doc;
  beginEvent(doc, "HEARTBEAT");
  doc["state"] = stateName(gameState);
  sendDoc(doc);
}

// ========================================
// SENSOR DEBOUNCING
// Returns true when the stable state changes.
// ========================================

bool updateSensor(Sensor &sensor, unsigned long now) {
  bool reading = digitalRead(sensor.pin);
  if (reading != sensor.rawState) {
    sensor.rawState = reading;
    sensor.lastChange = now;
  }

  if (now - sensor.lastChange >= DEBOUNCE_MS && sensor.stableState != reading) {
    sensor.stableState = reading;
    return true;
  }
  return false;
}

bool sensorReleased(const Sensor &sensor, unsigned long now) {
  return sensor.stableState == HIGH && sensor.rawState == HIGH &&
    now - sensor.lastChange >= DEBOUNCE_MS;
}

// ========================================
// LED CONTROL
// ========================================

void setAllLEDs(bool state) {
  for (int i = 0; i < NUM_LEDS; i++) {
    digitalWrite(ledPins[i], state);
  }
}

void redLEDs() {
  for (int i = 0; i < NUM_LEDS; i++) {
    digitalWrite(ledPins[i], i % 2 == 0);
  }
}

void greenLEDs() {
  for (int i = 0; i < NUM_LEDS; i++) {
    digitalWrite(ledPins[i], i % 2 != 0);
  }
}

void runningLights(unsigned long t, int speed, int trail) {

  int position = (t / speed) % NUM_LEDS;

  for (int i = 0; i < NUM_LEDS; i++) {
    int distance = (i - position + NUM_LEDS) % NUM_LEDS;
    digitalWrite(ledPins[i], distance < trail);
  }
}

void greenRunningLights(unsigned long t, int speed, int trail) {

  int position = (t / speed) % 6;

  for (int i = 0; i < NUM_LEDS; i++) {
    int distance = (i / 2 - position + 6) % 6;
    bool on = (i % 2 != 0) && (distance < trail);
    digitalWrite(ledPins[i], on);
  }
}

void redRunningLights(unsigned long t, int speed, int trail) {

  int position = (t / speed) % 6;

  for (int i = 0; i < NUM_LEDS; i++) {
    int distance = (i / 2 - position + 6) % 6;
    bool on = (i % 2 == 0) && (distance < trail);
    digitalWrite(ledPins[i], on);
  }
}

void countdownLights(int number) {

  int activeRedLEDs = (4 - number) * 2;

  for (int i = 0; i < NUM_LEDS; i++) {
    bool on = (i % 2 == 0) && (i / 2 < activeRedLEDs);
    digitalWrite(ledPins[i], on);
  }
}

// ========================================
// DSP MOVING AVERAGE FILTER (unchanged logic)
// Returns true when the validated contact state changes.
// ========================================

bool updateContactFilter(unsigned long now) {

  if (now - lastSampleTime < SAMPLE_INTERVAL) {
    return false;
  }

  lastSampleTime = now;

  int rawSignal = digitalRead(CONTACT_PIN) == LOW ? 1 : 0;

  sampleSum -= samples[sampleIndex];
  samples[sampleIndex] = rawSignal;
  sampleSum += rawSignal;
  sampleIndex = (sampleIndex + 1) % FILTER_SIZE;

  filteredSignal = (float)sampleSum / FILTER_SIZE;

  bool oldContact = contactDetected;
  if (filteredSignal >= 0.7) {
    contactDetected = true;
  }
  else if (filteredSignal <= 0.3) {
    contactDetected = false;
  }
  return oldContact != contactDetected;
}

// ========================================
// GAME STATE CONTROL
// ========================================

void changeState(GameState newState) {

  gameState = newState;
  stateStartTime = millis();

  digitalWrite(BUZZER_PIN, LOW);

  if (newState == STANDBY) {
    currentAttempt[0] = '\0';
    startArmed = false;
  }

  JsonDocument doc;
  beginEvent(doc, "STATE");
  doc["state"] = stateName(newState);
  sendDoc(doc);
}

void resetRound() {

  contactCount = 0;
  penaltyCount = 0;
  nextPenaltyElapsed = 0;

  elapsedTime = 0;
  totalContactDuration = 0;

  contactTiming = false;
  previousContact = false;
  hasContact = false;
  finishArmed = false;

  lastCountdown = -1;
}

void startTimer(unsigned long now) {
  gameStartTime = lastUpdateTime = now;
  elapsedTime = 0;
  finishArmed = sensorReleased(finishSensor, now);
  changeState(PLAYING);
  sendEvent("GO");
  JsonDocument doc;
  beginEvent(doc, "GAME_STARTED");
  doc["elapsed_ms"] = 0;
  doc["limit_ms"] = DEFAULT_LIMIT_MS;
  sendDoc(doc);
}

void sendResult() {

  JsonDocument doc;
  beginEvent(doc, lastResult.eventType);

  doc["attempt"] = lastResult.attempt;
  doc["result"] = true;
  doc["started"] = true;
  doc["status"] = lastResult.status;
  doc["elapsed_ms"] = lastResult.elapsedMs;
  doc["contacts"] = lastResult.contacts;
  doc["penalties"] = lastResult.penalties;
  doc["penalty_ms"] = lastResult.penaltyMs;
  doc["adjusted_ms"] = lastResult.adjustedMs;
  doc["contact_duration_ms"] = lastResult.contactDurationMs;
  if (lastResult.finishSource) doc["finish_source"] = lastResult.finishSource;
  doc["resend"] = lastResult.sendCount;

  sendDoc(doc);

  lastResult.lastSent = millis();
  lastResult.sendCount++;
}

void endGame(EndStatus status, unsigned long now, const char* source) {
  elapsedTime = min(now - gameStartTime, DEFAULT_LIMIT_MS);
  if (contactTiming) {
    totalContactDuration += elapsedTime - contactStartTime;
    contactTiming = false;
  }

  digitalWrite(BUZZER_PIN, LOW);

  lastResult.pending = true;
  strlcpy(lastResult.attempt, currentAttempt, sizeof(lastResult.attempt));

  switch (status) {
    case END_FINISHED:
      lastResult.status = "FINISHED";
      lastResult.eventType = "GAME_FINISHED";
      break;
    case END_DNF:
      lastResult.status = "DNF";
      lastResult.eventType = "GAME_TIMEOUT";
      break;
    case END_ABORTED:
      lastResult.status = "ABORTED";
      lastResult.eventType = "GAME_ABORTED";
      break;
  }

  lastResult.finishSource = source;
  lastResult.elapsedMs = elapsedTime;
  lastResult.contacts = contactCount;
  lastResult.penalties = penaltyCount;
  lastResult.penaltyMs = penaltyCount * DEFAULT_PENALTY_MS;
  lastResult.adjustedMs = elapsedTime + lastResult.penaltyMs;
  lastResult.contactDurationMs = totalContactDuration;
  lastResult.sendCount = 0;

  // Prize eligibility is decided by the website, not here.
  sendResult();

  if (status == END_FINISHED) {
    changeState(SUCCESS);
  }
  else if (status == END_DNF) {
    changeState(TIMEOUT);
  }
  else {
    changeState(ABORTED);
  }
}

// ========================================
// GAMEPLAY
// ========================================

void sendPenalty(const char* reason, unsigned long elapsed) {
  JsonDocument doc;
  beginEvent(doc, "PENALTY_ADDED");
  doc["reason"] = reason;
  doc["elapsed_ms"] = elapsed;
  doc["contacts"] = contactCount;
  doc["penalties"] = penaltyCount;
  doc["penalty_ms"] = penaltyCount * DEFAULT_PENALTY_MS;
  sendDoc(doc);
}

void handleContacts(unsigned long now, bool terminal) {
  unsigned long elapsed = min(now - gameStartTime, DEFAULT_LIMIT_MS);
  // Only penalties earned before a terminal instant count.
  while (contactTiming && (terminal ? nextPenaltyElapsed < elapsed : nextPenaltyElapsed <= elapsed)) {
    penaltyCount++;
    sendPenalty("CONTINUOUS_2S", nextPenaltyElapsed);
    nextPenaltyElapsed += CONTINUOUS_INTERVAL_MS;
  }
  if (terminal || contactDetected == previousContact) return;
  hasContact = true;
  lastContactTime = now;
  previousContact = contactDetected;
  JsonDocument doc;
  if (contactDetected) {
    contactCount++;
    penaltyCount++;
    contactStartTime = elapsed;
    nextPenaltyElapsed = elapsed + CONTINUOUS_INTERVAL_MS;
    contactTiming = true;
    beginEvent(doc, "CONTACT_DETECTED");
  } else {
    unsigned long duration = elapsed - contactStartTime;
    totalContactDuration += duration;
    contactTiming = false;
    beginEvent(doc, "CONTACT_RELEASED");
    doc["duration_ms"] = duration;
  }
  doc["elapsed_ms"] = elapsed;
  doc["contacts"] = contactCount;
  doc["penalties"] = penaltyCount;
  doc["penalty_ms"] = penaltyCount * DEFAULT_PENALTY_MS;
  sendDoc(doc);
  if (contactDetected) sendPenalty("INITIAL_CONTACT", elapsed);
}

void serviceGameplay(unsigned long now) {
  if (gameState != PLAYING) return;
  unsigned long elapsed = now - gameStartTime;
  if (elapsed >= DEFAULT_LIMIT_MS) {
    handleContacts(now, true);
    endGame(END_DNF, now, nullptr);
    return;
  }

  if (sensorReleased(finishSensor, now)) {
    finishArmed = true;
  }
  // Sensor validation shares this loop timestamp. FINISH wins over a new
  // obstacle contact validated on the same pass.
  if (finishArmed && finishSensor.stableState == LOW) {
    handleContacts(now, true);
    endGame(END_FINISHED, now, "SENSOR");
    return;
  }

  handleContacts(now, false);
}

void updatePlayingFeedback(unsigned long now) {

  // Red LEDs and buzzer override other animations
  bool warning = contactDetected ||
    (hasContact && now - lastContactTime < WARNING_HOLD);

  if (warning) {
    redLEDs();
    digitalWrite(BUZZER_PIN, HIGH);
    return;
  }

  digitalWrite(BUZZER_PIN, LOW);

  unsigned long remaining = DEFAULT_LIMIT_MS - elapsedTime;

  if (remaining <= 10000) {
    int speed = 60 + (remaining * 140 / 10000);
    greenRunningLights(elapsedTime, speed, 2);
  }
  else {
    greenLEDs();
  }
}

void sendGameUpdate() {

  unsigned long penaltyMs = penaltyCount * DEFAULT_PENALTY_MS;

  JsonDocument doc;
  beginEvent(doc, "GAME_UPDATE");
  doc["elapsed_ms"] = elapsedTime;
  doc["remaining_ms"] =
    elapsedTime >= DEFAULT_LIMIT_MS ? 0UL : DEFAULT_LIMIT_MS - elapsedTime;
  doc["contacts"] = contactCount;
  doc["penalties"] = penaltyCount;
  doc["penalty_ms"] = penaltyMs;
  doc["adjusted_ms"] = elapsedTime + penaltyMs;
  doc["touching"] = contactDetected;
  sendDoc(doc);
}

// ========================================
// STATUS REPORT
// ========================================

void fillStatus(JsonDocument& doc) {

  doc["fw"] = FW_VERSION;
  doc["uptime_ms"] = millis();

  JsonObject sensors = doc["sensors"].to<JsonObject>();
  sensors["start"] = startSensor.stableState == LOW;
  sensors["obstacle"] = contactDetected;
  sensors["finish"] = finishSensor.stableState == LOW;
  sensors["filtered"] = filteredSignal;
  if (gameState == PREPARED) doc["start_armed"] = startArmed;

  JsonObject rules = doc["rules"].to<JsonObject>();
  rules["limit_ms"] = DEFAULT_LIMIT_MS;
  rules["penalty_unit_ms"] = DEFAULT_PENALTY_MS;
  rules["continuous_interval_ms"] = CONTINUOUS_INTERVAL_MS;

  if (gameState == COUNTDOWN) {
    unsigned long elapsed = min(millis() - stateStartTime, COUNTDOWN_MS);
    doc["go_in_ms"] = COUNTDOWN_MS - elapsed;
    doc["value"] = (COUNTDOWN_MS - elapsed + 999) / 1000;
  }
  if (gameState == PLAYING) {
    doc["elapsed_ms"] = min(millis() - gameStartTime, DEFAULT_LIMIT_MS);
    doc["contacts"] = contactCount;
    doc["penalties"] = penaltyCount;
    doc["penalty_ms"] = penaltyCount * DEFAULT_PENALTY_MS;
  }

  if (lastResult.pending) {
    doc["pending_result"] = lastResult.attempt;
  }
  else {
    doc["pending_result"] = nullptr;
  }
}

// ========================================
// COMMANDS FROM THE WEBSITE
// ========================================

void cmdPing(long id) {
  JsonDocument doc;
  beginReply(doc, true, "PING", id);
  doc["state"] = stateName(gameState);
  doc["fw"] = FW_VERSION;
  sendDoc(doc);
}

void cmdStatus(long id) {
  JsonDocument doc;
  beginReply(doc, true, "GET_STATUS", id);
  doc["state"] = stateName(gameState);
  fillStatus(doc);
  sendDoc(doc);
  if (lastResult.pending) sendResult();
}

void cmdPrepare(JsonDocument& cmd, long id, unsigned long now) {
  const char* C = "PREPARE_GAME";
  const char* attempt = cmd["attempt"] | "";
  if (gameState == BOOT) return sendNack(C, id, "BOOTING");
  if (lastResult.pending) return sendNack(C, id, "RESULT_NOT_ACKED");
  if (gameState != STANDBY && gameState != PREPARED && gameState != COUNTDOWN && gameState != PLAYING) {
    return sendNack(C, id, "BUSY");
  }
  if (gameState != STANDBY && strcmp(attempt, currentAttempt) != 0) return sendNack(C, id, "BUSY");
  if (!attempt[0] || strlen(attempt) >= sizeof(currentAttempt) ||
      strspn(attempt, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-") != strlen(attempt) ||
      strcmp(attempt, lastResult.attempt) == 0) return sendNack(C, id, "BAD_ATTEMPT");
  if ((!cmd["limit_ms"].isNull() && cmd["limit_ms"].as<unsigned long>() != DEFAULT_LIMIT_MS) ||
      (!cmd["penalty_unit_ms"].isNull() && cmd["penalty_unit_ms"].as<unsigned long>() != DEFAULT_PENALTY_MS) ||
      (!cmd["continuous_interval_ms"].isNull() && cmd["continuous_interval_ms"].as<unsigned long>() != CONTINUOUS_INTERVAL_MS)) {
    return sendNack(C, id, "BAD_CONFIG");
  }
  if (gameState != STANDBY) return sendAck(C, id);
  strlcpy(currentAttempt, attempt, sizeof(currentAttempt));
  resetRound();
  startArmed = sensorReleased(startSensor, now);
  // Authorization keeps the same running lights and animation phase as standby.
  gameState = PREPARED;
  sendAck(C, id);
}

void cmdAbort(JsonDocument& cmd, long id, unsigned long now) {
  const char* C = "ABORT_GAME";
  const char* attempt = cmd["attempt"] | "";
  if (!attempt[0] || strcmp(attempt, currentAttempt) != 0) return sendNack(C, id, "ATTEMPT_MISMATCH");
  if (gameState == PLAYING) {
    endGame(END_ABORTED, now, nullptr);
  } else if (isPrePlayState(gameState)) {
    JsonDocument doc;
    beginEvent(doc, "GAME_ABORTED");
    doc["result"] = false;
    doc["started"] = false;
    sendDoc(doc);
    changeState(STANDBY);
  } else return sendNack(C, id, "NOTHING_TO_ABORT");
  sendAck(C, id);
}

void cmdReset(long id) {
  const char* C = "RESET_GAME";
  if (gameState == BOOT) return sendNack(C, id, "BOOTING");
  if (lastResult.pending) return sendNack(C, id, "RESULT_NOT_ACKED");
  if (gameState != STANDBY && gameState != PREPARED) return sendNack(C, id, "BUSY");
  setAllLEDs(false);
  changeState(STANDBY);
  sendAck(C, id);
}

void cmdResultAck(JsonDocument& cmd, long id) {

  const char* C = "RESULT_ACK";
  const char* attempt = cmd["attempt"] | "";

  // Idempotent: acknowledging the same result twice is fine
  if (attempt[0] == '\0' || strcmp(attempt, lastResult.attempt) != 0) {
    sendNack(C, id, "UNKNOWN_ATTEMPT");
    return;
  }

  lastResult.pending = false;
  sendAck(C, id);
}

void handleCommandLine(const char* line, unsigned long now) {

  JsonDocument cmd;
  DeserializationError err = deserializeJson(cmd, line);

  if (err) {
    sendNack("?", 0, "BAD_JSON");
    return;
  }

  const char* name = cmd["cmd"] | "";
  long id = cmd["id"] | 0L;

  if (strcmp(name, "PING") == 0)              cmdPing(id);
  else if (strcmp(name, "GET_STATUS") == 0)   cmdStatus(id);
  else if (strcmp(name, "PREPARE_GAME") == 0) cmdPrepare(cmd, id, now);
  else if (strcmp(name, "ABORT_GAME") == 0)   cmdAbort(cmd, id, now);
  else if (strcmp(name, "RESET_GAME") == 0)   cmdReset(id);
  else if (strcmp(name, "RESULT_ACK") == 0)   cmdResultAck(cmd, id);
  else sendNack(name[0] ? name : "?", id, "UNKNOWN_CMD");
}

// Non-blocking line reader: never waits for a full line
void readSerial(unsigned long now) {

  for (int budget = 0; budget < 32 && Serial.available() > 0; budget++) {

    char c = Serial.read();

    if (c == '\r') {
      continue;
    }

    if (c == '\n') {

      if (lineOverflow) {
        sendNack("?", 0, "LINE_TOO_LONG");
      }
      else if (lineLen > 0) {
        lineBuf[lineLen] = '\0';
        handleCommandLine(lineBuf, now);
      }

      lineLen = 0;
      lineOverflow = false;
    }
    else if (lineLen < sizeof(lineBuf) - 1) {
      lineBuf[lineLen++] = c;
    }
    else {
      lineOverflow = true;
    }
  }
}

// ========================================
// SETUP
// ========================================

void setup() {

  snprintf(bootId, sizeof(bootId), "%08lx", (unsigned long)esp_random());
  Serial.setRxBufferSize(512);
  Serial.begin(BAUD_RATE);

  for (int i = 0; i < NUM_LEDS; i++) {
    pinMode(ledPins[i], OUTPUT);
    digitalWrite(ledPins[i], LOW);
  }

  pinMode(BUZZER_PIN, OUTPUT);

  pinMode(START_PIN, INPUT_PULLUP);
  pinMode(CONTACT_PIN, INPUT_PULLUP);
  pinMode(FINISH_PIN, INPUT_PULLUP);

  digitalWrite(BUZZER_PIN, LOW);

  JsonDocument doc;
  beginEvent(doc, "BOOT");
  doc["fw"] = FW_VERSION;
  sendDoc(doc);

  changeState(BOOT);
}

// ========================================
// MAIN LOOP
// ========================================

void loop() {

  unsigned long now = millis();

  bool startChanged = updateSensor(startSensor, now);
  bool finishChanged = updateSensor(finishSensor, now);
  bool obstacleChanged = updateContactFilter(now);
  if (startChanged) sendSensorEvent("START", startSensor.stableState == LOW);
  if (finishChanged) sendSensorEvent("FINISH", finishSensor.stableState == LOW);
  if (gameState != PLAYING && obstacleChanged) sendSensorEvent("OBSTACLE", contactDetected);
  unsigned long stateElapsed = now - stateStartTime;

  switch (gameState) {

    // ====================================
    // SYSTEM STARTUP
    // ====================================

    case BOOT:

      if (stateElapsed < BOOT_ALL_ON_MS) {
        setAllLEDs(true);
      }
      else if (stateElapsed < BOOT_ANIM_MS) {
        runningLights(stateElapsed - BOOT_ALL_ON_MS, 100, 3);
      }
      else {
        changeState(STANDBY);

        JsonDocument doc;
        beginEvent(doc, "DEVICE_READY");
        doc["fw"] = FW_VERSION;
        sendDoc(doc);
      }

      break;

    // ====================================
    // STANDBY: waiting for the website
    // ====================================

    case STANDBY:

      runningLights(stateElapsed, 150, 3);
      break;

    // ====================================
    // PREPARED: waiting for ring at START
    // ====================================

    case PREPARED:
      runningLights(stateElapsed, 150, 3);
      if (sensorReleased(startSensor, now)) {
        startArmed = true;
      }
      if (startArmed && startSensor.stableState == LOW) {
        startArmed = false;
        lastCountdown = -1;
        changeState(COUNTDOWN);
      }
      break;

    case COUNTDOWN: {
      if (startSensor.stableState == HIGH) {
        startArmed = true;
        sendEvent("FALSE_START");
        changeState(PREPARED);
        break;
      }
      if (stateElapsed >= COUNTDOWN_MS) {
        startTimer(now);
        handleContacts(now, false);
        updatePlayingFeedback(now);
        break;
      }
      int countdown = 3 - (stateElapsed / 1000);
      countdownLights(countdown);
      if (countdown != lastCountdown) {
        JsonDocument doc;
        beginEvent(doc, "COUNTDOWN");
        doc["value"] = countdown;
        doc["go_in_ms"] = COUNTDOWN_MS - stateElapsed;
        sendDoc(doc);
        lastCountdown = countdown;
      }
      digitalWrite(BUZZER_PIN, stateElapsed % 1000 < 80);
      break;
    }

    case PLAYING:
      serviceGameplay(now);
      if (gameState != PLAYING) break;
      elapsedTime = now - gameStartTime;
      updatePlayingFeedback(now);
      if (now - lastUpdateTime >= UPDATE_MS) {
        lastUpdateTime = now;
        sendGameUpdate();
      }
      break;

    case SUCCESS:

      if (stateElapsed < 2400) {
        greenRunningLights(stateElapsed, 100, 3);
        digitalWrite(BUZZER_PIN,
                     stateElapsed < 600 && stateElapsed % 200 < 80);
      }
      else if (stateElapsed < 4200) {
        digitalWrite(BUZZER_PIN, LOW);
        setAllLEDs((stateElapsed / 300) % 2 == 0);
      }
      else {
        changeState(RESULTS);
      }

      break;

    // ====================================
    // TIMEOUT ANIMATION
    // ====================================

    case TIMEOUT:

      if (stateElapsed < 1200) {
        redRunningLights(stateElapsed, 100, 3);
        digitalWrite(BUZZER_PIN, stateElapsed < 400);
      }
      else if (stateElapsed < 3000) {
        digitalWrite(BUZZER_PIN, LOW);

        if ((stateElapsed / 300) % 2 == 0) {
          redLEDs();
        }
        else {
          setAllLEDs(false);
        }
      }
      else {
        changeState(RESULTS);
      }

      break;

    // ====================================
    // ABORTED GAME
    // ====================================

    case ABORTED:

      setAllLEDs(false);

      if (stateElapsed >= 1000) {
        changeState(RESULTS);
      }

      break;

    // ====================================
    // RESULTS
    // ====================================

    case RESULTS:

      setAllLEDs(true);

      if (stateElapsed >= RESULTS_HOLD_MS) {
        changeState(STANDBY);
      }

      break;
  }

  // ====================================
  // BACKGROUND PROTOCOL TASKS
  // ====================================

  readSerial(now);
  flushSerialOutput();
  now = millis();

  // Keep resending the final result until the website confirms it is saved
  if (lastResult.pending &&
      now - lastResult.lastSent >= RESULT_RESEND_MS) {
    sendResult();
  }

  // Never stay silent longer than HEARTBEAT_MS, so the website can detect a lost link
  if (now - lastTxTime >= HEARTBEAT_MS) {
    sendHeartbeat();
  }
}
