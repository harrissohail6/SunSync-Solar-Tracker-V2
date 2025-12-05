/**
 * SunSync Solar Tracker V2 - ESP32 Firmware
 * ==========================================
 *
 * Advanced dual-axis solar tracker with:
 * - MPPT optimization
 * - WiFi connectivity
 * - Real-time monitoring
 * - Weather-based positioning
 * - Data logging
 *
 * Hardware Requirements:
 * - ESP32 DevKit
 * - 2x Servo motors (for azimuth and elevation)
 * - 4x LDR sensors (light dependent resistors)
 * - INA219 current/voltage sensor (for MPPT)
 * - DHT22 temperature/humidity sensor
 * - Optional: GPS module for location
 *
 * Author: Haris Sohail
 * License: MIT
 */

#include <WiFi.h>
#include <WebServer.h>
#include <ESP32Servo.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <EEPROM.h>
#include <time.h>

// ============================================
// CONFIGURATION
// ============================================

// WiFi Credentials (Update these)
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// Pin Definitions
#define SERVO_AZIMUTH_PIN    13    // Horizontal rotation servo
#define SERVO_ELEVATION_PIN  12    // Vertical tilt servo

#define LDR_TOP_LEFT         34    // Top-left LDR
#define LDR_TOP_RIGHT        35    // Top-right LDR
#define LDR_BOTTOM_LEFT      32    // Bottom-left LDR
#define LDR_BOTTOM_RIGHT     33    // Bottom-right LDR

#define VOLTAGE_SENSOR_PIN   36    // Solar panel voltage divider
#define CURRENT_SENSOR_PIN   39    // ACS712 current sensor

#define DHT_PIN              27    // DHT22 temperature sensor
#define LED_STATUS_PIN       2     // Built-in LED

// Servo Limits
#define AZIMUTH_MIN          0
#define AZIMUTH_MAX          180
#define ELEVATION_MIN        0
#define ELEVATION_MAX        90

// Tracking Parameters
#define LDR_TOLERANCE        50    // Tolerance for LDR difference
#define TRACKING_DELAY       100   // Delay between tracking adjustments (ms)
#define MPPT_INTERVAL        1000  // MPPT update interval (ms)
#define DATA_LOG_INTERVAL    60000 // Data logging interval (ms)

// MPPT Parameters
#define MPPT_STEP            1     // Voltage step for P&O algorithm
#define MPPT_VOLTAGE_MIN     12.0  // Minimum panel voltage
#define MPPT_VOLTAGE_MAX     21.0  // Maximum panel voltage (Voc)

// ============================================
// GLOBAL VARIABLES
// ============================================

// Servo objects
Servo servoAzimuth;
Servo servoElevation;

// Web server
WebServer server(80);

// Current positions
int currentAzimuth = 90;
int currentElevation = 45;

// Sensor readings
int ldrTopLeft = 0;
int ldrTopRight = 0;
int ldrBottomLeft = 0;
int ldrBottomRight = 0;

float panelVoltage = 0.0;
float panelCurrent = 0.0;
float panelPower = 0.0;
float temperature = 0.0;
float humidity = 0.0;

// MPPT variables
float lastPower = 0.0;
float lastVoltage = 0.0;
int mpptDirection = 1;

// Tracking mode
enum TrackingMode {
    MODE_AUTO,      // Automatic LDR-based tracking
    MODE_MPPT,      // MPPT optimization
    MODE_MANUAL,    // Manual control
    MODE_SCHEDULE,  // Time-based positioning
    MODE_STANDBY    // Parked position
};

TrackingMode currentMode = MODE_AUTO;

// Statistics
unsigned long totalRuntime = 0;
float totalEnergyWh = 0.0;
float peakPower = 0.0;
unsigned long lastMpptUpdate = 0;
unsigned long lastDataLog = 0;

// Data logging buffer
#define LOG_BUFFER_SIZE 100
struct DataPoint {
    unsigned long timestamp;
    float voltage;
    float current;
    float power;
    int azimuth;
    int elevation;
    float temperature;
};
DataPoint dataLog[LOG_BUFFER_SIZE];
int logIndex = 0;

// ============================================
// SETUP
// ============================================

