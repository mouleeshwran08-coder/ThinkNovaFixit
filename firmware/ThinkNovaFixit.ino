#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>

// Copy this sketch locally and replace placeholders. Never commit a real Wi-Fi password,
// sensor endpoint secret, or other deployment secret to a public repository.
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SENSOR_ENDPOINT = "https://us-central1-YOUR_PROJECT_ID.cloudfunctions.net/sensorIngest";
const char* SENSOR_INGEST_SECRET = "SET_A_LONG_RANDOM_SECRET_LOCALLY";
const char* DEVICE_ID = "device1";

constexpr int GAS_PIN = 34;       // ADC1 input; calibrate against your particular MQ-2.
constexpr int RAIN_PIN = 27;      // YL-83 digital output; verify polarity on your module.
constexpr int RED_LED_PIN = 25;
constexpr int GREEN_LED_PIN = 26;
constexpr int BUZZER_PIN = 14;
constexpr int GAS_WARNING_THRESHOLD = 1800; // EXAMPLE ONLY: calibrate; not a universal safe threshold.
constexpr bool RAIN_ACTIVE_LOW = true;       // Check sensor module output before use.
constexpr unsigned long SAMPLE_INTERVAL_MS = 5000;
constexpr unsigned long ALERT_COOLDOWN_MS = 60000;

String previousStatus = "";
unsigned long lastSentAt = 0;
unsigned long lastAlertAt = 0;

void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("Connecting to Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print('.'); }
  Serial.println(" connected");
}

void setup() {
  Serial.begin(115200);
  pinMode(RAIN_PIN, INPUT);
  pinMode(RED_LED_PIN, OUTPUT);
  pinMode(GREEN_LED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  analogReadResolution(12);
  connectWiFi();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWiFi();
  const int gasValue = analogRead(GAS_PIN);
  const int rainDigital = digitalRead(RAIN_PIN);
  const bool waterDetected = RAIN_ACTIVE_LOW ? rainDigital == LOW : rainDigital == HIGH;
  const bool gasWarning = gasValue >= GAS_WARNING_THRESHOLD;
  String status = gasWarning && waterDetected ? "GAS_AND_WATER_WARNING" : gasWarning ? "GAS_WARNING" : waterDetected ? "WATER_WARNING" : "NORMAL";
  digitalWrite(RED_LED_PIN, status == "NORMAL" ? LOW : HIGH);
  digitalWrite(GREEN_LED_PIN, status == "NORMAL" ? HIGH : LOW);
  const bool cooldownElapsed = millis() - lastAlertAt >= ALERT_COOLDOWN_MS;
  if (status != "NORMAL") {
    if (cooldownElapsed) { digitalWrite(BUZZER_PIN, HIGH); delay(180); digitalWrite(BUZZER_PIN, LOW); lastAlertAt = millis(); }
  } else { digitalWrite(BUZZER_PIN, LOW); }

  Serial.printf("Gas=%d rainDigital=%d status=%s\n", gasValue, rainDigital, status.c_str());
  const bool stateChanged = status != previousStatus;
  if (stateChanged || millis() - lastSentAt >= SAMPLE_INTERVAL_MS) {
    postReading(gasValue, waterDetected ? 1 : 0, status);
    previousStatus = status;
    lastSentAt = millis();
  }
  delay(500);
}

void postReading(int gasValue, int rainValue, const String& status) {
  WiFiClientSecure client;
  client.setInsecure(); // Prototype only. For production, validate the server CA certificate.
  HTTPClient http;
  if (!http.begin(client, SENSOR_ENDPOINT)) { Serial.println("Could not start HTTPS request"); return; }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + SENSOR_INGEST_SECRET);
  StaticJsonDocument<256> payload;
  payload["deviceId"] = DEVICE_ID;
  payload["gasValue"] = gasValue;
  payload["rainValue"] = rainValue;
  payload["status"] = status;
  String body;
  serializeJson(payload, body);
  int result = http.POST(body);
  Serial.printf("Sensor endpoint HTTP response: %d\n", result);
  if (result < 0) Serial.println(http.errorToString(result));
  http.end();
}
