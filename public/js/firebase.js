
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';

import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js';

import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

import { firebaseConfig } from './firebase-config.js';

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Keep Firebase App Check for Firebase services that use it.
const appCheck = initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(
    '6LeXnDUuAAAAAAxBvlVZOtQAQTNcVZfgSB5LxaYM'
  ),
  isTokenAutoRefreshEnabled: true
});

// Initialize Firebase Authentication
export const auth = getAuth(app);

// Cloudflare Worker API
const API_BASE_URL =
  'https://thinknovafixit-api.thinknovafixit.workers.dev';

// Shared API request helper
export async function apiRequest(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers
  };

  // Attach Firebase ID token when a user is signed in.
  const user = auth.currentUser;

  if (user) {
    const token = await user.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined
        ? undefined
        : JSON.stringify(options.body)
    });
  } catch {
    const error = new Error('Network connection failed.');
    error.status = 0;
    throw error;
  }

  let result;

  try {
    result = await response.json();
  } catch {
    result = {};
  }

  if (!response.ok) {
    const error = new Error(
      result.error || 'The request could not be completed.'
    );

    error.status = response.status;
    throw error;
  }

  return result;
}

// Date formatting
export function formatDate(value) {
  if (!value) return '—';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

// Display notices
export function showNotice(element, message, kind = 'error') {
  element.textContent = message;
  element.className = `notice notice-${kind}`;
  element.hidden = false;
}

// Friendly API errors
export function friendlyError(error) {
  if (error.status === 400) {
    return error.message || 'Please check the information and try again.';
  }

  if (error.status === 401) {
    return 'Please sign in again to continue.';
  }

  if (error.status === 403) {
    return 'You do not have permission to perform this action.';
  }

  if (error.status === 404) {
    return 'We could not find a report with that ID. Check it and try again.';
  }

  if (error.status === 503 || error.status === 0) {
    return 'The service is temporarily unavailable. Please try again in a moment.';
  }

  return 'Something went wrong. Please try again. If this keeps happening, contact the campus team.';
}
