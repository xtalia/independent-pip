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
  let objectUrl;
  let pipWindow;
  let opening = false;

  function updateButtons() {
    choose.disabled = opening;
    open.disabled = opening || video.hidden;
    open.textContent = pipWindow ? 'Закрыть PiP' : 'В PiP';
  }
  function select(files) {
    if (!files.length) return;
    if (files.length !== 1) {
      status.textContent = 'Выбери один файл за раз.';
      return;
    }
    if (opening) {
      status.textContent = 'Подожди, пока откроется PiP, и попробуй снова.';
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
    status.textContent = `Открываем ${file.name}…`;
    updateButtons();
  }

  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    select(input.files);
    input.value = '';
  });
  video.addEventListener('loadeddata', () => {
    video.hidden = video.videoWidth === 0;
    status.textContent = video.hidden ? 'В этом файле нет видеодорожки.' : video.title;
    updateButtons();
  });
  video.addEventListener('error', () => {
    video.hidden = true;
    status.textContent = `Chrome не смог воспроизвести «${video.title}». Проверь формат, кодек или целостность файла.`;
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
