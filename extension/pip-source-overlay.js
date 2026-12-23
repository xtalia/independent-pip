// A page-side cover for Document PiP; never modifies the source video.
(() => {
  'use strict';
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
    message.textContent = chrome.i18n.getMessage('overlayPlaying');
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = chrome.i18n.getMessage('returnToPage');
    button.addEventListener('click', event => {
      if (!event.isTrusted) return;
      event.stopPropagation();
      returnToPage();
    });
    panel.append(message, button);
    shadow.append(panel);
    doc.documentElement.append(host);

    let frame;
    let previous;
    function update() {
      const rect = source.getBoundingClientRect();
      const rootStyle = view.getComputedStyle(doc.documentElement);
      const hit = doc.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).find(node => node !== host);
      let rendered = source;
      while (rendered.getRootNode().host) rendered = rendered.getRootNode().host;
      const hidden = Boolean(doc.fullscreenElement) || rect.width < 160 || rect.height < 80 ||
        view.getComputedStyle(source).visibility !== 'visible' || view.getComputedStyle(source).opacity === '0' ||
        rootStyle.transform !== 'none' || rootStyle.translate !== 'none' || rootStyle.rotate !== 'none' ||
        rootStyle.scale !== 'none' || rootStyle.perspective !== 'none' || rootStyle.filter !== 'none' ||
        (hit !== source && hit !== rendered);
      if (host.hidden !== hidden) host.hidden = hidden;
      if (!host.hidden && (!previous || rect.x !== previous.x || rect.y !== previous.y ||
          rect.width !== previous.width || rect.height !== previous.height)) {
        host.style.setProperty('--pip-left', `${rect.x}px`);
        host.style.setProperty('--pip-top', `${rect.y}px`);
        host.style.setProperty('--pip-width', `${rect.width}px`);
        host.style.setProperty('--pip-height', `${rect.height}px`);
        previous = rect;
      }
      if (!hidden) {
        const placed = host.getBoundingClientRect();
        const aligned = Math.abs(placed.x - rect.x) < 1 && Math.abs(placed.y - rect.y) < 1;
        host.style.setProperty('--pip-placement', aligned ? 'visible' : 'hidden');
      }
      frame = window.requestAnimationFrame(update);
    }
    // Do not paint over a clipping ancestor or outside the visible player.
    const intersection = new view.IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      window.cancelAnimationFrame(frame);
      if (entry.intersectionRatio === 1 && source.isConnected) frame = window.requestAnimationFrame(update);
      else host.hidden = true;
    }, { threshold: 1 });
    intersection.observe(source);
    return () => {
      intersection.disconnect();
      intersection.takeRecords();
      window.cancelAnimationFrame(frame);
      host.remove();
    };
  }
  globalThis.IndependentPiPSourceOverlay = Object.freeze({ show });
})();
