
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';

import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js';

import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

import {
  getFunctions,
  httpsCallable
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js';

import { firebaseConfig } from './firebase-config.js';

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase App Check
const appCheck = initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(
    '6LeXnDUuAAAAAAxBvlVZOtQAQTNcVZfgSB5LxaYM'
  ),
  isTokenAutoRefreshEnabled: true
});

// Initialize Authentication and Cloud Functions
const auth = getAuth(app);
const functions = getFunctions(app);

const googleProvider = new GoogleAuthProvider();

const authView = document.querySelector('#auth-view');
const dashboardView = document.querySelector('#dashboard-view');
const authMessage = document.querySelector('#auth-message');
const dashboardMessage = document.querySelector('#dashboard-message');
const complaintList = document.querySelector('#complaint-list');
const searchInput = document.querySelector('#search-input');
const statusFilter = document.querySelector('#status-filter');

let complaints = [];
let activeUser = null;
let unsubscribeAuth = null;

const call = (name, data = {}) =>
  httpsCallable(functions, name)(data);

// Display messages
function showMessage(node, text, kind = 'error') {
  node.textContent = text;
  node.className = `notice${kind === 'success' ? ' notice-success' : ''}`;
  node.hidden = false;
}

function friendlyAuthError(error) {
  const code = error?.code || '';

  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found')
  ) {
    return 'Email or password is incorrect.';
  }

  if (code.includes('popup-closed')) {
    return 'The Google sign-in window was closed before completion.';
  }

  if (
    code.includes('unauthorized') ||
    code.includes('permission-denied')
  ) {
    return 'This account is not authorized for the team dashboard.';
  }

  if (code.includes('network')) {
    return 'Network connection problem. Please try again.';
  }

  return 'Sign-in failed. Check your details and try again.';
}

function isTeamAuthorizationError(error) {
  return (
    error?.code?.includes('permission-denied') ||
    error?.code?.includes('unauthenticated')
  );
}

function escapeText(value) {
  return String(value ?? '');
}

function dateLabel(value) {
  if (!value) return '—';

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium'
      }).format(date);
}

// Normalize complaint statuses
function normalizedStatus(status) {
  if (status === 'Resolved') return 'Resolved';
  if (status === 'In Progress') return 'In Progress';
  return 'Pending';
}

function statusClass(status) {
  return normalizedStatus(status)
    .toLowerCase()
    .replaceAll(' ', '-');
}

// Render complaints
function render() {
  const query = searchInput.value.trim().toLowerCase();
  const filter = statusFilter.value;

  const rows = complaints.filter((item) => {
    const searchable = [
      item.complaintId,
      item.title,
      item.description,
      item.location,
      item.category
    ].join(' ').toLowerCase();

    return (
      (!query || searchable.includes(query)) &&
      (filter === 'all' || normalizedStatus(item.status) === filter)
    );
  });

  complaintList.replaceChildren();

  rows.forEach((item) => {
    const tr = document.createElement('tr');

    const complaintCell = document.createElement('td');

    const title = document.createElement('div');
    title.className = 'complaint-title';
    title.textContent = escapeText(
      item.title || item.category || 'Campus report'
    );

    const id = document.createElement('div');
    id.className = 'complaint-id';
    id.textContent = escapeText(item.complaintId);

    const description = document.createElement('div');
    description.className = 'description-text';
    description.textContent = escapeText(item.description || '');

    complaintCell.append(title, id, description);

    const locationCell = document.createElement('td');
    locationCell.className = 'location-text';
    locationCell.textContent =
      [item.location, item.area]
        .filter(Boolean)
        .map(escapeText)
        .join(' · ') || '—';

    const categoryCell = document.createElement('td');

    const category = document.createElement('span');
    category.className = 'category-text';
    category.textContent = escapeText(item.category || 'Other');

    categoryCell.append(category);

    const dateCell = document.createElement('td');
    dateCell.className = 'date-text';
    dateCell.textContent = dateLabel(item.timestamp);

    const statusCell = document.createElement('td');

    const select = document.createElement('select');
    select.className = `status-select status-${statusClass(item.status)}`;
    select.setAttribute(
      'aria-label',
      `Update status for ${item.complaintId}`
    );

    ['Pending', 'In Progress', 'Resolved'].forEach((value) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      select.append(option);
    });

    select.value = normalizedStatus(item.status);

    select.addEventListener('change', () => updateStatus(item, select));

    statusCell.append(select);

    tr.append(
      complaintCell,
      locationCell,
      categoryCell,
      dateCell,
      statusCell
    );

    complaintList.append(tr);
  });

  document.querySelector('#empty-state').hidden = rows.length > 0;
  document.querySelector('.table-wrap').hidden = rows.length === 0;

  document.querySelector('#results-count').textContent =
    `${rows.length} ${rows.length === 1 ? 'report' : 'reports'}`;

  document.querySelector('#nav-count').textContent =
    String(complaints.length);

  document.querySelector('#stat-total').textContent =
    String(complaints.length);

  document.querySelector('#stat-pending').textContent =
    String(
      complaints.filter(
        (item) => normalizedStatus(item.status) === 'Pending'
      ).length
    );

  document.querySelector('#stat-progress').textContent =
    String(
      complaints.filter(
        (item) => normalizedStatus(item.status) === 'In Progress'
      ).length
    );

  document.querySelector('#stat-resolved').textContent =
    String(
      complaints.filter(
        (item) => normalizedStatus(item.status) === 'Resolved'
      ).length
    );
}

