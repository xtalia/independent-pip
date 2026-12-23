import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { i18n } from './i18n-fixture.mjs';

const overlayScript = new vm.Script(readFileSync(new URL('../extension/pip-source-overlay.js', import.meta.url), 'utf8'));

function fixture() {
  const frames = new Map();
  let frameId = 0;
  let intersect;
  let host;
  const writes = [];
  const properties = new Map();
  const rootStyle = { transform: 'none', translate: 'none', rotate: 'none', scale: 'none', perspective: 'none', filter: 'none' };
  const sourceStyle = { visibility: 'visible', opacity: '1' };
  const rect = { x: 20, y: 30, width: 320, height: 180 };
  const state = { widthFactor: 1, occluder: null };
  const doc = Object.assign(new EventTarget(), {
    documentElement: { append: element => { host = element; } },
    createElement(tag) {
      const element = Object.assign(new EventTarget(), { append() {} });
      if (tag !== 'div') return element;
      return Object.assign(element, {
        dataset: {},
        style: { setProperty(name, value) { writes.push(name); properties.set(name, value); } },
        attachShadow: () => ({ append() {} }),
        getBoundingClientRect: () => ({
          x: parseFloat(properties.get('--pip-left')),
          y: parseFloat(properties.get('--pip-top')),
          width: parseFloat(properties.get('--pip-width')) * state.widthFactor,
          height: parseFloat(properties.get('--pip-height')),
        }),
        remove() { host = null; },
      });
    },
    elementsFromPoint: () => state.occluder ? [state.occluder, host, source] : [host, source],
  });
  const source = {
    ownerDocument: doc,
    isConnected: true,
    getBoundingClientRect: () => ({ ...rect }),
    getRootNode: () => doc,
    checkVisibility: options => (!options.checkOpacity || sourceStyle.opacity !== '0') &&
      (!options.checkVisibilityCSS || sourceStyle.visibility === 'visible'),
  };
  const view = doc.defaultView = {
    CSSStyleSheet: class { replaceSync() {} },
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
    getComputedStyle: node => node === doc.documentElement ? rootStyle : sourceStyle,
    IntersectionObserver: class {
      constructor(callback) { intersect = ratio => callback([{ intersectionRatio: ratio }]); }
      observe() {}
      disconnect() { intersect = null; }
      takeRecords() { return []; }
    },
  };
  const context = vm.createContext({ window: view, chrome: { i18n } });
  overlayScript.runInContext(context);
  const remove = context.IndependentPiPSourceOverlay.show(source, () => {});
  return {
    doc, rect, source, rootStyle, sourceStyle, state, writes, frames, remove,
    get visible() { return !!host && !host.hidden && properties.get('--pip-placement') === 'visible'; },
    intersection(ratio) { intersect(ratio); },
    frame() {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback();
    },
    placement: () => host.getBoundingClientRect(),
  };
}

test('a stable visible overlay writes no styles and follows frame-to-frame movement without notifications', () => {
  const page = fixture();
  page.intersection(1);
  page.frame();
  assert.ok(page.visible);
  page.writes.length = 0;
  for (let i = 0; i < 10; i++) page.frame();
  assert.deepEqual(page.writes, [], 'unchanged frames do not rewrite CSS');

  // CSS transforms/animations or scrolling can change the client rect while its full intersection persists.
  page.rect.x += 24;
  page.frame();
  assert.ok(page.visible);
  assert.deepEqual(page.placement(), page.rect);
});

test('overlap, source invisibility, root transforms and incorrectly scaled placement hide an existing overlay', () => {
  const page = fixture();
  page.intersection(1);
  page.frame();
  assert.ok(page.visible);

  page.state.occluder = {};
  page.frame();
  assert.equal(page.visible, false);
  page.state.occluder = null;
  page.sourceStyle.opacity = '0';
  page.frame();
  assert.equal(page.visible, false);
  page.sourceStyle.opacity = '1';
  page.rootStyle.rotate = '5deg';
  page.frame();
  assert.equal(page.visible, false);
  page.rootStyle.rotate = 'none';
  page.state.widthFactor = 1.25;
  page.frame();
  assert.equal(page.visible, false, 'matching origin alone does not establish correct placement');
  page.state.widthFactor = 1;
  page.frame();
  assert.ok(page.visible);
});

test('clipping, fullscreen, source detachment and teardown stop the frame loop', () => {
  const page = fixture();
  page.intersection(1);
  page.frame();
  assert.ok(page.visible);

  page.intersection(0.9);
  assert.equal(page.visible, false);
  assert.equal(page.frames.size, 0);
  page.intersection(1);
  page.frame();
  assert.ok(page.visible);

  page.doc.fullscreenElement = page.source;
  page.doc.dispatchEvent(new Event('fullscreenchange'));
  assert.equal(page.visible, false);
  assert.equal(page.frames.size, 0);
  page.doc.fullscreenElement = null;
  page.doc.dispatchEvent(new Event('fullscreenchange'));
  page.frame();
  assert.ok(page.visible);

  page.source.isConnected = false;
  page.frame();
  assert.equal(page.visible, false);
  assert.equal(page.frames.size, 0);
  page.source.isConnected = true;
  page.intersection(1);
  page.remove();
  page.doc.dispatchEvent(new Event('fullscreenchange'));
  assert.equal(page.visible, false);
  assert.equal(page.frames.size, 0);
});
