
/*
 * ELF-iciency Test
 * ESP32-Based Christmas Buzz Wire Game
 * Standalone Hardware Testing Version
 * No website integration
 * No LED driver ICs
 */

// ========================================
// PIN CONFIGURATION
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
// GAME CONFIGURATION
// ========================================

const unsigned long GAME_LIMIT = 90000;
const unsigned long PENALTY_MS = 5000;
const unsigned long COUNTDOWN_MS = 3000;
const unsigned long WARNING_HOLD = 200;
const unsigned long DEBOUNCE_MS = 20;

// ========================================
// DSP CONFIGURATION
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
// GAME STATES
// ========================================

enum GameState {
  BOOT,
  STANDBY,
  COUNTDOWN,
  PLAYING,
  SUCCESS,
  TIMEOUT,
  ABORTED,
  RESULTS
};

GameState gameState = BOOT;

unsigned long stateStartTime = 0;
unsigned long gameStartTime = 0;
unsigned long elapsedTime = 0;
unsigned long lastStatusTime = 0;

int contactCount = 0;
int lastCountdown = -1;

bool startArmed = false;
bool finishArmed = false;
bool hasContact = false;
bool manualStart = false;

// ========================================
// SENSOR DEBOUNCING
// ========================================

struct Sensor {
  int pin;
  bool rawState;
  bool stableState;
  unsigned long lastChange;
};

Sensor startSensor = {
  START_PIN, HIGH, HIGH, 0
};

Sensor finishSensor = {
  FINISH_PIN, HIGH, HIGH, 0
};

