'use strict';
(() => {
const origins = ['http://*/*', 'https://*/*'];
const sourceTabId = Number(new URLSearchParams(location.search).get('source'));
const status = document.querySelector('#status');
const refreshButton = document.querySelector('#refresh');
const videos = document.querySelector('#videos');
const explanations = {
  blocked: 'Запрещено открывать в PiP: сайт или браузер ограничил доступ.',
  mediaError: 'Не удалось загрузить или воспроизвести видео.',
  notReady: 'Видео ещё не готово. Запусти его на странице и обнови список.',
  noVideoTrack: 'У медиа нет видеодорожки.',
  inaccessibleFrame: 'Недоступные встроенные фреймы не проверены. Если видео внутри, попробуй открыть страницу плеера отдельно.',
  unscanned: 'Не удалось проверить эту вкладку.',
};
let generation = 0;
function showVideo(video, tabId) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `video${video.playing ? ' playing' : ''}`;
  button.dataset.videoId = video.id;
  button.dataset.tabId = String(tabId);
  if (video.frame) button.dataset.frameHost = video.frameHost;
  const title = document.createElement('strong');
  title.textContent = video.title;
  const detail = document.createElement('span');
  detail.textContent = `${video.playing ? '▶ Играет' : 'Ⅱ На паузе'} · ${video.width}×${video.height}`;
  if (video.frame) detail.textContent += ` · ${video.frameHost} · Нативный PiP`;
  button.append(title, detail);
  button.addEventListener('click', async () => {
    const buttons = [...videos.querySelectorAll('button')];
    buttons.forEach(item => { item.disabled = true; });
    status.textContent = 'Открываем PiP…';
    try {
      // Issue sendMessage before any await to preserve the selection gesture.
      const result = await IndependentPiPPickerClient.select(tabId, video.id, video.frame);
      if (!result?.ok) throw new Error(result?.message || 'Не удалось открыть видео. Обнови список.');
      window.close();
    } catch (error) {
      status.textContent = error.message;
      buttons.forEach(item => { item.disabled = false; });
    }
  });
  return button;
}
function showTab(tab, current = false) {
  const section = document.createElement('section');
  section.className = 'video-group';
  const heading = document.createElement('h2');
  const name = tab.tabTitle || tab.site;
  heading.textContent = current ? ['Текущая вкладка', name].filter(Boolean).join(' · ') : name || 'Вкладка';
  section.append(heading);
  if (tab.tabTitle && tab.site) {
    const site = document.createElement('p');
    site.className = 'video-site';
    site.textContent = tab.site;
    section.append(site);
  }
  const notes = tab.issues.map(issue => explanations[issue]);
  if (!tab.videos.length && !notes.length) notes.push('На этой вкладке доступные HTML5-видео не найдены.');
  if (notes.length) {
    const summary = document.createElement('p');
    summary.className = 'video-notes';
    summary.textContent = notes.join(' ');
    section.append(summary);
  }
  for (const video of tab.videos) section.append(showVideo(video, tab.tabId));
  return section;
}
async function refresh() {
  const request = ++generation;
  refreshButton.disabled = true;
  document.body.dataset.ready = 'false';
  status.textContent = 'Ищем доступные видео…';
  try {
    const result = await IndependentPiPPickerClient.requestList(sourceTabId);
    if (request !== generation) return;
    if (!result?.ok) throw new Error(result?.message || 'Не удалось получить список видео.');
    document.querySelector('#access').hidden = result.granted;
    const { currentTab, otherTabs } = result;
    videos.replaceChildren(showTab(currentTab, true), ...otherTabs.map(tab => showTab(tab)));
    const count = otherTabs.reduce((sum, tab) => sum + tab.videos.length, currentTab.videos.length);
    document.querySelector('#count').textContent = `Видео: ${count}`;
    status.textContent = count ? 'Выбор видео на паузе не запускает его.' : 'Доступных HTML5-видео не найдено.';
    if (result.incomplete) status.textContent += ' Список частичный: некоторые вкладки не ответили или недоступны. Можно повторить поиск.';
  } catch (error) { if (request === generation) status.textContent = error.message; }
  finally {
    if (request === generation) { refreshButton.disabled = false; document.body.dataset.ready = 'true'; }
  }
}
document.querySelector('#grant-access').addEventListener('click', async () => {
  try {
    const granted = await chrome.permissions.request({ origins });
    if (granted) await refresh();
    else status.textContent = 'Доступ не предоставлен. Видео текущей вкладки остаются доступны; можно повторить запрос.';
  } catch (error) { status.textContent = error.message; }
});
refreshButton.addEventListener('click', refresh);
chrome.permissions.onRemoved.addListener(() => refresh());
refresh();
})();
