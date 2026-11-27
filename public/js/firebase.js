import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js';
import { firebaseConfig } from './firebase-config.js';

let functions;
export function getBackend() {
  if (!functions) {
    const app = initializeApp(firebaseConfig);
    functions = getFunctions(app);
  }
  return functions;
}
export function callBackend(name, payload) {
  return httpsCallable(getBackend(), name)(payload);
}
export function formatDate(value) {
  if (!value) return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
export function showNotice(element, message, kind = 'error') {
  element.textContent = message;
  element.className = `notice notice-${kind}`;
  element.hidden = false;
}
export function friendlyError(error) {
  const code = error?.code || '';
  if (code.includes('functions/not-found')) return 'We could not find a report with that ID. Check it and try again.';
  if (code.includes('functions/invalid-argument')) return error.message || 'Please check the information and try again.';
  if (code.includes('functions/unavailable') || code.includes('network')) return 'The service is temporarily unavailable. Please try again in a moment.';
  return 'Something went wrong. Please try again. If this keeps happening, contact the campus team.';
}