void updateSensor(Sensor &sensor,
                  unsigned long now) {

  bool reading = digitalRead(sensor.pin);

  if (reading != sensor.rawState) {
    sensor.rawState = reading;
    sensor.lastChange = now;
  }

  if (now - sensor.lastChange >= DEBOUNCE_MS) {

    if (sensor.stableState != reading) {

      sensor.stableState = reading;

      Serial.print(
        sensor.pin == START_PIN ?
        "START SENSOR: " :
        "FINISH SENSOR: "
      );

      Serial.println(
        reading == LOW ?
        "TOUCHED" : "RELEASED"
      );
    }
  }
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

// Clockwise running lights

void runningLights(unsigned long t,
                   int speed,
                   int trail) {

  int position = (t / speed) % NUM_LEDS;

  for (int i = 0; i < NUM_LEDS; i++) {

    int distance =
      (i - position + NUM_LEDS) % NUM_LEDS;

    digitalWrite(
      ledPins[i], distance < trail
    );
  }
}

// Green running lights

void greenRunningLights(unsigned long t,
                        int speed,
                        int trail) {

  int position = (t / speed) % 6;

  for (int i = 0; i < NUM_LEDS; i++) {

    int distance =
      (i / 2 - position + 6) % 6;

    bool on =
      (i % 2 != 0) && (distance < trail);

    digitalWrite(ledPins[i], on);
  }
}

// Red running lights

void redRunningLights(unsigned long t,
                      int speed,
                      int trail) {

  int position = (t / speed) % 6;

  for (int i = 0; i < NUM_LEDS; i++) {

    int distance =
      (i / 2 - position + 6) % 6;

    bool on =
      (i % 2 == 0) && (distance < trail);

    digitalWrite(ledPins[i], on);
  }
}

// Countdown animation

void countdownLights(int number) {

  int activeRedLEDs = (4 - number) * 2;

  for (int i = 0; i < NUM_LEDS; i++) {

    bool on =
      (i % 2 == 0) &&
      (i / 2 < activeRedLEDs);

    digitalWrite(ledPins[i], on);
  }
}

// ========================================
// DSP MOVING AVERAGE FILTER
// ========================================

void updateContactFilter(unsigned long now) {

  if (now - lastSampleTime < SAMPLE_INTERVAL) {
    return;
  }

  lastSampleTime = now;

  int rawSignal =
    digitalRead(CONTACT_PIN) == LOW ? 1 : 0;

  sampleSum -= samples[sampleIndex];

  samples[sampleIndex] = rawSignal;

  sampleSum += rawSignal;

  sampleIndex =
    (sampleIndex + 1) % FILTER_SIZE;

  filteredSignal =
    (float)sampleSum / FILTER_SIZE;

  bool oldContact = contactDetected;

  // Hysteresis thresholding

  if (filteredSignal >= 0.7) {
    contactDetected = true;
  }
  else if (filteredSignal <= 0.3) {
    contactDetected = false;
  }

  // Sensor diagnostics outside gameplay

  if (gameState != PLAYING &&
      oldContact != contactDetected) {

    Serial.println(
      contactDetected ?
      "OBSTACLE SENSOR: TOUCHED" :
      "OBSTACLE SENSOR: RELEASED"
    );
  }
}

// ========================================
// SERIAL MONITOR HELP
// ========================================

void printHelp() {

  Serial.println();
  Serial.println("================================");
  Serial.println(" ELF-ICIENCY HARDWARE TEST MODE ");
  Serial.println("================================");
  Serial.println("S - Start game manually");
  Serial.println("F - Finish game manually");
  Serial.println("A - Abort current game");
  Serial.println("R - Reset to standby");
  Serial.println("T - Check sensor readings");
  Serial.println("H - Show commands");
  Serial.println("================================");
  Serial.println();
}

void printSensorStatus() {

  Serial.println();
  Serial.println("----- SENSOR STATUS -----");

  Serial.print("START: ");
  Serial.println(
    startSensor.stableState == LOW ?
    "TOUCHED" : "RELEASED"
  );

  Serial.print("OBSTACLE: ");
  Serial.println(
    contactDetected ?
    "TOUCHED" : "RELEASED"
  );

  Serial.print("FINISH: ");
  Serial.println(
    finishSensor.stableState == LOW ?
    "TOUCHED" : "RELEASED"
  );

  Serial.print("Filtered signal: ");
  Serial.println(filteredSignal, 2);

  Serial.println("-------------------------");
}

// ========================================
// GAME STATE CONTROL
// ========================================

void changeState(GameState newState) {

  gameState = newState;
  stateStartTime = millis();

  digitalWrite(BUZZER_PIN, LOW);

  if (newState == STANDBY) {

    startArmed = false;

    Serial.println();
    Serial.println("SYSTEM STANDBY");
    Serial.println("Touch START to begin.");
    Serial.println("Or enter S for manual testing.");
  }
}

void prepareGame(bool manual) {

  contactCount = 0;
  elapsedTime = 0;
  totalContactDuration = 0;

  contactTiming = false;
  previousContact = false;

  lastCountdown = -1;
  hasContact = false;
  finishArmed = false;
  manualStart = manual;

  Serial.println();
  Serial.println("PLAYER_READY");

  if (!manualStart) {
    Serial.println("Keep ring at START until GO.");
  }

  changeState(COUNTDOWN);
}

void startGame() {

  gameStartTime = millis();
  lastStatusTime = gameStartTime;

  previousContact = false;

  finishArmed =
    finishSensor.stableState == HIGH;

  Serial.println();
  Serial.println("GO");
  Serial.println("GAME STARTED");
  Serial.println("Time limit: 90 seconds");
  Serial.println();

  changeState(PLAYING);
}

void endGame(bool completed,
             bool aborted = false) {

  unsigned long now = millis();

  elapsedTime = now - gameStartTime;

  if (elapsedTime > GAME_LIMIT) {
    elapsedTime = GAME_LIMIT;
  }

  if (contactTiming) {

    totalContactDuration +=
      now - contactStartTime;

    contactTiming = false;
  }

  unsigned long penalty =
    contactCount * PENALTY_MS;

  unsigned long adjustedTime =
    elapsedTime + penalty;

  digitalWrite(BUZZER_PIN, LOW);

  Serial.println();
  Serial.println("==========================");
  Serial.println("       GAME RESULTS       ");
  Serial.println("==========================");

  if (aborted) {
    Serial.println("STATUS: ABORTED");
  }
  else if (completed) {
    Serial.println("STATUS: FINISHED");
  }
  else {
    Serial.println("STATUS: DNF");
  }

  Serial.print("Elapsed time: ");
  Serial.print(elapsedTime / 1000.0, 2);
  Serial.println(" seconds");

  Serial.print("Total contacts: ");
  Serial.println(contactCount);

  Serial.print("Contact duration: ");
  Serial.print(totalContactDuration / 1000.0, 3);
  Serial.println(" seconds");

  Serial.print("Penalty: ");
  Serial.print(penalty / 1000.0, 2);
  Serial.println(" seconds");

  Serial.print("Adjusted time: ");
  Serial.print(adjustedTime / 1000.0, 2);
  Serial.println(" seconds");

  if (completed) {
    Serial.println("PRIZE_ELIGIBLE");
  }
  else if (!aborted) {
    Serial.println("PARTICIPATION_PRIZE");
  }

  Serial.println("==========================");

  startArmed = false;

  if (aborted) {
    changeState(ABORTED);
  }
  else {
    changeState(
      completed ? SUCCESS : TIMEOUT
    );
  }
}

// ========================================
// SERIAL COMMAND HANDLER
// ========================================

void handleSerialCommands() {

  while (Serial.available() > 0) {

    char command = Serial.read();

    if (command >= 'a' && command <= 'z') {
      command -= 32;
    }

    switch (command) {

      case 'S':

        if (gameState == STANDBY ||
            gameState == RESULTS) {

          Serial.println("MANUAL START");
          prepareGame(true);
        }
        else {
          Serial.println("System is busy.");
        }

        break;

      case 'F':

        if (gameState == PLAYING) {

          if (millis() - gameStartTime >= GAME_LIMIT) {
            endGame(false);
          }
          else {
            Serial.println("MANUAL FINISH");
            endGame(true);
          }
        }

        break;

      case 'A':

        if (gameState == PLAYING) {
          endGame(false, true);
        }
        else if (gameState == COUNTDOWN) {

          Serial.println("COUNTDOWN CANCELLED");
          changeState(STANDBY);
        }

        break;

      case 'R':

        if (gameState == PLAYING) {
          endGame(false, true);
        }

        contactTiming = false;
        setAllLEDs(false);
        digitalWrite(BUZZER_PIN, LOW);

        changeState(STANDBY);

        break;

      case 'T':
        printSensorStatus();
        break;

      case 'H':
        printHelp();
        break;
    }
  }
}

// ========================================
// LIVE GAME STATUS
// ========================================

void printLiveStatus(unsigned long now) {

  if (now - lastStatusTime < 1000) {
    return;
  }

  lastStatusTime = now;

  unsigned long remaining =
    elapsedTime >= GAME_LIMIT ?
    0 : GAME_LIMIT - elapsedTime;

  Serial.print("TIME: ");
  Serial.print(elapsedTime / 1000.0, 1);

  Serial.print("s | REMAINING: ");
  Serial.print(remaining / 1000.0, 1);

  Serial.print("s | CONTACTS: ");
  Serial.print(contactCount);

  Serial.print(" | PENALTY: ");
  Serial.print(contactCount * 5);

  Serial.print("s | STATUS: ");
  Serial.println(
    contactDetected ? "CONTACT" : "SAFE"
  );
}

// ========================================
// SETUP
// ========================================

void setup() {

  Serial.begin(115200);

  for (int i = 0; i < NUM_LEDS; i++) {

    pinMode(ledPins[i], OUTPUT);
    digitalWrite(ledPins[i], LOW);
  }

  pinMode(BUZZER_PIN, OUTPUT);

  pinMode(START_PIN, INPUT_PULLUP);
  pinMode(CONTACT_PIN, INPUT_PULLUP);
  pinMode(FINISH_PIN, INPUT_PULLUP);

  digitalWrite(BUZZER_PIN, LOW);

  Serial.println("ELF-ICIENCY SYSTEM ONLINE");

  printHelp();

  changeState(BOOT);
}

// ========================================
// MAIN LOOP
// ========================================

void loop() {

  unsigned long now = millis();

  // Continuous sensor processing

  updateSensor(startSensor, now);
  updateSensor(finishSensor, now);
  updateContactFilter(now);

  handleSerialCommands();

  now = millis();

  unsigned long stateElapsed =
    now - stateStartTime;

  switch (gameState) {

    // ====================================
    // SYSTEM STARTUP
    // ====================================

    case BOOT:

      if (stateElapsed < 2000) {

        setAllLEDs(true);
      }
      else if (stateElapsed < 4400) {

        runningLights(
          stateElapsed - 2000, 100, 3
        );
      }
      else {

        changeState(STANDBY);
      }

      break;

    // ====================================
    // STANDBY
    // ====================================

    case STANDBY:

      runningLights(stateElapsed, 150, 3);

      if (startSensor.stableState == HIGH) {
        startArmed = true;
      }

      if (startArmed &&
          startSensor.stableState == LOW) {

        startArmed = false;

        prepareGame(false);
      }

      break;

    // ====================================
    // COUNTDOWN
    // ====================================

    case COUNTDOWN: {

      // Prevent leaving START too early.
      // Disabled during manual testing.

      if (!manualStart &&
          startSensor.stableState == HIGH) {

        Serial.println("FALSE START!");
        Serial.println("Return ring to START.");

        changeState(STANDBY);

        break;
      }

      if (stateElapsed >= COUNTDOWN_MS) {

        startGame();
        break;
      }

      int countdown =
        3 - (stateElapsed / 1000);

      countdownLights(countdown);

      if (countdown != lastCountdown) {

        Serial.println(countdown);
        lastCountdown = countdown;
      }

      digitalWrite(
        BUZZER_PIN,
        stateElapsed % 1000 < 80
      );

      break;
    }

    // ====================================
    // ACTIVE GAMEPLAY
    // ====================================

    case PLAYING: {

      elapsedTime = now - gameStartTime;

      if (elapsedTime >= GAME_LIMIT) {

        endGame(false);
        break;
      }

      // New validated contact

      if (contactDetected &&
          !previousContact) {

        contactCount++;

        contactStartTime = now;
        contactTiming = true;

        lastContactTime = now;
        hasContact = true;

        Serial.print("Contact detected ");
        Serial.println(contactCount);

        Serial.print("Penalty: ");
        Serial.print(contactCount * 5);
        Serial.println(" seconds");
      }

      // Contact released

      if (!contactDetected &&
          previousContact) {

        if (contactTiming) {

          unsigned long duration =
            now - contactStartTime;

          totalContactDuration += duration;

          contactTiming = false;

          Serial.print("Contact released | Duration: ");
          Serial.print(duration);
          Serial.println(" ms");
        }

        lastContactTime = now;
      }

      previousContact = contactDetected;

      // Red LEDs override other animations

      bool warning = contactDetected ||
        (hasContact &&
         now - lastContactTime < WARNING_HOLD);

      if (warning) {

        redLEDs();

        digitalWrite(BUZZER_PIN, HIGH);
      }
      else {

        digitalWrite(BUZZER_PIN, LOW);

        unsigned long remaining =
          GAME_LIMIT - elapsedTime;

        if (remaining <= 10000) {

          int speed =
            60 + (remaining * 140 / 10000);

          greenRunningLights(
            elapsedTime, speed, 2
          );
        }
        else {

          greenLEDs();
        }
      }

      // Automatic finish detection

      if (finishSensor.stableState == HIGH) {
        finishArmed = true;
      }

      if (finishArmed &&
          finishSensor.stableState == LOW) {

        endGame(true);
        break;
      }

      printLiveStatus(now);

      break;
    }

    // ====================================
    // SUCCESS ANIMATION
    // ====================================

    case SUCCESS:

      if (stateElapsed < 2400) {

        greenRunningLights(
          stateElapsed, 100, 3
        );

        digitalWrite(
          BUZZER_PIN,
          stateElapsed < 600 &&
          stateElapsed % 200 < 80
        );
      }
      else if (stateElapsed < 4200) {

        digitalWrite(BUZZER_PIN, LOW);

        setAllLEDs(
          (stateElapsed / 300) % 2 == 0
        );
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

        redRunningLights(
          stateElapsed, 100, 3
        );

        digitalWrite(
          BUZZER_PIN,
          stateElapsed < 400
        );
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

      if (stateElapsed >= 5000) {

        changeState(STANDBY);
      }

      break;
  }
}
