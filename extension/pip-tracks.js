// Delegate track changes to the site's own transport, never to page-wide shortcuts.
(() => {
  'use strict';
  const controls = 'button, [role="button"], .ytp-prev-button, .ytp-next-button, .player-controls__btn_prev, .player-controls__btn_next';
  const searchable = `audio, video, ${controls}`;
  const excluded = 'nav, [role="navigation"], [aria-roledescription="carousel" i], [aria-roledescription="карусель" i], [class*="carousel" i], [class*="pagination" i], .swiper, .slick-slider';
  const unavailable = '[hidden], [inert], [aria-hidden="true" i], [aria-disabled="true" i], [disabled], :disabled';
  const visibility = { checkOpacity: true, checkVisibilityCSS: true };
  const english = /^(?:(?:skip|go) to |play )?(previous|prev|next) (?:track|song|video)$/i;
  const russian = /^(предыдущ|следующ)(?:ий трек|ая (?:песня|композиция)|ее видео)$/i;
  const goTo = /^перейти к (предыдущ|следующ)(?:ему (?:треку|видео)|ей (?:песне|композиции))$/i;

  function direction(button) {
    if (button.matches('.ytp-prev-button, .player-controls__btn_prev, [data-test-id="PLAYERBAR_PREV_BUTTON"], [data-testid="control-button-skip-back"]')) return 'previous';
    if (button.matches('.ytp-next-button, .player-controls__btn_next, [data-test-id="PLAYERBAR_NEXT_BUTTON"], [data-testid="control-button-skip-forward"]')) return 'next';
    const ids = button.getAttribute('aria-labelledby');
    const name = ids?.trim().split(/\s+/).map(id => button.getRootNode().getElementById(id)?.textContent).join(' ').trim() ||
      button.getAttribute('aria-label')?.trim() || button.title?.trim() || button.textContent.trim();
    const label = name.replace(/\s+/g, ' ').replace(/ \(shift\s*\+\s*[np]\)$/i, '');
    const en = english.exec(label);
    if (en) return en[1].toLowerCase() === 'next' ? 'next' : 'previous';
    const ru = russian.exec(label) || goTo.exec(label);
    if (ru) return ru[1].toLowerCase() === 'следующ' ? 'next' : 'previous';
  }

  function eligible(button, source) {
    if (typeof button.click !== 'function' || button.closest(excluded)) return false;
    if (button.form && button.type !== 'button') return false;
    const target = button.getAttribute('aria-controls');
    if (target && target !== source.id) return false;
    // YouTube uses anchors for these two actual controls. Never follow a generic link.
    const link = button.closest('a, area');
    if (button.matches('.ytp-prev-button, .ytp-next-button')) {
      const player = button.closest('.html5-video-player');
      if (!player?.contains(source) || !button.closest('.ytp-chrome-controls')) return false;
      if (link && (link !== button || link.hasAttribute('download') || link.target && link.target !== '_self')) return false;
      if (link?.hasAttribute('href') && (link.protocol !== 'https:' || !/^(?:www\.|music\.)?youtube\.com$/.test(link.hostname) ||
          link.pathname !== '/watch' || !/[?&]v=[\w-]+(?:&|$)/.test(link.search))) return false;
    } else if (link) return false;
    return true;
  }

  function actionable(button) {
    if (button.closest(unavailable) || !button.checkVisibility(visibility)) return false;
    const rect = button.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && button.ownerDocument.defaultView.getComputedStyle(button).pointerEvents !== 'none';
  }

  function attach({ source, signal, onChange }) {
    const root = source.getRootNode();
    const view = source.ownerDocument.defaultView;
    const media = new Set();
    const buttons = new Set();
    let previous, next, timer;

    function index(element) {
      if (element.matches('audio, video')) media.add(element);
      else if (element.matches(controls) && (element.hasAttribute('aria-labelledby') || direction(element))) buttons.add(element);
      else buttons.delete(element);
    }

    function scan(node) {
      if (node.nodeType === 1) index(node);
      for (const element of node.querySelectorAll(searchable)) index(element);
    }

    function update(records) {
      for (const record of records) {
        const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        if (record.type === 'attributes') {
          if (record.attributeName !== 'style' && (buttons.has(element) || element.matches(controls))) index(element);
        } else {
          const button = element?.closest(controls);
          if (button) index(button);
          for (const node of record.addedNodes) if (node.nodeType === 1) scan(node);
        }
      }
    }

    function resolve() {
      const actions = { previous: undefined, next: undefined };
      for (const item of media) if (!root.contains(item)) media.delete(item);
      if (!source.isConnected || !media.has(source)) return actions;
      // Only the nearest common container may supply controls. Never borrow a
      // missing direction from a different transport, or guess between duplicates.
      let scope;
      for (const button of buttons) {
        if (!root.contains(button)) {
          buttons.delete(button);
          continue;
        }
        if (scope && !scope.contains(button)) continue;
        const key = direction(button);
        if (!key || !eligible(button, source)) continue;
        let parent = source.parentNode;
        while (!parent.contains(button)) parent = parent.parentNode;
        if (scope !== parent) {
          scope = parent;
          actions.previous = actions.next = undefined;
        }
        if (actionable(button)) actions[key] = actions[key] === undefined ? button : null;
      }
      if (scope) {
        for (const item of media) {
          if (item !== source && scope.contains(item)) return {};
        }
      }
      return actions;
    }

    function refresh() {
      timer = undefined;
      const actions = resolve();
      if (previous !== !!actions.previous || next !== !!actions.next) {
        previous = !!actions.previous;
        next = !!actions.next;
        onChange({ previous, next });
      }
    }
    function schedule() {
      if (buttons.size || previous || next) timer ??= view.setTimeout(refresh, 150);
    }
    const observer = new view.MutationObserver(records => {
      update(records);
      schedule();
    });
    function step(key) {
      if (signal.aborted || (key !== 'previous' && key !== 'next')) return false;
      // A site may replace or disable a control before the next observer delivery.
      update(observer.takeRecords());
      schedule();
      const button = resolve()[key];
      if (!button) return false;
      button.click();
      return true;
    }
    if (!signal.aborted) {
      scan(root);
      observer.observe(root, {
        subtree: true, childList: true, characterData: true,
        attributeFilter: ['aria-label', 'aria-labelledby', 'aria-controls', 'aria-disabled', 'aria-hidden', 'aria-roledescription',
          'class', 'data-test-id', 'data-testid', 'disabled', 'download', 'form', 'hidden', 'href', 'id', 'inert', 'role', 'style', 'target', 'title', 'type'],
      });
      view.addEventListener('resize', schedule, { signal });
      root.addEventListener('transitionend', schedule, { signal });
      signal.addEventListener('abort', () => {
        observer.disconnect();
        view.clearTimeout(timer);
        buttons.clear();
        media.clear();
      }, { once: true });
      refresh();
    }
    return { step };
  }
  globalThis.IndependentPiPTracks = Object.freeze({ attach });
})();
