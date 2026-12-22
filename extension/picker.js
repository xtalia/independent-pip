'use strict';
(async () => {
const params = new URLSearchParams(location.search);
const menu = !params.has('local') && (!params.has('source') || params.has('popup'));
document.querySelector('#picker-settings').addEventListener('click', async () => {
  try {
    await chrome.runtime.openOptionsPage();
    if (menu) window.close();
  } catch (error) {
    document.querySelector(params.has('local') ? '#local-status' : '#status').textContent = error.message;
  }
});
if (params.has('local')) {
  document.body.classList.add('local-only');
  document.querySelector('h1').textContent = 'Локальный видеофайл';
  document.body.dataset.ready = 'true';
  return;
}
if (menu) document.body.classList.add('toolbar-popup');
const origins = ['http://*/*', 'https://*/*'];
const activeTabId = menu ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id : undefined;
const sourceTabId = params.has('source') ? Number(params.get('source')) : activeTabId;
if (params.has('popup') && sourceTabId !== activeTabId) {
  window.close();
  return;
}
const status = document.querySelector('#status');
const refreshButton = document.querySelector('#refresh');
if (!Number.isInteger(sourceTabId)) {
  status.textContent = 'Не удалось определить текущую вкладку.';
  refreshButton.disabled = true;
  document.body.dataset.ready = 'true';
  return;
}
const videos = document.querySelector('#videos');
const settings = globalThis.IndependentPiPSettings;
const explanations = {
  blocked: 'Запрещено открывать в PiP: сайт или браузер ограничил доступ.',
  mediaError: 'Не удалось загрузить или воспроизвести видео.',
  notReady: 'Видео ещё не готово. Запусти его на странице и обнови список.',
  noVideoTrack: 'У медиа нет видеодорожки.',
  inaccessibleFrame: 'Недоступные встроенные фреймы не проверены. Если видео внутри, попробуй открыть страницу плеера отдельно.',
  unscanned: 'Не удалось проверить эту вкладку.',
};
let generation = 0;
let iconPreferences;
function renderFavicon(name) {
  name.querySelector('.video-favicon')?.remove();
  const { showFavicons, loadFavicons } = iconPreferences;
  const direct = loadFavicons && name.dataset.directFavicon;
  if (!showFavicons && !direct) return;
  const icon = document.createElement('img');
  icon.className = 'video-favicon';
  icon.alt = '';
  icon.loading = 'lazy';
  icon.referrerPolicy = 'no-referrer';
  if (direct) icon.crossOrigin = 'anonymous';
  const cachedUrl = () => {
    const url = new URL(chrome.runtime.getURL('/_favicon/'));
    url.searchParams.set('pageUrl', name.dataset.favicon);
    url.searchParams.set('size', '16');
    return url.href;
  };
  const remove = () => icon.remove();
  icon.addEventListener('error', () => {
    if (direct && showFavicons && icon.parentNode === name) {
      icon.addEventListener('error', remove, { once: true });
      icon.removeAttribute('crossorigin');
      icon.src = cachedUrl();
    } else remove();
  }, { once: true });
  icon.src = direct || cachedUrl();
  name.prepend(icon);
}
function showVideo(video, tab, title, duplicate, pageUrl, directFavicon) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `video${video.playing ? ' playing' : ''}`;
  button.dataset.videoId = video.id;
  button.dataset.tabId = String(tab.tabId);
  if (video.frame) button.dataset.frameHost = video.frameHost;
  const origin = video.frameHost || tab.site || tab.tabTitle;
  const description = duplicate && tab.tabTitle !== title ? tab.tabTitle || origin : origin;
  const native = video.frame && 'Нативный PiP';
  const state = video.playing ? 'Играет' : video.notReady ? 'Не готово' : 'На паузе';
  button.title = video.notReady ? explanations.notReady : [...new Set([title, duplicate && description, origin, native].filter(Boolean))].join(' · ');
  button.setAttribute('aria-label', [title, state, duplicate && description, native].filter(Boolean).join(', '));
  const mark = document.createElement('span');
  mark.className = 'video-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = video.playing ? '▶' : video.notReady ? '⏳' : '⏸';
  const label = document.createElement('strong');
  label.textContent = title;
  const name = document.createElement('span');
  name.className = 'video-name';
  if (pageUrl) {
    name.dataset.favicon = pageUrl;
    name.dataset.directFavicon = directFavicon;
    renderFavicon(name);
  }
  name.append(label);
  button.append(mark, name);
  if (duplicate && description) {
    const meta = document.createElement('span');
    meta.className = 'video-origin';
    meta.textContent = description;
    button.append(meta);
  }
  if (video.notReady) {
    // Keep the row focusable and hoverable for the unavailable-state explanation.
    button.setAttribute('aria-disabled', 'true');
    button.setAttribute('aria-description', explanations.notReady);
    return button;
  }
  button.addEventListener('click', async () => {
    const buttons = videos.querySelectorAll('button:not([aria-disabled])');
    buttons.forEach(item => { item.disabled = true; });
    status.textContent = 'Открываем PiP…';
    try {
      // Issue sendMessage before any await to preserve the selection gesture.
      const result = await IndependentPiPPickerClient.select(tab.tabId, video.id, video.frame);
      if (!result?.ok) throw new Error(result?.message || 'Не удалось открыть видео. Обнови список.');
      window.close();
    } catch (error) {
      status.textContent = error.message;
      buttons.forEach(item => { item.disabled = false; });
    }
  });
  return button;
}
const videoTitle = (video, tab, index) => video.title || (tab.videos.length === 1 && tab.tabTitle) || `Видео ${index + 1}`;
function showTab(tab, titleCounts) {
  const section = document.createElement('section');
  section.className = 'video-group';
  if (tab.videos.length !== 1) {
    const heading = document.createElement('h2');
    const name = tab.tabTitle || tab.site;
    heading.textContent = tab.current ? ['Текущая вкладка', name].filter(Boolean).join(' · ') : name || 'Вкладка';
    section.append(heading);
  }
  const notes = tab.issues.map(issue => explanations[issue]);
  if (!tab.videos.length && !tab.issues.length) notes.push('На этой вкладке доступные HTML5-видео не найдены.');
  if (notes.length) {
    const summary = document.createElement('p');
    summary.className = 'video-notes';
    summary.textContent = notes.join(' ');
    section.append(summary);
  }
  const rows = document.createElement('div');
  rows.className = 'video-rows';
  const pageUrl = /^https?:\/\//i.test(tab.pageUrl || '') ? tab.pageUrl : '';
  const directFavicon = !pageUrl ? '' : /^(?:https?:\/\/|data:image\/)/i.test(tab.favIconUrl || '')
    ? tab.favIconUrl : new URL('/favicon.ico', pageUrl).href;
  for (const [index, video] of tab.videos.entries()) {
    const title = videoTitle(video, tab, index);
    rows.append(showVideo(video, tab, title, titleCounts.get(title) > 1, pageUrl, directFavicon));
  }
  section.append(rows);
  return section;
}
async function refresh() {
  const request = ++generation;
  refreshButton.disabled = true;
  document.body.dataset.ready = 'false';
  status.textContent = 'Ищем доступные видео…';
  try {
    const [result, prefs] = await Promise.all([
      IndependentPiPPickerClient.requestList(sourceTabId),
      settings.read().catch(() => settings.defaults),
    ]);
    if (request !== generation) return;
    if (!result?.ok) throw new Error(result?.message || 'Не удалось получить список видео.');
    document.querySelector('#access').hidden = result.granted;
    const { currentTab, otherTabs } = result;
    const tabs = [{ ...currentTab, current: true }, ...otherTabs];
    const titleCounts = new Map();
    let count = 0;
    for (const tab of tabs) {
      for (const [index, video] of tab.videos.entries()) {
        if (!video.notReady) count++;
        const title = videoTitle(video, tab, index);
        titleCounts.set(title, (titleCounts.get(title) || 0) + 1);
      }
    }
    iconPreferences = { ...prefs, ...iconPreferences };
    videos.replaceChildren(...tabs.map(tab => showTab(tab, titleCounts)));
    document.querySelector('#count').textContent = `Видео: ${count}`;
    const note = count ? (menu ? '' : 'Выбор видео на паузе не запускает его.') : 'Доступных HTML5-видео не найдено.';
    status.textContent = [note, result.incomplete && 'Список частичный: некоторые вкладки не ответили или недоступны. Можно повторить поиск.'].filter(Boolean).join(' ');
  } catch (error) { if (request === generation) status.textContent = error.message; }
  finally {
    if (request === generation) { refreshButton.disabled = false; document.body.dataset.ready = 'true'; }
  }
}
document.querySelector('#grant-access').addEventListener('click', async () => {
  try {
    if (menu) {
      await chrome.tabs.create({ url: chrome.runtime.getURL(`picker.html?source=${sourceTabId}`) });
      window.close();
      return;
    }
    const granted = await chrome.permissions.request({ origins });
    if (granted) await refresh();
    else status.textContent = 'Доступ не предоставлен. Видео текущей вкладки остаются доступны; можно повторить запрос.';
  } catch (error) { status.textContent = error.message; }
});
refreshButton.addEventListener('click', refresh);
chrome.permissions.onRemoved.addListener(() => refresh());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const cache = changes[settings.key];
  const direct = changes[settings.loadFaviconsKey];
  const cacheChanged = cache && (cache.oldValue?.showFavicons === true) !== (cache.newValue?.showFavicons === true);
  if (!cacheChanged && !direct) return;
  iconPreferences = {
    ...iconPreferences,
    ...(cacheChanged && { showFavicons: cache.newValue?.showFavicons === true }),
    ...(direct && { loadFavicons: direct.newValue === true }),
  };
  for (const name of videos.querySelectorAll('.video-name[data-favicon]')) renderFavicon(name);
});
refresh();
})();