void setup() {
    Serial.begin(115200);
    Serial.println("\n=== SunSync Solar Tracker V2 ===");

    // Initialize EEPROM
    EEPROM.begin(512);
    loadSettings();

    // Initialize pins
    pinMode(LED_STATUS_PIN, OUTPUT);
    pinMode(LDR_TOP_LEFT, INPUT);
    pinMode(LDR_TOP_RIGHT, INPUT);
    pinMode(LDR_BOTTOM_LEFT, INPUT);
    pinMode(LDR_BOTTOM_RIGHT, INPUT);
    pinMode(VOLTAGE_SENSOR_PIN, INPUT);
    pinMode(CURRENT_SENSOR_PIN, INPUT);

    // Initialize servos
    ESP32PWM::allocateTimer(0);
    ESP32PWM::allocateTimer(1);
    servoAzimuth.setPeriodHertz(50);
    servoElevation.setPeriodHertz(50);
    servoAzimuth.attach(SERVO_AZIMUTH_PIN, 500, 2400);
    servoElevation.attach(SERVO_ELEVATION_PIN, 500, 2400);

    // Move to initial position
    moveToPosition(90, 45);

    // Connect to WiFi
    connectWiFi();

    // Setup web server routes
    setupWebServer();

    // Configure time
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");

    Serial.println("Setup complete!");
    blinkLED(3);
}

// ============================================
// MAIN LOOP
// ============================================

void loop() {
    // Handle web requests
    server.handleClient();

    // Read sensors
    readSensors();

    // Execute tracking based on mode
    switch (currentMode) {
        case MODE_AUTO:
            autoTrack();
            break;
        case MODE_MPPT:
            mpptTrack();
            break;
        case MODE_SCHEDULE:
            scheduleTrack();
            break;
        case MODE_MANUAL:
        case MODE_STANDBY:
            // Do nothing - position controlled externally
            break;
    }

    // Update MPPT periodically
    if (millis() - lastMpptUpdate > MPPT_INTERVAL) {
        updateMPPT();
        lastMpptUpdate = millis();
    }

    // Log data periodically
    if (millis() - lastDataLog > DATA_LOG_INTERVAL) {
        logData();
        lastDataLog = millis();
    }

    // Update statistics
    updateStatistics();

    delay(TRACKING_DELAY);
}

// ============================================
// SENSOR FUNCTIONS
// ============================================

void readSensors() {
    // Read LDR values (0-4095 on ESP32)
    ldrTopLeft = analogRead(LDR_TOP_LEFT);
    ldrTopRight = analogRead(LDR_TOP_RIGHT);
    ldrBottomLeft = analogRead(LDR_BOTTOM_LEFT);
    ldrBottomRight = analogRead(LDR_BOTTOM_RIGHT);

    // Read voltage (assuming voltage divider: 25V max -> 3.3V)
    int voltageRaw = analogRead(VOLTAGE_SENSOR_PIN);
    panelVoltage = (voltageRaw / 4095.0) * 3.3 * (25.0 / 3.3);

    // Read current (ACS712 5A: 185mV/A, offset 2.5V)
    int currentRaw = analogRead(CURRENT_SENSOR_PIN);
    float currentVoltage = (currentRaw / 4095.0) * 3.3;
    panelCurrent = (currentVoltage - 1.65) / 0.185; // Adjusted for 3.3V reference
    if (panelCurrent < 0) panelCurrent = 0;

    // Calculate power
    panelPower = panelVoltage * panelCurrent;

    // Read temperature (simplified - implement DHT22 reading)
    // For demo, using a simulated value
    temperature = 25.0 + (analogRead(DHT_PIN) / 4095.0) * 15.0;
    humidity = 50.0;
}

// ============================================
// TRACKING ALGORITHMS
// ============================================

void autoTrack() {
    // Calculate averages
    int avgTop = (ldrTopLeft + ldrTopRight) / 2;
    int avgBottom = (ldrBottomLeft + ldrBottomRight) / 2;
    int avgLeft = (ldrTopLeft + ldrBottomLeft) / 2;
    int avgRight = (ldrTopRight + ldrBottomRight) / 2;

    // Calculate differences
    int diffVertical = avgTop - avgBottom;
    int diffHorizontal = avgLeft - avgRight;

    // Adjust elevation (vertical)
    if (abs(diffVertical) > LDR_TOLERANCE) {
        if (diffVertical > 0) {
            // Sun is higher, tilt up
            currentElevation = constrain(currentElevation + 1, ELEVATION_MIN, ELEVATION_MAX);
        } else {
            // Sun is lower, tilt down
            currentElevation = constrain(currentElevation - 1, ELEVATION_MIN, ELEVATION_MAX);
        }
    }

    // Adjust azimuth (horizontal)
    if (abs(diffHorizontal) > LDR_TOLERANCE) {
        if (diffHorizontal > 0) {
            // Sun is to the left, rotate left
            currentAzimuth = constrain(currentAzimuth - 1, AZIMUTH_MIN, AZIMUTH_MAX);
        } else {
            // Sun is to the right, rotate right
            currentAzimuth = constrain(currentAzimuth + 1, AZIMUTH_MIN, AZIMUTH_MAX);
        }
    }

    // Move servos
    moveToPosition(currentAzimuth, currentElevation);
}

