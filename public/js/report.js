
import { apiRequest, friendlyError, showNotice } from './firebase.js';

const form = document.querySelector('#complaint-form');

if (form) {
  const message = document.querySelector('#form-message');
  const button = document.querySelector('#submit-button');
  const description = form.elements.description;
  const fileInput = document.querySelector('#image');

  description.addEventListener('input', () => {
    document.querySelector('#description-count').textContent =
      description.value.length;
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];

    document.querySelector('#image-name').textContent =
      file ? file.name : '';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    message.hidden = true;

    if (!form.reportValidity()) return;

    const file = fileInput.files?.[0];

    if (file) {
      showNotice(
        message,
        'Image uploads are temporarily unavailable. Please remove the image and submit without it.'
      );
      return;
    }

    const data = Object.fromEntries(new FormData(form).entries());

    // Remove the image field before sending JSON.
    delete data.image;

    button.disabled = true;
    button.innerHTML = '<span class="spinner"></span> Sending report…';

    try {
      const result = await apiRequest('/api/complaints', {
        method: 'POST',
        body: data
      });

      document.querySelector('#new-complaint-id').textContent =
        result.complaintId;

      document.querySelector('#track-new-complaint').href =
        `/track.html?id=${encodeURIComponent(result.complaintId)}`;

      form.hidden = true;
      document.querySelector('#success-card').hidden = false;

      window.scrollTo({ top: 0, behavior: 'smooth' });

    } catch (error) {
      showNotice(message, friendlyError(error));

    } finally {
      button.disabled = false;
      button.innerHTML =
        'Submit complaint <span aria-hidden="true">→</span>';
    }
  });

  document.querySelector('#copy-id').addEventListener('click', async () => {
    const id = document.querySelector('#new-complaint-id').textContent;

    try {
      await navigator.clipboard.writeText(id);

      document.querySelector('#copy-id').textContent = 'Copied!';

      setTimeout(() => {
        document.querySelector('#copy-id').textContent = 'Copy ID';
      }, 1800);

    } catch {
      showNotice(
        message,
        `Your complaint ID is ${id}. Please save it somewhere safe.`,
        'success'
      );
    }
  });
}
