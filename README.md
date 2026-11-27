# ThinkNova Fixit

A campus maintenance reporting and smart-alert web application. The public site lets anyone submit a complaint and check its limited public status; private complaint data and team alerts are handled by trusted Firebase Cloud Functions.

## Project layout

```text
public/                 Responsive public website (Firebase Hosting)
  index.html             Home
  report.html            Complaint form
  track.html             Privacy-preserving public tracking
  about.html             How it works
  styles.css             Shared responsive design
  js/                    Firebase web client and page modules
functions/               Trusted Firebase Cloud Functions
  index.js               Complaint, tracking and sensor endpoints
  package.json
firmware/                 ESP32 Arduino sketch
firebase.json             Hosting, functions and database rules configuration
database.rules.json       Deny-by-default Realtime Database rules
```

## Current implementation

- Responsive public home, about, report and tracking pages.
- Complaint submissions are validated and written only by a callable Cloud Function. Optional JPG/PNG/WebP attachments are restricted to 4 MB and stored privately in Cloud Storage.
- Public tracking calls a server function that returns an explicit allowlist of status fields. It does not expose names, contacts, descriptions, internal notes or image paths.
- Realtime Database client reads/writes are denied by default; trusted Cloud Functions use the Admin SDK.
- App Check is enforced on public callable functions.
- An authenticated, secret-protected sensor ingestion endpoint and transition-based team alert notifications are included.

Team dashboard, team authentication UI, team member/token enrollment, alert management UI, and end-to-end testing remain follow-up work. Do not treat this initial implementation as production-ready until those are configured and tested.

## Requirements

- Node.js 20+
- Firebase CLI: `npm install -g firebase-tools`
- A Firebase project with Blaze billing enabled for Cloud Functions, Cloud Storage and outbound FCM.

## Firebase setup

1. Create a Firebase project at [Firebase Console](https://console.firebase.google.com/).
2. Add a Web app. Copy its web configuration into `public/js/firebase-config.js`. These web app identifiers are public; never place an Admin SDK key or service-account JSON in `public/`.
3. Enable **Realtime Database** and **Cloud Storage**. Keep the checked-in database rules deny-by-default. The public browser does not read or write complaint records directly.
4. In **App Check**, register the web app with reCAPTCHA Enterprise (recommended) or reCAPTCHA v3. Configure the provider in the web client before enforcing App Check in production. Functions currently reject calls without valid App Check tokens.
5. Enable **Cloud Messaging** in the project. Notification delivery is server-side and only targets device tokens associated with active `teamMembers` records. The team token registration/authentication experience is not yet implemented; no public visitors should be added to those records.
6. Install dependencies and deploy backend/rules/hosting:

   ```bash
   firebase login
   firebase use --add
   cd functions && npm install && cd ..
   firebase deploy --only database,functions,hosting
   ```

7. Configure the ESP32 endpoint secret in Secret Manager, then deploy the sensor function:

   ```bash
   firebase functions:secrets:set SENSOR_INGEST_SECRET
   firebase deploy --only functions:sensorIngest,functions:recordSensorStateChange
   ```

   Use a long random secret and enter the same value in the local firmware sketch. Never commit it.
8. For local preview, run `firebase emulators:start --only hosting,functions,database` after selecting a project and configuring local emulators.

## Database shape

Cloud Functions (Admin SDK) maintain private `complaints/{id}`, `sensors/{deviceId}`, and `alerts/{alertId}` records. `teamMembers/{uid}` and `notificationTokens/{uid}/tokens/{tokenId}` are reserved for the future team portal. Direct client access is denied by `database.rules.json`; do not replace this with public read/write rules. Complaint images are private objects under `complaint-images/`.

## Security notes

- Complaint IDs are identifiers, not authentication secrets. The public tracking endpoint deliberately returns only status, category, location, area and dates; avoid adding personal fields to its response.
- App Check helps reduce abuse but does not replace server-side validation, quotas, monitoring or a production abuse/rate-limit strategy.
- A production team portal must verify both Firebase Authentication and an active `teamMembers/{uid}` record on every server operation. Do not rely on hiding dashboard links in the browser.
- Provision authorized team members manually through a trusted administrative process. Never let public clients self-promote by writing `teamMembers`.
- Cloud Storage objects are private by default. Implement an authorized team-only signed URL endpoint before showing uploaded images in a dashboard.
- Configure retention, backups, audit logging, alert cooldown/recovery policy and App Check before real campus use.

## ESP32

See `firmware/ThinkNovaFixit.ino` for the HTTP ingestion sketch and sensor calibration guidance. MQ-2 readings and YL-83 polarity vary by device and installation: calibrate in the real environment before setting warning thresholds. This prototype is not a certified life-safety alarm; retain approved campus safety systems.