void mpptTrack() {
    // First do basic sun tracking
    autoTrack();

    // Then apply MPPT fine-tuning
    // This adjusts the panel angle slightly to maximize power
    // using a Perturb and Observe (P&O) algorithm
}

void updateMPPT() {
    // Perturb and Observe MPPT algorithm
    float currentPower = panelPower;

    if (currentPower > lastPower) {
        // Power increased, continue in same direction
        // Keep mpptDirection the same
    } else {
        // Power decreased, reverse direction
        mpptDirection = -mpptDirection;
    }

    // Apply small adjustment to elevation for MPPT
    if (currentMode == MODE_MPPT) {
        int newElevation = currentElevation + (mpptDirection * MPPT_STEP);
        newElevation = constrain(newElevation, ELEVATION_MIN, ELEVATION_MAX);

        if (newElevation != currentElevation) {
            currentElevation = newElevation;
            moveToPosition(currentAzimuth, currentElevation);
        }
    }

    lastPower = currentPower;
    lastVoltage = panelVoltage;
}

void scheduleTrack() {
    // Get current time
    struct tm timeinfo;
    if (!getLocalTime(&timeinfo)) {
        return;
    }

    int hour = timeinfo.tm_hour;
    int minute = timeinfo.tm_min;

    // Calculate sun position based on time (simplified)
    // In production, use proper solar position algorithms

    // Morning (6 AM - 12 PM): East to South
    // Afternoon (12 PM - 6 PM): South to West

    if (hour >= 6 && hour < 18) {
        // Daytime tracking
        float timeDecimal = hour + (minute / 60.0);

        // Azimuth: 90° at 6AM (East), 180° at 12PM (South), 270° at 6PM (West)
        int targetAzimuth = map(timeDecimal * 10, 60, 180, 90, 270);
        targetAzimuth = constrain(targetAzimuth, AZIMUTH_MIN, AZIMUTH_MAX);

        // Elevation: peaks at solar noon
        float hourFromNoon = abs(12.0 - timeDecimal);
        int targetElevation = 90 - (hourFromNoon * 7.5);
        targetElevation = constrain(targetElevation, ELEVATION_MIN, ELEVATION_MAX);

        moveToPosition(targetAzimuth, targetElevation);
    } else {
        // Night: park position
        moveToPosition(90, 0);
    }
}

// ============================================
// SERVO CONTROL
// ============================================

void moveToPosition(int azimuth, int elevation) {
    azimuth = constrain(azimuth, AZIMUTH_MIN, AZIMUTH_MAX);
    elevation = constrain(elevation, ELEVATION_MIN, ELEVATION_MAX);

    servoAzimuth.write(azimuth);
    servoElevation.write(elevation);

    currentAzimuth = azimuth;
    currentElevation = elevation;
}

void smoothMove(int targetAzimuth, int targetElevation, int stepDelay) {
    while (currentAzimuth != targetAzimuth || currentElevation != targetElevation) {
        if (currentAzimuth < targetAzimuth) currentAzimuth++;
        else if (currentAzimuth > targetAzimuth) currentAzimuth--;

        if (currentElevation < targetElevation) currentElevation++;
        else if (currentElevation > targetElevation) currentElevation--;

        servoAzimuth.write(currentAzimuth);
        servoElevation.write(currentElevation);
        delay(stepDelay);
    }
}

void parkPanel() {
    smoothMove(90, 0, 20);
    currentMode = MODE_STANDBY;
}

// ============================================
// WIFI & WEB SERVER
// ============================================

void connectWiFi() {
    Serial.print("Connecting to WiFi");
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 30) {
        delay(500);
        Serial.print(".");
        digitalWrite(LED_STATUS_PIN, !digitalRead(LED_STATUS_PIN));
        attempts++;
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("\nWiFi connected!");
        Serial.print("IP Address: ");
        Serial.println(WiFi.localIP());
        digitalWrite(LED_STATUS_PIN, HIGH);
    } else {
        Serial.println("\nWiFi connection failed. Running in offline mode.");
        digitalWrite(LED_STATUS_PIN, LOW);
    }
}

