import { callBackend, friendlyError, showNotice } from './firebase.js';
const form = document.querySelector('#complaint-form');
if (form) {
  const message = document.querySelector('#form-message');
  const button = document.querySelector('#submit-button');
  const description = form.elements.description;
  const fileInput = document.querySelector('#image');
  description.addEventListener('input', () => document.querySelector('#description-count').textContent = description.value.length);
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    document.querySelector('#image-name').textContent = file ? file.name : '';
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.hidden = true;
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form).entries());
    const file = fileInput.files?.[0];
    if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024)) {
      showNotice(message, 'Please choose a JPG, PNG or WebP image smaller than 4 MB.');
      return;
    }
    button.disabled = true;
    button.innerHTML = '<span class="spinner"></span> Sending report…';
    try {
      if (file) data.image = await toDataUrl(file);
      const result = await callBackend('submitComplaint', data);
      document.querySelector('#new-complaint-id').textContent = result.data.complaintId;
      document.querySelector('#track-new-complaint').href = `/track.html?id=${encodeURIComponent(result.data.complaintId)}`;
      form.hidden = true;
      document.querySelector('#success-card').hidden = false;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      showNotice(message, friendlyError(error));
    } finally {
      button.disabled = false;
      button.innerHTML = 'Submit complaint <span aria-hidden="true">→</span>';
    }
  });
  document.querySelector('#copy-id').addEventListener('click', async () => {
    const id = document.querySelector('#new-complaint-id').textContent;
    try {
      await navigator.clipboard.writeText(id);
      document.querySelector('#copy-id').textContent = 'Copied!';
      setTimeout(() => document.querySelector('#copy-id').textContent = 'Copy ID', 1800);
    } catch { showNotice(message, `Your complaint ID is ${id}. Please save it somewhere safe.`, 'success'); }
  });
}
function toDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}
