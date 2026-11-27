
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onValueWritten, onValueCreated } = require('firebase-functions/v2/database');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const crypto = require('node:crypto');

admin.initializeApp();
const db = admin.database();
const sensorSecret = defineSecret('SENSOR_INGEST_SECRET');

const CATEGORIES = new Set([
  'Electrical problems',
  'Water leakage',
  'Plumbing',
  'Classroom maintenance',
  'Laboratory maintenance',
  'Cleaning',
  'Furniture damage',
  'Gas-related problems',
  'Other'
]);

const STATUSES = new Set([
  'Submitted',
  'Under Review',
  'Assigned',
  'In Progress',
  'Resolved',
  'Rejected'
]);

// Statuses allowed in the admin dashboard.
const ADMIN_STATUSES = new Set([
  'Pending',
  'In Progress',
  'Resolved'
]);

const clean = (value, max) =>
  typeof value === 'string'
    ? value.trim().replace(/[<>]/g, '').slice(0, max)
    : '';


// ==========================================
// 1. SUBMIT COMPLAINT
// ==========================================

exports.submitComplaint = onCall(
  { enforceAppCheck: true, maxInstances: 10 },
  async (request) => {
    const input = request.data || {};

    const name = clean(input.name, 80);
    const department = clean(input.department, 100);
    const location = clean(input.location, 120);
    const area = clean(input.area, 100);
    const category = clean(input.category, 60);
    const description = clean(input.description, 2000);
    const contactEmail = clean(input.contactEmail, 160);
    const contactPhone = clean(input.contactPhone, 30);

    if (
      !name ||
      !department ||
      !location ||
      !description ||
      !CATEGORIES.has(category)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Please complete all required fields with valid values.'
      );
    }

    if (
      contactEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Enter a valid email address.'
      );
    }

    const complaintId =
      `TNF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const now = Date.now();

    const complaint = {
      complaintId,
      name,
      department,
      location,
      area,
      category,
      description,
      contactEmail,
      contactPhone,
      status: 'Submitted',
      timestamp: now,
      updatedAt: now,
      statusHistory: [
        {
          status: 'Submitted',
          timestamp: now
        }
      ]
    };

    if (input.image) {
      if (
        typeof input.image !== 'string' ||
        input.image.length > 5_600_000
      ) {
        throw new HttpsError(
          'invalid-argument',
          'Image must be 4 MB or smaller.'
        );
      }

      const match = input.image.match(
        /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
      );

      if (!match) {
        throw new HttpsError(
          'invalid-argument',
          'Use a JPG, PNG or WebP image.'
        );
      }

      const bytes = Buffer.from(match[2], 'base64');

      if (bytes.length > 4 * 1024 * 1024) {
        throw new HttpsError(
          'invalid-argument',
          'Image must be 4 MB or smaller.'
        );
      }

      const bucket = admin.storage().bucket();

      const path =
        `complaint-images/${complaintId}.${match[1].slice(6)}`;

      await bucket.file(path).save(bytes, {
        resumable: false,
        metadata: {
          contentType: match[1],
          metadata: { complaintId }
        }
      });

      complaint.imagePath = path;
    }

    await db.ref(`complaints/${complaintId}`).set(complaint);

    return { complaintId };
  }
);


// ==========================================
// 2. TRACK COMPLAINT
// ==========================================

exports.trackComplaint = onCall(
  { enforceAppCheck: true, maxInstances: 10 },
  async (request) => {
    const complaintId = clean(
      request.data?.complaintId,
      40
    ).toUpperCase();

    if (!/^TNF-[A-F0-9]{8}$/.test(complaintId)) {
      throw new HttpsError(
        'invalid-argument',
        'Enter a valid complaint ID.'
      );
    }

    const snapshot = await db.ref(`complaints/${complaintId}`).get();

    if (!snapshot.exists()) {
      throw new HttpsError(
        'not-found',
        'No report was found for that ID.'
      );
    }

    const item = snapshot.val();

    return {
      complaintId,
      category: item.category || 'Other',
      location: item.location || '',
      area: item.area || '',
      status: item.status || 'Submitted',
      timestamp: item.timestamp || null,
      updatedAt: item.updatedAt || item.timestamp || null,
      statusHistory: Array.isArray(item.statusHistory)
        ? item.statusHistory.slice(-20).map((entry) => ({
            status: entry.status,
            timestamp: entry.timestamp
          }))
        : []
    };
  }
);


// ==========================================
// 3. AUTHORIZED TEAM NOTIFICATIONS
// ==========================================

async function authorizedTeamTokens() {
  const [members, tokenRoot] = await Promise.all([
    db.ref('teamMembers').get(),
    db.ref('notificationTokens').get()
  ]);

  if (!members.exists() || !tokenRoot.exists()) {
    return [];
  }

  const tokens = [];

  members.forEach((member) => {
    if (member.child('active').val() !== true) {
      return;
    }

    const userTokens = tokenRoot
      .child(member.key)
      .child('tokens');

    if (userTokens.exists()) {
      userTokens.forEach((token) => {
        if (typeof token.val() === 'string') {
          tokens.push(token.val());
        }
      });
    }
  });

  return [...new Set(tokens)];
}


async function notifyTeam(title, body, data = {}) {
  const tokens = await authorizedTeamTokens();

  if (!tokens.length) {
    logger.info(
      'No active authorized notification tokens registered.'
    );
    return;
  }

  const result = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: {
      title,
      body
    },
    data: Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key,
        String(value)
      ])
    ),
    webpush: {
      fcmOptions: {
        link: '/'
      },
      notification: {
        icon: '/icon-192.png'
      }
    }
  });

  const stale = [];

  result.responses.forEach((response, index) => {
    if (
      !response.success &&
      [
        'messaging/registration-token-not-registered',
        'messaging/invalid-registration-token'
      ].includes(response.error?.code)
    ) {
      stale.push(tokens[index]);
    }
  });

  if (stale.length) {
    logger.info(
      `Remove ${stale.length} invalid token(s) from team token records.`
    );
  }
}


// ==========================================
// 4. NEW COMPLAINT NOTIFICATION
// ==========================================

exports.notifyNewComplaint = onValueCreated(
  {
    ref: '/complaints/{complaintId}',
    region: 'us-central1'
  },
  async (event) => {
    const item = event.data.val();

    await notifyTeam(
      'NEW COMPLAINT',
      `${item.category} reported in ${item.location}.`,
      {
        type: 'complaint',
        complaintId: event.params.complaintId
      }
    );
  }
);


// ==========================================
// 5. ESP32 SENSOR DATA INGESTION
// ==========================================

exports.sensorIngest = onRequest(
  {
    region: 'us-central1',
    secrets: [sensorSecret],
    maxInstances: 3
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      return res.status(405).send('Method not allowed');
    }

    const supplied = (
      req.get('authorization') || ''
    ).replace(/^Bearer\s+/i, '');

    const expected = sensorSecret.value();

    if (
      !supplied ||
      supplied.length !== expected.length ||
      !crypto.timingSafeEqual(
        Buffer.from(supplied),
        Buffer.from(expected)
      )
    ) {
      return res.status(401).send('Unauthorized');
    }

    const body = req.body || {};

    const deviceId = clean(body.deviceId, 40);
    const gasValue = Number(body.gasValue);
    const rainValue = Number(body.rainValue);
    const status = clean(body.status, 32);

    if (
      !/^[a-zA-Z0-9_-]{1,40}$/.test(deviceId) ||
      !Number.isInteger(gasValue) ||
      gasValue < 0 ||
      gasValue > 4095 ||
      ![0, 1].includes(rainValue) ||
      ![
        'NORMAL',
        'GAS_WARNING',
        'WATER_WARNING',
        'GAS_AND_WATER_WARNING'
      ].includes(status)
    ) {
      return res.status(400).send('Invalid sensor payload');
    }

    const timestamp = Date.now();

    await db.ref(`sensors/${deviceId}`).set({
      deviceId,
      gasValue,
      rainValue,
      status,
      timestamp
    });

    return res.status(202).json({
      accepted: true
    });
  }
);


// ==========================================
// 6. SENSOR STATE CHANGE ALERTS
// ==========================================

exports.recordSensorStateChange = onValueWritten(
  {
    ref: '/sensors/{deviceId}',
    region: 'us-central1'
  },
  async (event) => {
    const before = event.data.before.val();
    const after = event.data.after.val();

    if (!after || before?.status === after.status) {
      return;
    }

    const warning = after.status !== 'NORMAL';

    if (!warning) {
      return;
    }

    const alertType =
      after.status.includes('GAS') &&
      after.status.includes('WATER')
        ? 'GAS_AND_WATER'
        : after.status.includes('GAS')
          ? 'GAS'
          : 'WATER';

    const alertRef = db.ref('alerts').push();

    const alert = {
      alertId: alertRef.key,
      deviceId: event.params.deviceId,
      alertType,
      sensorValue: after.gasValue,
      rainValue: after.rainValue,
      timestamp: after.timestamp || Date.now(),
      acknowledged: false,
      status: 'active'
    };

    await alertRef.set(alert);

    const title = alertType.includes('GAS')
      ? 'GAS ALERT'
      : 'WATER ALERT';

    const body = alertType.includes('GAS')
      ? `Abnormal gas reading from ${event.params.deviceId}.`
      : `Water detected by ${event.params.deviceId}.`;

    await notifyTeam(
      title,
      body,
      {
        type: 'sensor',
        alertId: alertRef.key,
        deviceId: event.params.deviceId
      }
    );
  }
);


// ==========================================
// 7. VERIFY AUTHORIZED TEAM MEMBER
// ==========================================

async function requireActiveTeamMember(request) {
  const uid = request.auth?.uid;

  if (typeof uid !== 'string' || !uid) {
    throw new HttpsError(
      'unauthenticated',
      'Sign in is required.'
    );
  }

  const member = await db.ref(`teamMembers/${uid}`).get();

  if (
    !member.exists() ||
    member.child('active').val() !== true
  ) {
    throw new HttpsError(
      'permission-denied',
      'This account is not an active team member.'
    );
  }

  return uid;
}


// ==========================================
// 8. ADMIN: LIST ALL COMPLAINTS
// ==========================================

exports.adminListComplaints = onCall(
  {
    region: 'us-central1',
    maxInstances: 10,
    enforceAppCheck: true
  },
  async (request) => {
    await requireActiveTeamMember(request);

    const snapshot = await db.ref('complaints').get();

    if (!snapshot.exists()) {
      return { complaints: [] };
    }

    const complaints = [];

    snapshot.forEach((child) => {
      const item = child.val() || {};

      // Exclude private contact details and image paths.
      complaints.push({
        complaintId: String(
          item.complaintId || child.key
        ),
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title
            : String(item.category || 'Campus report'),
        description:
          typeof item.description === 'string'
            ? item.description
            : '',
        location:
          typeof item.location === 'string'
            ? item.location
            : '',
        area:
          typeof item.area === 'string'
            ? item.area
            : '',
        category:
          typeof item.category === 'string'
            ? item.category
            : 'Other',
        timestamp:
          Number.isFinite(item.timestamp)
            ? item.timestamp
            : null,
        status:
          typeof item.status === 'string'
            ? item.status
            : 'Submitted'
      });
    });

    complaints.sort(
      (a, b) => (b.timestamp || 0) - (a.timestamp || 0)
    );

    return { complaints };
  }
);


// ==========================================
// 9. ADMIN: UPDATE COMPLAINT STATUS
// ==========================================

exports.adminUpdateComplaintStatus = onCall(
  {
    region: 'us-central1',
    maxInstances: 10,
    enforceAppCheck: true
  },
  async (request) => {
    const uid = await requireActiveTeamMember(request);

    const suppliedId = request.data?.complaintId;
    const status = request.data?.status;

    if (
      typeof suppliedId !== 'string' ||
      !/^TNF-[A-F0-9]{8}$/.test(
        suppliedId.trim().toUpperCase()
      )
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Invalid complaint ID.'
      );
    }

    if (
      typeof status !== 'string' ||
      !ADMIN_STATUSES.has(status)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Invalid complaint status.'
      );
    }

    const complaintId = suppliedId.trim().toUpperCase();

    const ref = db.ref(`complaints/${complaintId}`);

    const result = await ref.transaction((item) => {
      if (!item) {
        return;
      }

      const now = Date.now();

      const history = Array.isArray(item.statusHistory)
        ? item.statusHistory
        : [];

      if (item.status !== status) {
        history.push({
          status,
          timestamp: now,
          updatedBy: uid
        });
      }

      item.status = status;
      item.updatedAt = now;
      item.statusHistory = history;

      return item;
    });

    if (!result.committed) {
      throw new HttpsError(
        'not-found',
        'No report was found for that ID.'
      );
    }

    return {
      complaintId,
      status: result.snapshot.child('status').val()
    };
  }
);