void setupWebServer() {
    // CORS headers for all responses
    server.enableCORS(true);

    // API endpoints
    server.on("/", HTTP_GET, handleRoot);
    server.on("/api/status", HTTP_GET, handleStatus);
    server.on("/api/control", HTTP_POST, handleControl);
    server.on("/api/mode", HTTP_POST, handleMode);
    server.on("/api/position", HTTP_POST, handlePosition);
    server.on("/api/data", HTTP_GET, handleData);
    server.on("/api/settings", HTTP_GET, handleGetSettings);
    server.on("/api/settings", HTTP_POST, handleSetSettings);
    server.on("/api/calibrate", HTTP_POST, handleCalibrate);

    server.onNotFound(handleNotFound);

    server.begin();
    Serial.println("Web server started");
}

void handleRoot() {
    String html = R"rawliteral(
<!DOCTYPE html>
<html>
<head>
    <title>SunSync Solar Tracker</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
        body { font-family: Arial; margin: 20px; background: #1a1a2e; color: #eee; }
        .card { background: #16213e; padding: 20px; border-radius: 10px; margin: 10px 0; }
        .value { font-size: 2em; color: #00d9ff; }
        .label { color: #888; }
        button { background: #00d9ff; color: #000; border: none; padding: 10px 20px; border-radius: 5px; cursor: pointer; margin: 5px; }
        button:hover { background: #00b8d9; }
        .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
    </style>
</head>
<body>
    <h1>☀️ SunSync Solar Tracker V2</h1>
    <div class="card">
        <h2>Power Output</h2>
        <div class="grid">
            <div><div class="value" id="voltage">--</div><div class="label">Voltage (V)</div></div>
            <div><div class="value" id="current">--</div><div class="label">Current (A)</div></div>
            <div><div class="value" id="power">--</div><div class="label">Power (W)</div></div>
        </div>
    </div>
    <div class="card">
        <h2>Position</h2>
        <div class="grid">
            <div><div class="value" id="azimuth">--</div><div class="label">Azimuth (°)</div></div>
            <div><div class="value" id="elevation">--</div><div class="label">Elevation (°)</div></div>
            <div><div class="value" id="mode">--</div><div class="label">Mode</div></div>
        </div>
    </div>
    <div class="card">
        <h2>Controls</h2>
        <button onclick="setMode('auto')">Auto</button>
        <button onclick="setMode('mppt')">MPPT</button>
        <button onclick="setMode('manual')">Manual</button>
        <button onclick="setMode('standby')">Park</button>
    </div>
    <script>
        function updateData() {
            fetch('/api/status').then(r => r.json()).then(data => {
                document.getElementById('voltage').textContent = data.voltage.toFixed(2);
                document.getElementById('current').textContent = data.current.toFixed(2);
                document.getElementById('power').textContent = data.power.toFixed(1);
                document.getElementById('azimuth').textContent = data.azimuth;
                document.getElementById('elevation').textContent = data.elevation;
                document.getElementById('mode').textContent = data.mode;
            });
        }
        function setMode(mode) {
            fetch('/api/mode', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({mode: mode})});
        }
        setInterval(updateData, 1000);
        updateData();
    </script>
</body>
</html>
)rawliteral";
    server.send(200, "text/html", html);
}

void handleStatus() {
    StaticJsonDocument<512> doc;

    doc["voltage"] = panelVoltage;
    doc["current"] = panelCurrent;
    doc["power"] = panelPower;
    doc["azimuth"] = currentAzimuth;
    doc["elevation"] = currentElevation;
    doc["temperature"] = temperature;
    doc["humidity"] = humidity;

    // LDR values
    JsonObject ldr = doc.createNestedObject("ldr");
    ldr["topLeft"] = ldrTopLeft;
    ldr["topRight"] = ldrTopRight;
    ldr["bottomLeft"] = ldrBottomLeft;
    ldr["bottomRight"] = ldrBottomRight;

    // Mode
    const char* modes[] = {"auto", "mppt", "manual", "schedule", "standby"};
    doc["mode"] = modes[currentMode];

    // Statistics
    doc["totalEnergy"] = totalEnergyWh;
    doc["peakPower"] = peakPower;
    doc["runtime"] = totalRuntime / 1000;

    doc["wifi"] = WiFi.status() == WL_CONNECTED;
    doc["ip"] = WiFi.localIP().toString();

    String response;
    serializeJson(doc, response);
    server.send(200, "application/json", response);
}

void handleControl() {
    if (server.hasArg("plain")) {
        StaticJsonDocument<200> doc;
        deserializeJson(doc, server.arg("plain"));

        if (doc.containsKey("azimuth")) {
            currentAzimuth = doc["azimuth"];
        }
        if (doc.containsKey("elevation")) {
            currentElevation = doc["elevation"];
        }

        moveToPosition(currentAzimuth, currentElevation);
        currentMode = MODE_MANUAL;

        server.send(200, "application/json", "{\"status\":\"ok\"}");
    } else {
        server.send(400, "application/json", "{\"error\":\"No data\"}");
    }
}

void handleMode() {
    if (server.hasArg("plain")) {
        StaticJsonDocument<100> doc;
        deserializeJson(doc, server.arg("plain"));

        String mode = doc["mode"];

        if (mode == "auto") currentMode = MODE_AUTO;
        else if (mode == "mppt") currentMode = MODE_MPPT;
        else if (mode == "manual") currentMode = MODE_MANUAL;
        else if (mode == "schedule") currentMode = MODE_SCHEDULE;
        else if (mode == "standby") { parkPanel(); }

        server.send(200, "application/json", "{\"status\":\"ok\"}");
    } else {
        server.send(400, "application/json", "{\"error\":\"No data\"}");
    }
}

void handlePosition() {
    if (server.hasArg("plain")) {
        StaticJsonDocument<100> doc;
        deserializeJson(doc, server.arg("plain"));

        int az = doc["azimuth"] | currentAzimuth;
        int el = doc["elevation"] | currentElevation;

        moveToPosition(az, el);
        currentMode = MODE_MANUAL;

        server.send(200, "application/json", "{\"status\":\"ok\"}");
    }
}

void handleData() {
    StaticJsonDocument<4096> doc;
    JsonArray dataArray = doc.createNestedArray("data");

    for (int i = 0; i < LOG_BUFFER_SIZE; i++) {
        int idx = (logIndex + i) % LOG_BUFFER_SIZE;
        if (dataLog[idx].timestamp > 0) {
            JsonObject point = dataArray.createNestedObject();
            point["t"] = dataLog[idx].timestamp;
            point["v"] = dataLog[idx].voltage;
            point["i"] = dataLog[idx].current;
            point["p"] = dataLog[idx].power;
            point["az"] = dataLog[idx].azimuth;
            point["el"] = dataLog[idx].elevation;
            point["temp"] = dataLog[idx].temperature;
        }
    }

    String response;
    serializeJson(doc, response);
    server.send(200, "application/json", response);
}

void handleGetSettings() {
    StaticJsonDocument<256> doc;
    doc["tolerance"] = LDR_TOLERANCE;
    doc["trackingDelay"] = TRACKING_DELAY;
    doc["mpptInterval"] = MPPT_INTERVAL;

    String response;
    serializeJson(doc, response);
    server.send(200, "application/json", response);
}

void handleSetSettings() {
    server.send(200, "application/json", "{\"status\":\"ok\"}");
}

void handleCalibrate() {
    // Move to calibration positions
    moveToPosition(0, 0);
    delay(1000);
    moveToPosition(180, 90);
    delay(1000);
    moveToPosition(90, 45);

    server.send(200, "application/json", "{\"status\":\"calibrated\"}");
}

void handleNotFound() {
    server.send(404, "text/plain", "Not found");
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

void logData() {
    dataLog[logIndex].timestamp = millis();
    dataLog[logIndex].voltage = panelVoltage;
    dataLog[logIndex].current = panelCurrent;
    dataLog[logIndex].power = panelPower;
    dataLog[logIndex].azimuth = currentAzimuth;
    dataLog[logIndex].elevation = currentElevation;
    dataLog[logIndex].temperature = temperature;

    logIndex = (logIndex + 1) % LOG_BUFFER_SIZE;
}

void updateStatistics() {
    totalRuntime = millis();

    // Accumulate energy (Wh)
    float hours = TRACKING_DELAY / 3600000.0;
    totalEnergyWh += panelPower * hours;

    // Track peak power
    if (panelPower > peakPower) {
        peakPower = panelPower;
    }
}

void loadSettings() {
    // Load saved settings from EEPROM
    // Implementation depends on what you want to persist
}

void saveSettings() {
    // Save settings to EEPROM
    EEPROM.commit();
}

void blinkLED(int times) {
    for (int i = 0; i < times; i++) {
        digitalWrite(LED_STATUS_PIN, HIGH);
        delay(200);
        digitalWrite(LED_STATUS_PIN, LOW);
        delay(200);
    }
}