// Load complaints
async function loadComplaints() {
  dashboardMessage.hidden = true;

  complaintList.innerHTML =
    '<tr><td class="loading-cell" colspan="5"><span class="spinner"></span> Loading complaints…</td></tr>';

  document.querySelector('.table-wrap').hidden = false;
  document.querySelector('#empty-state').hidden = true;

  try {
    const response = await call('adminListComplaints');

    complaints = response.data.complaints || [];

    render();
  } catch (error) {
    if (isTeamAuthorizationError(error)) {
      showMessage(
        dashboardMessage,
        'Your team authorization is no longer active. You have been signed out.'
      );

      await signOut(auth);
      return;
    }

    complaintList.replaceChildren();
    document.querySelector('.table-wrap').hidden = true;

    showMessage(
      dashboardMessage,
      'Could not load reports. Check your connection and try again.'
    );
  }
}

// Update complaint status
async function updateStatus(item, select) {
  const previous = normalizedStatus(item.status);
  const nextStatus = select.value;

  select.disabled = true;
  dashboardMessage.hidden = true;

  try {
    await call('adminUpdateComplaintStatus', {
      complaintId: item.complaintId,
      status: nextStatus
    });

    item.status = nextStatus;

    render();

    showMessage(
      dashboardMessage,
      `${item.complaintId} updated to ${nextStatus}.`,
      'success'
    );
  } catch (error) {
    select.value = previous;
    select.disabled = false;

    if (isTeamAuthorizationError(error)) {
      showMessage(
        dashboardMessage,
        'Your team authorization could not be verified. Please sign in again.'
      );

      await signOut(auth);
      return;
    }

    showMessage(
      dashboardMessage,
      'Could not update this report. Please try again.'
    );
  }
}

// Verify team authorization after sign-in
async function finishSignIn(user) {
  authMessage.hidden = true;

  try {
    const response = await call('adminListComplaints');

    activeUser = user;
    complaints = response.data.complaints || [];

    const displayName =
      user.displayName || user.email || 'Team member';

    document.querySelector('#user-name').textContent = displayName;

    document.querySelector('#user-avatar').textContent =
      displayName.trim().charAt(0).toUpperCase();

    authView.hidden = true;
    dashboardView.hidden = false;

    render();
  } catch (error) {
    await signOut(auth);

    authView.hidden = false;
    dashboardView.hidden = true;

    showMessage(
      authMessage,
      isTeamAuthorizationError(error)
        ? 'This account is not on the authorized ThinkNova team. Contact your administrator.'
        : 'Unable to verify team access. Please try again.'
    );
  }
}

// Google login
document
  .querySelector('#google-login')
  .addEventListener('click', async (event) => {
    const button = event.currentTarget;

    button.disabled = true;
    authMessage.hidden = true;

    try {
      const result = await signInWithPopup(auth, googleProvider);
      await finishSignIn(result.user);
    } catch (error) {
      showMessage(authMessage, friendlyAuthError(error));
    } finally {
      button.disabled = false;
    }
  });

// Email and password login
document
  .querySelector('#login-form')
  .addEventListener('submit', async (event) => {
    event.preventDefault();

    const button = document.querySelector('#email-login');

    button.disabled = true;
    authMessage.hidden = true;

    try {
      const result = await signInWithEmailAndPassword(
        auth,
        event.currentTarget.elements.email.value.trim(),
        event.currentTarget.elements.password.value
      );

      await finishSignIn(result.user);
    } catch (error) {
      showMessage(authMessage, friendlyAuthError(error));
    } finally {
      button.disabled = false;
    }
  });

// Logout
document
  .querySelector('#logout-button')
  .addEventListener('click', () => signOut(auth));

// Refresh complaints
document
  .querySelector('#refresh-button')
  .addEventListener('click', loadComplaints);

// Search and filter
searchInput.addEventListener('input', render);
statusFilter.addEventListener('change', render);

// Mobile sidebar
document
  .querySelector('#menu-button')
  .addEventListener('click', (event) => {
    const sidebar = document.querySelector('#sidebar');
    const scrim = document.querySelector('#sidebar-scrim');

    const open = sidebar.classList.toggle('open');

    scrim.classList.toggle('show', open);

    event.currentTarget.setAttribute(
      'aria-expanded',
      String(open)
    );
  });

document
  .querySelector('#sidebar-scrim')
  .addEventListener('click', () => {
    document.querySelector('#sidebar').classList.remove('open');

    document.querySelector('#sidebar-scrim').classList.remove('show');

    document
      .querySelector('#menu-button')
      .setAttribute('aria-expanded', 'false');
  });

// Monitor authentication state
unsubscribeAuth = onAuthStateChanged(auth, (user) => {
  if (!user) {
    activeUser = null;
    authView.hidden = false;
    dashboardView.hidden = true;
    complaints = [];
    return;
  }

  if (activeUser?.uid === user.uid) return;

  finishSignIn(user);
});

// Cleanup
window.addEventListener('beforeunload', () => {
  unsubscribeAuth?.();
});
