const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.database();
const ALLOWED_STATUSES = new Set(['Pending', 'In Progress', 'Resolved']);
const COMPLAINT_ID_PATTERN = /^TNF-[A-F0-9]{8}$/;

// teamMembers/{uid} is the server-managed allowlist. Realtime Database rules
// deny all public reads and writes, so callers cannot grant themselves access.
async function requireActiveTeamMember(request) {
  const uid = request.auth?.uid;
  if (typeof uid !== 'string' || !uid) {
    throw new HttpsError('unauthenticated', 'Sign in is required.');
  }

  const member = await db.ref(`teamMembers/${uid}`).get();
  if (!member.exists() || member.child('active').val() !== true) {
    throw new HttpsError('permission-denied', 'This account is not an active team member.');
  }
  return uid;
}

exports.adminListComplaints = onCall({ region: 'us-central1', maxInstances: 10 }, async (request) => {
  await requireActiveTeamMember(request);

  const snapshot = await db.ref('complaints').get();
  if (!snapshot.exists()) return { complaints: [] };

  const complaints = [];
  snapshot.forEach((child) => {
    const item = child.val() || {};
    // Return only fields the dashboard renders. Names, contact details, image
    // paths, and other private record fields are deliberately excluded.
    complaints.push({
      complaintId: String(item.complaintId || child.key),
      title: typeof item.title === 'string' && item.title.trim() ? item.title : String(item.category || 'Campus report'),
      description: typeof item.description === 'string' ? item.description : '',
      location: typeof item.location === 'string' ? item.location : '',
      area: typeof item.area === 'string' ? item.area : '',
      category: typeof item.category === 'string' ? item.category : 'Other',
      timestamp: Number.isFinite(item.timestamp) ? item.timestamp : null,
      status: typeof item.status === 'string' ? item.status : 'Pending'
    });
  });
  complaints.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  return { complaints };
});

exports.adminUpdateComplaintStatus = onCall({ region: 'us-central1', maxInstances: 10 }, async (request) => {
  const uid = await requireActiveTeamMember(request);
  const suppliedId = request.data?.complaintId;
  const status = request.data?.status;

  if (typeof suppliedId !== 'string' || !COMPLAINT_ID_PATTERN.test(suppliedId.trim().toUpperCase())) {
    throw new HttpsError('invalid-argument', 'Invalid complaint ID.');
  }
  if (typeof status !== 'string' || !ALLOWED_STATUSES.has(status)) {
    throw new HttpsError('invalid-argument', 'Invalid complaint status.');
  }

  const complaintId = suppliedId.trim().toUpperCase();
  const ref = db.ref(`complaints/${complaintId}`);
  const result = await ref.transaction((item) => {
    if (!item) return;

    const now = Date.now();
    const history = Array.isArray(item.statusHistory) ? item.statusHistory : [];
    if (item.status !== status) {
      history.push({ status, timestamp: now, updatedBy: uid });
    }
    item.status = status;
    item.updatedAt = now;
    item.statusHistory = history;
    return item;
  });

  if (!result.committed) throw new HttpsError('not-found', 'Complaint not found.');
  return { complaintId, status, updatedAt: result.snapshot.child('updatedAt').val() };
});
