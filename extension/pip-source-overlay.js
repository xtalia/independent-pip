// A page-side cover for Document PiP; never modifies the source video.
(() => {
  'use strict';
  const visibilityOptions = { checkOpacity: true, checkVisibilityCSS: true };

  function show(source, returnToPage) {
    const doc = source.ownerDocument;
    const view = doc.defaultView;
    const host = doc.createElement('div');
    host.dataset.independentPipSourceOverlay = '';
    host.hidden = true;
    const shadow = host.attachShadow({ mode: 'open' });
    const style = new view.CSSStyleSheet();
    style.replaceSync(`
      :host { all: initial !important; position: fixed !important; display: block !important; z-index: 1 !important; pointer-events: none !important; overflow: hidden !important; visibility: var(--pip-placement, hidden) !important;
        left: var(--pip-left) !important; top: var(--pip-top) !important; width: var(--pip-width) !important; height: var(--pip-height) !important }
      :host([hidden]) { display: none !important }
      section { box-sizing: border-box; width: 100%; height: 100%; display: grid; place-content: center;
        justify-items: center; gap: 8px; padding: 8px; text-align: center; background: #17191e; color: #fff;
        font: 14px/1.3 system-ui, sans-serif }
      button { pointer-events: auto; font: inherit; background: #fff; color: #17191e; border: 0;
        border-radius: 6px; padding: 6px 10px; cursor: pointer }
      button:focus-visible { outline: 2px solid #8eb6ff; outline-offset: 3px }
    `);
    shadow.adoptedStyleSheets = [style];
    const panel = doc.createElement('section');
    const message = doc.createElement('span');
    const button = doc.createElement('button');
    button.type = 'button';
    const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
    const localize = () => {
      panel.lang = i18n.getMessage('language');
      message.textContent = i18n.getMessage('overlayPlaying');
      button.textContent = i18n.getMessage('returnToPage');
    };
    localize();
    button.addEventListener('click', event => {
      if (!event.isTrusted) return;
      event.stopPropagation();
      returnToPage();
    });
    panel.append(message, button);
    shadow.append(panel);
    doc.documentElement.append(host);

    let intersectsFully = false;
    let frame;
    let previous;
    let placement;

    function canCover() {
      return intersectsFully && !doc.fullscreenElement && source.isConnected && source.ownerDocument === doc;
    }

    function hide() {
      if (!host.hidden) host.hidden = true;
    }

    function stopFrame() {
      if (frame === undefined) return;
      view.cancelAnimationFrame(frame);
      frame = undefined;
    }

    function syncFrame() {
      if (canCover()) frame ??= view.requestAnimationFrame(update);
      else {
        stopFrame();
        hide();
      }
    }

    function safeToPlace(rect) {
      if (rect.width < 160 || rect.height < 80 || !source.checkVisibility(visibilityOptions)) return false;
      const rootStyle = view.getComputedStyle(doc.documentElement);
      if (rootStyle.transform !== 'none' || rootStyle.translate !== 'none' || rootStyle.rotate !== 'none' ||
          rootStyle.scale !== 'none' || rootStyle.perspective !== 'none' || rootStyle.filter !== 'none') return false;

      const hits = doc.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      let index = 0;
      while (hits[index] === host) index++;
      const hit = hits[index];
      if (hit === source) return true;
      if (!hit) return false;
      // Document hit testing can retarget a video in a shadow tree to its outer host.
      let rendered = source;
      for (let root = rendered.getRootNode(); root.host; root = rendered.getRootNode()) rendered = root.host;
      return hit === rendered;
    }

    function place(rect) {
      if (!previous || rect.x !== previous.x) host.style.setProperty('--pip-left', `${rect.x}px`);
      if (!previous || rect.y !== previous.y) host.style.setProperty('--pip-top', `${rect.y}px`);
      if (!previous || rect.width !== previous.width) host.style.setProperty('--pip-width', `${rect.width}px`);
      if (!previous || rect.height !== previous.height) host.style.setProperty('--pip-height', `${rect.height}px`);
      previous = rect;
      if (host.hidden) host.hidden = false;

      const placed = host.getBoundingClientRect();
      const aligned = Math.abs(placed.x - rect.x) < 1 && Math.abs(placed.y - rect.y) < 1 &&
        Math.abs(placed.width - rect.width) < 1 && Math.abs(placed.height - rect.height) < 1;
      if (aligned !== placement) {
        placement = aligned;
        host.style.setProperty('--pip-placement', aligned ? 'visible' : 'hidden');
      }
    }

    function update() {
      frame = undefined;
      if (!canCover()) {
        hide();
        return;
      }
      // A full intersection does not report motion within the viewport, or changes in occlusion.
      // Keep those checks frame-aligned (including during CSS animations), but only write changed placement.
      const rect = source.getBoundingClientRect();
      if (safeToPlace(rect)) place(rect);
      else hide();
      frame = view.requestAnimationFrame(update);
    }

    // Do not paint over a clipping ancestor or outside the visible player.
    const intersection = new view.IntersectionObserver(entries => {
      intersectsFully = entries[entries.length - 1].intersectionRatio === 1;
      syncFrame();
    }, { threshold: 1 });
    intersection.observe(source);
    doc.addEventListener('fullscreenchange', syncFrame);
    const unsubscribe = i18n.subscribe?.(localize);
    return () => {
      unsubscribe?.();
      intersection.disconnect();
      intersection.takeRecords();
      doc.removeEventListener('fullscreenchange', syncFrame);
      stopFrame();
      host.remove();
    };
  }
  globalThis.IndependentPiPSourceOverlay = Object.freeze({ show });
})();
