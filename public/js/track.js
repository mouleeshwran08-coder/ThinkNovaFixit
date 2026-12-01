
import {
  apiRequest,
  formatDate,
  friendlyError,
  showNotice
} from './firebase.js';

const form = document.querySelector('#track-form');

if (form) {
  const params = new URLSearchParams(location.search);

  if (params.has('id')) {
    document.querySelector('#complaint-id').value =
      params.get('id');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const message = document.querySelector('#track-message');
    const card = document.querySelector('#result-card');
    const button = document.querySelector('#track-button');

    card.hidden = true;
    message.hidden = true;

    button.disabled = true;
    button.innerHTML =
      '<span class="spinner"></span> Looking…';

    try {
      const complaintId =
        form.elements.complaintId.value.trim();

      const item = await apiRequest(
        `/api/track?id=${encodeURIComponent(complaintId)}`
      );

      document.querySelector('#result-id').textContent =
        item.complaintId;

      document.querySelector('#result-status').textContent =
        item.status;

      document.querySelector('#result-status').className =
        `status-pill status-${item.status.toLowerCase().replaceAll(' ', '-')}`;

      document.querySelector('#result-category').textContent =
        item.category;

      document.querySelector('#result-location').textContent =
        [item.location, item.area].filter(Boolean).join(' · ');

      document.querySelector('#result-submitted').textContent =
        formatDate(item.timestamp);

      document.querySelector('#result-updated').textContent =
        formatDate(item.updatedAt || item.timestamp);

      const timeline =
        document.querySelector('#status-timeline');

      timeline.replaceChildren();

      (
        item.statusHistory ||
        [{
          status: item.status,
          timestamp: item.updatedAt || item.timestamp
        }]
      ).forEach((entry) => {
        const row = document.createElement('li');
        row.className = 'timeline-item';

        const dot = document.createElement('span');
        dot.className = 'timeline-dot';

        const copy = document.createElement('span');
        copy.className = 'timeline-copy';

        const label = document.createElement('b');
        label.textContent = entry.status;

        const date = document.createElement('small');
        date.textContent = formatDate(entry.timestamp);

        copy.append(label, date);
        row.append(dot, copy);
        timeline.append(row);
      });

      card.hidden = false;

    } catch (error) {
      showNotice(message, friendlyError(error));

    } finally {
      button.disabled = false;
      button.innerHTML =
        'Find report <span>→</span>';
    }
  });
}
