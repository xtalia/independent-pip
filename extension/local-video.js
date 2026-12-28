// An explicitly selected file stays in the chooser's own video element.
(() => {
  'use strict';
  const input = document.querySelector('#local-file');
  const choose = document.querySelector('#local-choose');
  const params = new URLSearchParams(location.search);
  if (params.has('popup') || (!params.has('source') && !params.has('local'))) {
    choose.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('picker.html?local=1') }).catch(error => {
        document.querySelector('#status').textContent = error.message;
      });
    });
    return;
  }
  const open = document.querySelector('#local-open');
  const status = document.querySelector('#local-status');
  const video = document.querySelector('#local-video');
  const section = document.querySelector('#local-player');
  const frame = document.querySelector('#local-frame');
  const localOnly = params.has('local');
  if (localOnly) {
    open.before(choose);
    document.querySelector('title').removeAttribute('data-i18n');
  }
  document.querySelector('#local-reset').addEventListener('click', () => {
    frame.style.removeProperty('width');
    frame.style.removeProperty('height');
  });
  let objectUrl;
  let pipWindow;
  let opening = false;

  function updateButtons() {
    choose.disabled = opening;
    if (localOnly) {
      document.title = IndependentPiPI18n.getMessage('localVideo') + ' — Independent PiP';
      choose.classList.toggle('primary', video.hidden);
      choose.querySelector('span').textContent = IndependentPiPI18n.getMessage(video.hidden ? 'chooseFile' : 'changeFile');
    }
    open.disabled = opening || video.hidden;
    open.textContent = pipWindow ? IndependentPiPI18n.getMessage('closePiP') : IndependentPiPI18n.getMessage('openInPiP');
  }
  function select(files) {
    if (!files.length) return;
    if (files.length !== 1) {
      status.textContent = IndependentPiPI18n.getMessage('oneFileAtATime');
      return;
    }
    if (opening) {
      status.textContent = IndependentPiPI18n.getMessage('waitForPiP');
      return;
    }
    const [file] = files;
    pipWindow?.close();
    video.pause();
    video.hidden = true;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    video.title = file.name;
    video.src = objectUrl;
    status.textContent = IndependentPiPI18n.getMessage('openingFile', String(file.name));
    updateButtons();
  }

  updateButtons();
  IndependentPiPI18n.subscribe(() => {
    updateButtons();
    if (video.error) status.textContent = IndependentPiPI18n.getMessage('filePlaybackFailed', video.title);
  });
  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    select(input.files);
    input.value = '';
  });
  video.addEventListener('loadeddata', () => {
    if (frame.classList.toggle('audio-only', !video.videoWidth)) frame.style.removeProperty('height');
    video.hidden = false;
    status.textContent = video.title;
    updateButtons();
  });
  video.addEventListener('error', () => {
    video.hidden = true;
    status.textContent = IndependentPiPI18n.getMessage('filePlaybackFailed', String(video.title));
    updateButtons();
  });

  for (const type of ['dragenter', 'dragover']) document.addEventListener(type, event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    section.classList.add('file-hover');
  });
  document.addEventListener('dragleave', event => {
    if (!event.relatedTarget) section.classList.remove('file-hover');
  });
  document.addEventListener('drop', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    section.classList.remove('file-hover');
    select(event.dataTransfer.files);
  });

  open.addEventListener('click', async () => {
    if (pipWindow) { pipWindow.close(); return; }
    opening = true;
    updateButtons();
    // Snapshot synchronously before requestWindow, without awaiting an IPC round trip.
    const windowSnapshot = chrome.windows.getAll().then(windows => windows.map(win => win.id), () => null);
    try {
      const result = await IndependentPiPOpen(IndependentPiPMedia.id(video), { documentOnly: true, title: video.title, windowSnapshot });
      if (!result.ok) {
        status.textContent = result.message;
        return;
      }
      const opened = window.documentPictureInPicture.window;
      if (opened) {
        pipWindow = opened;
        opened.addEventListener('pagehide', () => {
          if (pipWindow === opened) {
            pipWindow = undefined;
            updateButtons();
          }
        }, { once: true });
      }
      status.textContent = video.title;
    } finally {
      opening = false;
      updateButtons();
    }
  });
  window.addEventListener('pagehide', event => {
    if (objectUrl && !event.persisted) URL.revokeObjectURL(objectUrl);
  });
})();
