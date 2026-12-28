"""Browser integration tests against the real unpacked extension and Chrome PiP."""
import json
from pathlib import Path
import sys
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from browser_lab import ensure_owned, fetch, rpc

PORT = 9233
URL = 'http://127.0.0.1:8766/'


def evaluate(target, expression, gesture=False):
    item = rpc(target['webSocketDebuggerUrl'], [{'method': 'Runtime.evaluate', 'params': {'expression': expression, 'returnByValue': True, 'awaitPromise': True, 'userGesture': gesture}}])[0]
    if not item['ok']:
        raise AssertionError(item)
    data = item['result']
    if 'exceptionDetails' in data:
        raise AssertionError(data['exceptionDetails'])
    return data['result'].get('value')


def wait_for(target, expression, timeout=8):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = evaluate(target, expression)
        if last:
            return last
        time.sleep(0.15)
    raise AssertionError(f'Timed out: {expression}; last={last!r}')


class ExtensionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        assert (ROOT / 'extension/manifest.json').exists(), 'Extension is not implemented: missing manifest.json'
        cls.browser = ensure_owned('chrome')['webSocketDebuggerUrl']
        current = rpc(cls.browser, [{'method': 'Extensions.getExtensions'}])[0]
        if current['ok']:
            for ext in current['result'].get('extensions', []):
                if ext['name'] == 'Independent PiP':
                    rpc(cls.browser, [{'method': 'Extensions.uninstall', 'params': {'id': ext['id']}}])
        result = rpc(cls.browser, [{'method': 'Extensions.loadUnpacked', 'params': {'path': str(ROOT / 'extension'), 'enableInIncognito': False}}])[0]
        assert result['ok'], result
        cls.extension_id = result['result']['id']
        verify = rpc(cls.browser, [{'method': 'Extensions.getExtensions'}])[0]
        assert verify['ok'] and any(e['id'] == cls.extension_id for e in verify['result']['extensions']), verify
        targets = fetch(f'http://127.0.0.1:{PORT}/json/list')
        cls.page = next(t for t in targets if t['type'] == 'page' and t['url'] == URL)

    def setUp(self):
        result = rpc(self.page['webSocketDebuggerUrl'], [{'method': 'Page.navigate', 'params': {'url': URL}}])[0]
        self.assertTrue(result['ok'], result)
        wait_for(self.page, 'document.querySelector("#main")?.readyState >= 2')
        evaluate(self.page, 'window.originalNode=document.querySelector("#main");window.originalParent=originalNode.parentNode;originalNode.currentTime=1;originalNode.play()', True)

    def tearDown(self):
        evaluate(self.page, 'documentPictureInPicture.window?.close(); document.pictureInPictureElement ? document.exitPictureInPicture() : undefined', True)

    def activate(self, target=None, *, menu=False):
        target = self.page if target is None else target
        front = rpc(target['webSocketDebuggerUrl'], [{'method': 'Page.bringToFront'}])[0]
        self.assertTrue(front['ok'], front)
        if menu:
            worker = self.worker()
            evaluate(worker, 'chrome.action.setPopup({popup:"picker.html"})')
            self.addCleanup(evaluate, worker, 'chrome.action.setPopup({popup:""})')
        targets = rpc(self.browser, [{'method': 'Target.getTargets', 'params': {'filter': [{'exclude': False}]}}])[0]
        tab_target = next(t for t in targets['result']['targetInfos'] if t['type'] == 'tab' and t['url'] == target['url'])
        result = rpc(self.browser, [{'method': 'Extensions.triggerAction', 'params': {'id': self.extension_id, 'targetId': tab_target['targetId']}}])[0]
        self.assertTrue(result['ok'], result)

    def test_default_toolbar_launches_playing_video_and_uses_popup_for_paused_video(self):
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
        self.activate()
        wait_for(self.page, '!documentPictureInPicture.window')
        evaluate(self.page, 'originalNode.pause()')
        self.activate()
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.assertRegex(picker['url'], r'/picker\.html\?source=\d+&popup=1$')
        self.assertEqual(evaluate(picker, 'document.querySelector(".video").textContent'), '⏸PiP laboratory')
        self.assertEqual(evaluate(self.worker(), 'chrome.action.getPopup({})'), '')

    def test_toolbar_click_opens_attached_menu_and_selects_its_video(self):
        self.activate(menu=True)
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.assertTrue(picker['url'].endswith('/picker.html'))
        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
        self.assertEqual(evaluate(self.worker(), 'chrome.tabs.query({url:chrome.runtime.getURL("picker.html")}).then(tabs=>tabs.length)'), 0)
        self.assertEqual(evaluate(picker, 'document.querySelector(".video").textContent'), '▶PiP laboratory')
        self.assertFalse(evaluate(picker, 'Boolean(document.querySelector("#videos h2"))'))
        self.click_at(picker, '.video')
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
        self.assert_picker_dismissed(picker)

    def test_picker_settings_and_pip_follow_the_chrome_ui_language(self):
        # Compare automatic mode with Chrome's own regional fallback, independent
        # of the extension's manual language selection and storage.
        expected = evaluate(self.worker(), '''({
          lang: chrome.i18n.getMessage('language'),
          picker: chrome.i18n.getMessage('chooseVideo'),
          refresh: chrome.i18n.getMessage('refreshList'),
          count: chrome.i18n.getMessage('videoCount', '1'),
          settings: chrome.i18n.getMessage('settings'),
          reset: chrome.i18n.getMessage('resetSettings'),
          close: chrome.i18n.getMessage('closeWindow')
        })''')
        self.assertTrue(all(expected.values()), expected)
        self.activate(menu=True)
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.assertEqual(evaluate(picker, '''[
          document.documentElement.lang, document.querySelector('h1').textContent,
          document.querySelector('#refresh').getAttribute('aria-label'), document.querySelector('#count').textContent
        ]'''), [expected['lang'], expected['picker'], expected['refresh'], expected['count']])
        self.click_at(picker, '.video')
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
        self.assertEqual(evaluate(self.pip_target(), '[document.documentElement.lang, document.querySelector("#pip-close").title]'),
                         [expected['lang'], expected['close']])
        url = f'chrome-extension://{self.extension_id}/options.html'
        created = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {'url': url}}])[0]
        self.assertTrue(created['ok'], created)
        target_id = created['result']['targetId']
        self.addCleanup(rpc, self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': target_id}}])
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target_id)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready === "true"')
        self.assertEqual(evaluate(options, '[document.documentElement.lang, document.querySelector("h1").textContent, document.querySelector("#prefs-reset").textContent]'),
                         [expected['lang'], expected['settings'], expected['reset']])

    def test_toolbar_menu_opens_local_player_in_a_regular_tab(self):
        evaluate(self.page, 'originalNode.pause()')
        self.activate()
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.assertRegex(picker['url'], r'/picker\.html\?source=\d+&popup=1$')
        self.click_control('local-choose', picker)
        url = f'chrome-extension://{self.extension_id}/picker.html?local=1'
        tab_id = wait_for(self.worker(), f'chrome.tabs.query({{url:{json.dumps(url)}}}).then(tabs=>tabs[0]?.id)')
        self.addCleanup(evaluate, self.worker(), f'chrome.tabs.remove({tab_id})')
        local = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['url'] == url)
        self.select_local_file(local, ROOT / 'tests/fixtures/flower.mp4')
        self.open_local_pip(local)
        self.assert_picker_dismissed(picker)

    def test_toolbar_menu_grows_until_limit_and_keeps_actions_in_view(self):
        self.activate(menu=True)
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        measure = '''(() => {
          const pane = document.querySelector('.picker-content');
          const footer = document.querySelector('.picker-footer');
          const bounds = footer?.getBoundingClientRect();
          return {
            width: innerWidth, height: innerHeight, scrollable: pane?.scrollHeight > pane?.clientHeight,
            footer: bounds ? [bounds.top, bounds.bottom] : null
          };
        })()'''
        short = evaluate(picker, measure)
        self.assertEqual(short['width'], 360)
        self.assertLess(short['height'], 420)
        self.assertFalse(short['scrollable'])
        evaluate(self.page, '''(async () => {
          const stream = new MediaStream(originalNode.captureStream().getVideoTracks());
          await Promise.all(Array.from({length: 17}, (_, i) => {
            const video = document.createElement('video');
            video.title = `Тестовое видео ${i + 1}`;
            video.muted = true;
            video.srcObject = stream;
            document.body.append(video);
            return video.play();
          }));
        })()''')
        self.click_control('refresh', picker)
        wait_for(picker, 'document.querySelectorAll(".video").length === 18 && innerHeight === 420')
        self.assertIn('Текущая вкладка', evaluate(picker, 'document.querySelector("#videos h2").textContent'))
        long = evaluate(picker, measure)
        self.assertEqual(long['width'], short['width'])
        self.assertTrue(long['scrollable'])
        self.assertLessEqual(long['footer'][1], long['height'])
        self.assertTrue(evaluate(picker, '(() => {const pane=document.querySelector(".picker-content");pane.scrollTop=pane.scrollHeight;return pane.scrollTop>0})()'))
        self.assertEqual(evaluate(picker, measure)['footer'], long['footer'])
        self.click_control('picker-settings', picker)
        self.assert_picker_dismissed(picker)
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list')
                       if t['url'] == f'chrome-extension://{self.extension_id}/options.html')
        self.addCleanup(self.close_picker, options)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready === "true"')

    def assert_picker_dismissed(self, picker):
        deadline = time.monotonic() + 4
        while time.monotonic() < deadline:
            if not any(t['id'] == picker['id'] for t in fetch(f'http://127.0.0.1:{PORT}/json/list')):
                return
            time.sleep(.1)
        self.fail('Toolbar popup stayed open after selection')

    def pip_target(self):
        for target in fetch(f'http://127.0.0.1:{PORT}/json/list'):
            if target['type'] == 'page' and target['url'] == 'about:blank':
                if evaluate(target, 'Boolean(document.querySelector("#pip-video, #pip-music"))'):
                    return target
        raise AssertionError('PiP page target was not found')

    def click_control(self, element_id, target=None):
        if target is None:
            target = self.pip_target()
        self.click_at(target, f'#{element_id}')

    def click_at(self, target, selector):
        point = evaluate(target, f'(() => {{const e=document.querySelector({json.dumps(selector)}); if(!e) return null; e.scrollIntoView({{block:"nearest"}}); const r=e.getBoundingClientRect(); return {{x:r.x+r.width/2,y:r.y+r.height/2}};}})()')
        self.assertIsNotNone(point, f'Control is not implemented: {selector}')
        results = rpc(target['webSocketDebuggerUrl'], [
            {'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mousePressed', 'button': 'left', 'clickCount': 1, **point}},
            {'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mouseReleased', 'button': 'left', 'clickCount': 1, **point}},
        ])
        self.assertTrue(all(r['ok'] for r in results), results)

    def test_02_controls_change_master_not_an_independent_player(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        self.click_control('pip-play')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))
        pip = self.pip_target()
        evaluate(pip, 'const seek=document.querySelector("#pip-seek");seek.value=2;seek.dispatchEvent(new Event("input",{bubbles:true}))')
        self.assertAlmostEqual(evaluate(self.page, 'originalNode.currentTime'), 2, places=1)
        self.click_control('pip-forward')
        self.assertLessEqual(evaluate(self.page, 'originalNode.currentTime'), evaluate(self.page, 'originalNode.duration'))
        self.click_control('pip-back')
        self.assertEqual(evaluate(self.page, 'originalNode.currentTime'), 0)
        self.click_control('pip-mute')
        self.assertTrue(evaluate(self.page, 'originalNode.muted'))
        evaluate(pip, 'const volume=document.querySelector("#pip-volume");volume.value=0.3;volume.dispatchEvent(new Event("input",{bubbles:true}));const rate=document.querySelector("#pip-rate");rate.value="1.5";rate.dispatchEvent(new Event("change",{bubbles:true}))')
        result = evaluate(self.page, '({volume:originalNode.volume,muted:originalNode.muted,rate:originalNode.playbackRate})')
        self.assertAlmostEqual(result['volume'], 0.3)
        self.assertFalse(result['muted'])
        self.assertEqual(result['rate'], 1.5)
        self.click_control('pip-play')
        wait_for(self.page, '!originalNode.paused')
        self.click_control('pip-return')
        wait_for(self.page, '!documentPictureInPicture.window')
        self.assertTrue(evaluate(self.page, 'originalNode.parentNode===originalParent && !originalNode.paused'))
        print('REAL_CONTROLS', json.dumps(result))

    def test_03_source_removal_closes_window_and_releases_capture(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        evaluate(self.page, 'window.mirrorTrack=documentPictureInPicture.window.document.querySelector("#pip-video").srcObject.getVideoTracks()[0];originalNode.remove()')
        wait_for(self.page, '!documentPictureInPicture.window', timeout=3)
        self.assertEqual(evaluate(self.page, 'mirrorTrack.readyState'), 'ended')

    def test_source_overlay_returns_video_without_interrupting_playback(self):
        overlay = 'document.querySelector("[data-independent-pip-source-overlay]")'
        url = f'chrome-extension://{self.extension_id}/options.html'
        target_id = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {'url': url}}])[0]['result']['targetId']
        self.addCleanup(rpc, self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': target_id}}])
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target_id)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        saved = evaluate(options, 'chrome.storage.local.get("pipSettings")')
        self.addCleanup(evaluate, options, 'chrome.storage.local.remove("pipSettings")' if not saved
                        else f'chrome.storage.local.set({json.dumps(saved)})')
        evaluate(options, 'chrome.storage.local.remove("pipSettings")')
        rpc(options['webSocketDebuggerUrl'], [{'method': 'Page.reload'}])
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
        self.assertFalse(evaluate(self.page, f'Boolean({overlay})'))
        self.click_control('show-source-overlay', options)
        wait_for(options, 'document.querySelector("#prefs-status").textContent==="Сохранено"')
        rpc(self.page['webSocketDebuggerUrl'], [{'method': 'Page.bringToFront'}])
        wait_for(self.page, f'{overlay}?.getBoundingClientRect().width > 0')
        self.assertIn('Видео воспроизводится в PiP', evaluate(self.page, f'{overlay}.shadowRoot.textContent'))
        self.assertTrue(evaluate(self.page, 'originalNode.parentNode === originalParent && !originalNode.paused'))
        evaluate(self.page, 'originalNode.style.width="360px"')
        wait_for(self.page, f'{overlay}?.getBoundingClientRect().width === originalNode.getBoundingClientRect().width')
        evaluate(self.page, 'originalNode.style.transform="translateX(-120px)"')
        wait_for(self.page, f'{overlay}?.hidden')
        evaluate(self.page, 'originalNode.style.transform=""')
        wait_for(self.page, f'{overlay}?.getBoundingClientRect().width > 0')
        aligned = f'''(() => {{
          const cover = {overlay}, a = cover.getBoundingClientRect(), b = originalNode.getBoundingClientRect();
          return !cover.hidden && getComputedStyle(cover).visibility === 'visible' &&
            ['x', 'y', 'width', 'height'].every(key => Math.abs(a[key] - b[key]) < 1);
        }})()'''
        evaluate(self.page, '''window.overlayMotion = originalNode.animate(
          [{transform:'translateX(0px)'}, {transform:'translateX(36px)'}], {duration:1000, fill:'both'});
          overlayMotion.pause(); overlayMotion.currentTime = 500''')
        wait_for(self.page, aligned)
        evaluate(self.page, '''overlayMotion.cancel();
          window.coverProbe = document.createElement('div');
          const r = originalNode.getBoundingClientRect();
          Object.assign(coverProbe.style, {position:'fixed', zIndex:99, left:`${r.x+r.width/2-5}px`,
            top:`${r.y+r.height/2-5}px`, width:'10px', height:'10px'});
          document.body.append(coverProbe)''')
        wait_for(self.page, f'{overlay}.hidden')
        evaluate(self.page, 'coverProbe.remove(); document.body.style.minHeight = "200vh"; scrollTo(0, 100)')
        wait_for(self.page, f'{overlay}.hidden && scrollY > 0')
        evaluate(self.page, 'scrollTo(0, 0)')
        wait_for(self.page, aligned)
        evaluate(self.page, 'originalNode.requestFullscreen()', True)
        wait_for(self.page, f'Boolean(document.fullscreenElement) && {overlay}.hidden')
        evaluate(self.page, 'document.exitFullscreen()')
        wait_for(self.page, aligned)
        worker = self.worker()
        tab_id = evaluate(worker, 'chrome.tabs.query({url:"http://127.0.0.1:8766/"}).then(tabs => tabs[0].id)')
        evaluate(worker, f'chrome.tabs.setZoom({tab_id}, 1.25)')
        try:
            wait_for(self.page, aligned)
        finally:
            evaluate(worker, f'chrome.tabs.setZoom({tab_id}, 1)')
        wait_for(self.page, aligned)
        point = evaluate(self.page, f'(() => {{const r={overlay}.shadowRoot.querySelector("button").getBoundingClientRect();return {{x:r.x+r.width/2,y:r.y+r.height/2}};}})()')
        results = rpc(self.page['webSocketDebuggerUrl'], [
            {'method': 'Input.dispatchMouseEvent', 'params': {'type': event, 'button':'left', 'clickCount':1, **point}}
            for event in ('mousePressed', 'mouseReleased')
        ])
        self.assertTrue(all(result['ok'] for result in results))
        wait_for(self.page, f'!documentPictureInPicture.window && !{overlay}')
        self.assertTrue(evaluate(self.page, 'originalNode.parentNode === originalParent && !originalNode.paused'))
        self.activate()
        wait_for(self.page, f'{overlay}?.getBoundingClientRect().width > 0')
        evaluate(options, 'document.querySelector("#show-source-overlay").click()')
        wait_for(self.page, f'Boolean(documentPictureInPicture.window) && !{overlay}')
        evaluate(options, 'document.querySelector("#show-source-overlay").click()')
        wait_for(self.page, f'{overlay}?.getBoundingClientRect().width > 0')
        self.click_control('pip-close')
        wait_for(self.page, f'!documentPictureInPicture.window && !{overlay}')

    def test_04_playing_video_wins_over_larger_paused_video(self):
        evaluate(self.page, 'window.second=originalNode.cloneNode();second.id="second";second.style.width="1100px";document.body.prepend(second)')
        wait_for(self.page, 'second.readyState>=2')
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        self.click_control('pip-play')
        self.assertTrue(evaluate(self.page, 'originalNode.paused && second.paused'))

    def test_multiple_playing_videos_open_picker_and_allow_explicit_selection(self):
        evaluate(self.page, '''(async () => {
          window.second=originalNode.cloneNode();
          second.setAttribute('aria-label', 'Second playing video');
          second.muted=true;
          window.pausedVideo=originalNode.cloneNode();
          pausedVideo.setAttribute('aria-label', 'Paused video');
          pausedVideo.autoplay=false;
          document.body.prepend(pausedVideo, second);
          await second.play();
        })()''', True)
        wait_for(self.page, 'pausedVideo.readyState >= 2')
        self.activate()
        picker = self.picker_target()
        try:
            self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
            titles = evaluate(picker, 'Array.from(document.querySelectorAll(".video strong"), item => item.textContent)')
            self.assertEqual(len(titles), 3)
            self.assertIn('Paused video', titles[-1])
            evaluate(picker, '''Array.from(document.querySelectorAll('.video'))
              .find(item => item.textContent.includes('Second playing video')).click()''', True)
            wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
            self.click_control('pip-play')
            self.assertTrue(evaluate(self.page, 'second.paused && !originalNode.paused && pausedVideo.paused'))
        finally:
            self.close_picker(picker)

    def test_05_cross_origin_capture_denial_uses_real_native_pip(self):
        evaluate(self.page, 'originalNode.src="http://localhost:8766/flower.mp4"')
        wait_for(self.page, 'originalNode.readyState>=2')
        evaluate(self.page, 'originalNode.play()', True)
        denied = evaluate(self.page, '(() => {try{const s=originalNode.captureStream();s.getTracks().forEach(t=>t.stop());return null;}catch(e){return e.name;}})()')
        self.assertEqual(denied, 'SecurityError')
        self.activate()
        wait_for(self.page, 'document.pictureInPictureElement===originalNode', timeout=3)
        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
        self.activate()
        wait_for(self.page, '!document.pictureInPictureElement', timeout=3)
        print('REAL_FALLBACK', denied)

    def test_06_same_origin_iframe_video_is_discovered(self):
        evaluate(self.page, 'originalNode.remove();window.frame=document.createElement("iframe");frame.src="/index.html";frame.style.width="800px";frame.style.height="600px";document.body.append(frame)')
        wait_for(self.page, 'frame.contentDocument?.querySelector("video")?.readyState>=2')
        evaluate(self.page, 'window.originalNode=frame.contentDocument.querySelector("video");window.originalParent=originalNode.parentNode;originalNode.play()', True)
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))', timeout=3)
        self.click_control('pip-play')
        self.assertTrue(evaluate(self.page, 'originalNode.paused && originalNode.parentNode===originalParent'))

    def test_07_open_shadow_root_video_is_discovered(self):
        evaluate(self.page, 'window.host=document.createElement("div");document.body.append(host);host.attachShadow({mode:"open"}).append(originalNode)')
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))', timeout=3)
        self.click_control('pip-play')
        self.assertTrue(evaluate(self.page, 'originalNode.paused && originalNode.getRootNode()===host.shadowRoot'))
        evaluate(self.page, 'originalNode.remove()')
        wait_for(self.page, '!documentPictureInPicture.window', timeout=3)

    def test_08_active_vtt_cues_are_rendered_as_safe_text(self):
        evaluate(self.page, 'window.track=originalNode.addTextTrack("captions","Lab","en");track.addCue(new VTTCue(0,10,"Caption <b>text</b>"));track.mode="showing"')
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-subtitles")?.textContent==="Caption text"', timeout=3)
        pip = self.pip_target()
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-subtitles").children.length'), 0)
        evaluate(self.page, 'track.mode="hidden"')
        wait_for(pip, 'document.querySelector("#pip-subtitles").hidden')
        evaluate(self.page, 'track.mode="showing"')
        wait_for(pip, '!document.querySelector("#pip-subtitles").hidden')

    def test_09_keyboard_controls_master_and_escape_closes(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        pip = self.pip_target()
        evaluate(pip, 'document.body.tabIndex=-1;document.body.focus()')
        def key(name, code):
            result = rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': name, 'windowsVirtualKeyCode': code}}])[0]
            if name == 'Escape' and not result['ok']:
                # Closing PiP may destroy its CDP socket before the key ACK.
                # Accept only that transport timeout, and verify the exact effect.
                self.assertIn('CDP timeout: Input.dispatchKeyEvent', result.get('error', ''))
                wait_for(self.page, '!documentPictureInPicture.window')
                self.assertFalse(any(target['id'] == pip['id'] for target in fetch(f'http://127.0.0.1:{PORT}/json/list')))
            else:
                self.assertTrue(result['ok'], result)
        key(' ', 32)
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))
        key('ArrowRight', 39)
        self.assertGreater(evaluate(self.page, 'originalNode.currentTime'), 4)
        key('ArrowLeft', 37)
        self.assertEqual(evaluate(self.page, 'originalNode.currentTime'), 0)
        key('m', 77)
        self.assertTrue(evaluate(self.page, 'originalNode.muted'))
        key('Escape', 27)
        wait_for(self.page, '!documentPictureInPicture.window')

    def worker(self):
        return next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['type'] == 'service_worker' and t['url'] == f'chrome-extension://{self.extension_id}/background.js')

    def action_state(self):
        expression = f'''(async () => {{
          const tab=(await chrome.tabs.query({{}})).find(t=>t.url==={json.dumps(URL)});
          return {{badge:await chrome.action.getBadgeText({{tabId:tab.id}}),title:await chrome.action.getTitle({{tabId:tab.id}})}};
        }})()'''
        return evaluate(self.worker(), expression)

    def picker_target(self, *, ready=True):
        deadline = time.monotonic() + 6
        while time.monotonic() < deadline:
            target = next((t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['url'].startswith(f'chrome-extension://{self.extension_id}/picker.html')), None)
            if target:
                if ready:
                    wait_for(target, 'document.body?.dataset.ready==="true"')
                return target
            time.sleep(.1)
        self.fail('Video chooser did not open')

    def close_picker(self, target):
        rpc(self.browser, [{'method':'Target.closeTarget','params':{'targetId':target['id']}}])

    def test_10_no_video_opens_explicit_chooser(self):
        evaluate(self.page, 'originalNode.remove()')
        self.activate()
        picker = self.picker_target()
        try:
            self.assertIn('не найдено', evaluate(picker, 'document.querySelector("#status").textContent'))
            self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
        finally:
            self.close_picker(picker)

    def test_wait_for_late_playing_video_keeps_toolbar_activation(self):
        evaluate(self.page, 'originalNode.pause(); originalNode.remove()')
        self.activate()
        worker = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list')
                      if t['url'] == f'chrome-extension://{self.extension_id}/background.js')
        wait_for(worker, f'''(async () => {{
          const [tab] = await chrome.tabs.query({{ url: {json.dumps(URL)} }});
          const [context] = await chrome.scripting.executeScript({{
            target: {{tabId:tab.id}}, func: () => Boolean(globalThis.IndependentPiPOpen)
          }});
          return context.result;
        }})()''', timeout=1.5)
        evaluate(self.page, 'document.body.append(originalNode); setTimeout(() => originalNode.play(), 350)')
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2', timeout=4)
        self.assertFalse(any(t['url'].startswith(f'chrome-extension://{self.extension_id}/picker.html')
                             for t in fetch(f'http://127.0.0.1:{PORT}/json/list')))
        self.click_control('pip-play')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))

    def test_wait_expires_to_picker_if_video_never_loads(self):
        src = evaluate(self.page, 'originalNode.getAttribute("src")')
        evaluate(self.page, 'originalNode.removeAttribute("src"); originalNode.load()')
        started = time.monotonic()
        self.activate()
        picker = self.picker_target(ready=False)
        self.addCleanup(self.close_picker, picker)
        elapsed = time.monotonic() - started
        self.assertGreaterEqual(elapsed, 1.6)
        self.assertLess(elapsed, 3.2)
        wait_for(picker, 'document.body?.dataset.ready === "true"')
        self.assertIn('Видео ещё не готово', evaluate(picker, 'document.querySelector(".video").title'))
        self.assertEqual(evaluate(picker, 'document.querySelector(".video-mark").textContent'), '⏳')
        self.assertIn('Перейти на вкладку', evaluate(picker, 'document.querySelector(".video-start").textContent'))
        self.click_at(picker, '.video')
        wait_for(self.page, 'document.hasFocus()')
        wait_for(self.worker(), f'''chrome.tabs.query({{url:{URL!r}}}).then(([tab]) => chrome.action.getBadgeText({{tabId:tab.id}})).then(text => text === "!")''')
        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window || document.pictureInPictureElement)'))
        self.close_picker(picker)
        evaluate(self.page, f'''const fresh = document.createElement("video");
          fresh.preload="none"; fresh.src={json.dumps(src)} + "?lazy"; originalNode.replaceWith(fresh); window.originalNode=fresh;''')
        self.activate(menu=True)
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.click_at(picker, '.video-start')
        wait_for(self.page, '!originalNode.paused && documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')

    def test_wait_can_be_disabled_in_options(self):
        url = f'chrome-extension://{self.extension_id}/options.html'
        target_id = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {'url': url}}])[0]['result']['targetId']
        self.addCleanup(rpc, self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': target_id}}])
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target_id)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        saved = evaluate(options, 'chrome.storage.local.get("pipSettings")')
        self.addCleanup(evaluate, options, 'chrome.storage.local.remove("pipSettings")' if not saved
                        else f'chrome.storage.local.set({json.dumps(saved)})')
        self.click_control('wait-for-video', options)
        wait_for(options, 'document.querySelector("#prefs-status").textContent==="Сохранено"')
        rpc(options['webSocketDebuggerUrl'], [{'method': 'Page.reload'}])
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        self.assertFalse(evaluate(options, 'document.querySelector("#wait-for-video").checked'))
        evaluate(self.page, 'originalNode.remove()')
        started = time.monotonic()
        self.activate()
        picker = self.picker_target(ready=False)
        self.addCleanup(self.close_picker, picker)
        self.assertLess(time.monotonic() - started, 1.8)
        evaluate(self.page, 'document.body.append(originalNode); originalNode.play()', True)
        wait_for(self.page, 'originalNode.isConnected && !originalNode.paused')
        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))

    def test_picker_explains_unready_video_and_unscanned_frame(self):
        evaluate(self.page, '''new Promise(resolve => {
          originalNode.remove();
          document.body.append(document.createElement('video'));
          const frame = document.createElement('iframe');
          frame.onload = resolve;
          frame.src = 'http://localhost:8766/index.html';
          document.body.append(frame);
        })''')
        self.activate()
        picker = self.picker_target()
        try:
            message = evaluate(picker, 'document.querySelector("#videos").textContent')
            self.assertNotIn('Видео ещё не готово', message)
            self.assertIn('попробуем запустить', evaluate(picker, 'document.querySelector(".video").title'))
            self.assertIn('Недоступные встроенные фреймы', message)
            self.assertTrue(evaluate(picker, 'Boolean(document.querySelector(".video:enabled .video-start"))'))
        finally:
            self.close_picker(picker)

    def local_picker(self):
        url = f'chrome-extension://{self.extension_id}/picker.html?local=1'
        target = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {'url': url}}])[0]
        self.assertTrue(target['ok'], target)
        target_id = target['result']['targetId']
        self.addCleanup(rpc, self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': target_id}}])
        return next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target_id)

    def select_local_file(self, picker, path):
        ws = picker['webSocketDebuggerUrl']
        tree = rpc(ws, [{'method': 'DOM.getDocument', 'params': {'depth': -1}}])[0]['result']['root']
        def find_input(node):
            if node['nodeName'] == 'INPUT' and 'local-file' in node.get('attributes', []):
                return node['backendNodeId']
            return next((found for child in node.get('children', []) if (found := find_input(child))), None)
        node_id = find_input(tree)
        self.assertIsNotNone(node_id, 'Local file input is missing')
        selected = rpc(ws, [{'method': 'DOM.setFileInputFiles', 'params': {'files': [str(path)], 'backendNodeId': node_id}}])[0]
        self.assertTrue(selected['ok'], selected)

    def drop_local_files(self, picker, *paths):
        data = {'items': [], 'files': [str(path) for path in paths], 'dragOperationsMask': 1}
        results = rpc(picker['webSocketDebuggerUrl'], [
            {'method': 'Input.dispatchDragEvent', 'params': {'type': event, 'x': 60, 'y': 80, 'data': data}}
            for event in ('dragEnter', 'dragOver', 'drop')
        ])
        self.assertTrue(all(result['ok'] for result in results), results)

    def open_local_pip(self, picker):
        wait_for(picker, 'document.querySelector("#local-open")?.disabled === false')
        self.click_control('local-open', picker)
        wait_for(picker, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
        wait_for(picker, 'documentPictureInPicture.window?.document.body.dataset.dragAvailable === "true"')

    def test_local_mp4_file_opens_document_pip_and_controls_the_source(self):
        picker = self.local_picker()
        self.select_local_file(picker, ROOT / 'tests/fixtures/flower.mp4')
        self.open_local_pip(picker)
        state = evaluate(picker, '''(() => {
          const source = document.querySelector('#local-video');
          const preview = documentPictureInPicture.window.document.querySelector('#pip-video');
          return {blob: source.currentSrc.startsWith('blob:chrome-extension://'), paused: source.paused,
                  native: Boolean(document.pictureInPictureElement), tracks: preview.srcObject.getTracks().map(t => t.kind)};
        })()''')
        self.assertEqual(state, {'blob': True, 'paused': True, 'native': False, 'tracks': ['video']})
        self.click_control('pip-play')
        wait_for(picker, '!document.querySelector("#local-video").paused')
        self.click_control('pip-close')
        wait_for(picker, '!documentPictureInPicture.window && !document.querySelector("#local-video").paused')
        self.open_local_pip(picker)

    def test_local_drop_replaces_file_in_pip_and_handles_unsupported_files(self):
        picker = self.local_picker()
        mp4 = ROOT / 'tests/fixtures/flower.mp4'
        webm = ROOT / 'tests/fixtures/flower.webm'
        self.select_local_file(picker, mp4)
        self.open_local_pip(picker)
        self.drop_local_files(picker, mp4, webm)
        wait_for(picker, 'document.querySelector("#local-status")?.textContent.includes("один файл")')
        self.assertTrue(evaluate(picker, 'Boolean(documentPictureInPicture.window)'))
        self.drop_local_files(picker, webm)
        wait_for(picker, '!documentPictureInPicture.window && document.querySelector("#local-video")?.title === "flower.webm"')
        self.open_local_pip(picker)
        self.drop_local_files(picker, ROOT / 'tests/fixtures/index.html')
        wait_for(picker, '!documentPictureInPicture.window && Boolean(document.querySelector("#local-video")?.error)')
        self.assertTrue(evaluate(picker, 'document.querySelector("#local-open").disabled'))
        self.select_local_file(picker, mp4)
        self.open_local_pip(picker)

    def test_11_toggle_releases_tracks_and_can_reopen(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        evaluate(self.page, 'window.savedTrack=documentPictureInPicture.window.document.querySelector("#pip-video").srcObject.getVideoTracks()[0]')
        self.activate()
        wait_for(self.page, '!documentPictureInPicture.window')
        self.assertEqual(evaluate(self.page, 'savedTrack.readyState'), 'ended')
        self.assertTrue(evaluate(self.page, '!originalNode.paused && originalNode.parentNode===originalParent'))
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')

    def test_12_source_change_closes_stale_mirror(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        evaluate(self.page, 'originalNode.src="flower.mp4?changed=1"')
        wait_for(self.page, '!documentPictureInPicture.window')

    def test_pip_replays_after_video_ends(self):
        evaluate(self.page, 'originalNode.loop = false')
        self.activate()
        preview = 'documentPictureInPicture.window?.document.querySelector("#pip-video")'
        wait_for(self.page, f'{preview}?.readyState >= 2')
        evaluate(self.page, 'originalNode.currentTime = originalNode.duration - 0.1')
        wait_for(self.page, 'originalNode.ended')
        self.click_control('pip-play')
        wait_for(self.page, f'!originalNode.ended && {preview}?.srcObject.getVideoTracks().some(t => t.readyState === "live")')
        evaluate(self.page, f'window.replayedFrame = false; {preview}.requestVideoFrameCallback(() => window.replayedFrame = true)')
        wait_for(self.page, 'window.replayedFrame')
        evaluate(self.page, f'window.replayedTrack = {preview}.srcObject.getVideoTracks()[0]; documentPictureInPicture.window.close()')
        wait_for(self.page, 'replayedTrack.readyState === "ended"')

    def test_pip_source_swap_keeps_old_live_stream_playing(self):
        evaluate(self.page, '''(() => {
          window.oldCanvas = document.createElement('canvas');
          const ctx = oldCanvas.getContext('2d');
          ctx.fillRect(0, 0, 10, 10);
          const stream = oldCanvas.captureStream(0);
          window.oldTrack = stream.getVideoTracks()[0];
          window.drawSourceFrame = () => {
            oldTrack.requestFrame();
            ctx.fillStyle = ctx.fillStyle === '#ff0000' ? '#00ff00' : '#ff0000';
            ctx.fillRect(0, 0, 10, 10);
          };
          window.frameTimer = setInterval(drawSourceFrame, 50);
          window.oldPlayer = document.createElement('video');
          oldPlayer.muted = true;
          oldPlayer.srcObject = originalNode.srcObject = stream;
          originalNode.play();
        })()''', True)
        try:
            wait_for(self.page, 'originalNode.readyState >= 2')
            self.activate()
            wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
            evaluate(self.page, '''(() => {
              const next = document.createElement('canvas');
              next.getContext('2d').fillRect(0, 0, 10, 10);
              originalNode.srcObject = next.captureStream(0);
              document.body.append(oldPlayer);
              oldPlayer.play();
            })()''', True)
            wait_for(self.page, '!documentPictureInPicture.window')
            self.assertEqual(evaluate(self.page, 'oldTrack.readyState'), 'live')
            evaluate(self.page, 'window.oldFrame = false; oldPlayer.requestVideoFrameCallback(() => window.oldFrame = true)')
            wait_for(self.page, 'window.oldFrame')
        finally:
            evaluate(self.page, 'clearInterval(frameTimer); oldTrack.stop(); originalNode.srcObject?.getTracks().forEach(t => t.stop())')

    def test_13_opening_does_not_autoplay_paused_source(self):
        evaluate(self.page, 'originalNode.pause()')
        self.activate()
        picker = self.picker_target()
        evaluate(picker, 'document.querySelector(".video").click()', True)
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))

    def test_14_dynamically_created_video_is_found(self):
        evaluate(self.page, 'const replacement=originalNode.cloneNode();originalNode.remove();window.originalNode=replacement;document.body.append(originalNode)')
        wait_for(self.page, 'originalNode.readyState>=2')
        evaluate(self.page, 'originalNode.play()', True)
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        self.click_control('pip-play')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))

    def test_15_site_pip_disable_is_respected(self):
        evaluate(self.page, 'originalNode.disablePictureInPicture=true')
        self.activate()
        picker = self.picker_target()
        try:
            self.assertEqual(evaluate(picker, 'document.querySelectorAll(".video").length'), 0)
            self.assertIn('Запрещено открывать в PiP', evaluate(picker, 'document.querySelector("#videos").textContent'))
            self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window || document.pictureInPictureElement)'))
        finally:
            self.close_picker(picker)

    def test_16_media_source_blob_pipeline_is_not_reloaded(self):
        supported = evaluate(self.page, 'MediaSource.isTypeSupported(\'video/webm;codecs="vp8,vorbis"\')')
        self.assertTrue(supported, 'Installed Chrome lacks fixture MSE codec support')
        evaluate(self.page, '''(async () => {
          const bytes=await (await fetch('flower.webm')).arrayBuffer();
          const media=new MediaSource();
          window.mediaSource=media;
          window.originalBlob=URL.createObjectURL(media);
          originalNode.src=originalBlob;
          await new Promise((resolve,reject)=>{
            media.addEventListener('sourceopen',()=>{
              try {
                const buffer=media.addSourceBuffer('video/webm;codecs="vp8,vorbis"');
                buffer.addEventListener('error',()=>reject(new Error('MSE fixture append failed')),{once:true});
                buffer.addEventListener('updateend',()=>{media.endOfStream();resolve();},{once:true});
                buffer.appendBuffer(bytes);
              } catch(error) {reject(error);}
            },{once:true});
          });
        })()''', True)
        wait_for(self.page, 'originalNode.readyState>=2')
        evaluate(self.page, 'originalNode.play()', True)
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        state = evaluate(self.page, '({sameBlob:originalNode.currentSrc===originalBlob,sameNode:document.querySelector("#main")===originalNode,previewURL:documentPictureInPicture.window.document.querySelector("#pip-video").currentSrc})')
        self.assertTrue(state['sameBlob'] and state['sameNode'], state)
        self.assertEqual(state['previewURL'], '')
        self.click_control('pip-play')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))
        print('REAL_MSE', json.dumps(state))

    def test_17_video_click_toggles_source_without_rewinding(self):
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        self.click_control('pip-video')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))
        position = evaluate(self.page, 'originalNode.currentTime')
        self.assertGreater(position, 0)
        self.click_control('pip-video')
        wait_for(self.page, '!originalNode.paused')
        self.assertTrue(evaluate(self.page, 'originalNode.parentNode===originalParent'))
        print('REAL_VIDEO_CLICK', position)

    def test_18_symbol_controls_follow_source_state(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        pip = self.pip_target()
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-play").textContent'), '⏸')
        evaluate(self.page, 'originalNode.pause();originalNode.muted=true')
        wait_for(pip, 'document.querySelector("#pip-play").textContent==="▶" && document.querySelector("#pip-mute").textContent==="🔇"')
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-play").getAttribute("aria-label")'), 'Воспроизвести')
        self.assertTrue(evaluate(pip, '["pip-back","pip-forward","pip-mute","pip-return","pip-close"].every(id=>Boolean(document.getElementById(id).title))'))
        self.click_control('pip-mute')
        wait_for(pip, 'document.querySelector("#pip-mute").textContent==="🔊"')

    def test_19_preset_speed_list_preserves_existing_exact_rate(self):
        evaluate(self.page, 'originalNode.playbackRate=1.234')
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-rate"))')
        pip = self.pip_target()
        rates = evaluate(pip, 'Array.from(document.querySelector("#pip-rate").options,o=>Number(o.value))')
        expected = [0.5, 1, 1.10, 1.15, 1.25, 1.5, 2]
        self.assertTrue(all(rate in rates for rate in expected), rates)
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-rate").value'), '1.234')
        self.assertEqual(evaluate(self.page, 'originalNode.playbackRate'), 1.234)
        evaluate(pip, 'const r=document.querySelector("#pip-rate");r.value="1.1";r.dispatchEvent(new Event("change",{bubbles:true}))')
        self.assertEqual(evaluate(self.page, 'originalNode.playbackRate'), 1.1)

    def test_20_exact_manual_speed_validates_without_play_toggle(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-rate"))')
        pip = self.pip_target()
        self.assertTrue(evaluate(pip, 'Boolean(document.querySelector("#pip-rate-custom"))'), 'Exact rate input is missing')
        evaluate(self.page, 'originalNode.pause()')
        choose_custom = '''(() => {
          const select = document.querySelector('#pip-rate');
          select.value = 'custom'; select.dispatchEvent(new Event('change'));
        })()'''
        evaluate(pip, choose_custom)
        self.assertTrue(evaluate(pip, 'document.activeElement.id === "pip-rate-custom" && document.querySelector("#pip-menu").hidden'))
        point = evaluate(pip, '''(() => {
          const r = document.querySelector('#pip-rate-slider').getBoundingClientRect();
          return {x:r.x+r.width/2,y:r.y+r.height/2};
        })()''')
        for delta, expected in [(-100, 1.05), (100, 1)]:
            rpc(pip['webSocketDebuggerUrl'], [{'method':'Input.dispatchMouseEvent','params':{
                'type':'mouseWheel', **point, 'deltaX':0, 'deltaY':delta}}])
            wait_for(self.page, f'originalNode.playbackRate === {expected}')
        self.click_control('pip-rate-slider', pip)
        wait_for(self.page, 'originalNode.playbackRate > 2')
        evaluate(pip, 'document.querySelector("#pip-rate-custom").select()')
        results = rpc(pip['webSocketDebuggerUrl'], [
            {'method': 'Input.insertText', 'params': {'text': '1,234'}},
            {'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': 'Enter', 'text': '\r', 'windowsVirtualKeyCode': 13}},
            {'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyUp', 'key': 'Enter', 'windowsVirtualKeyCode': 13}},
        ])
        self.assertTrue(all(item['ok'] for item in results), results)
        self.assertEqual(evaluate(self.page, 'originalNode.playbackRate'), 1.234)
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-rate").value'), '1.234')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-rate-form").hidden'))
        evaluate(pip, choose_custom)
        for invalid in ['', '0', '4.1', 'Infinity', '0x1', 'abc']:
            evaluate(pip, f'document.querySelector("#pip-rate-custom").value={json.dumps(invalid)};document.querySelector("#pip-rate-form").requestSubmit()')
            self.assertEqual(evaluate(self.page, 'originalNode.playbackRate'), 1.234)
            self.assertTrue(evaluate(pip, 'Boolean(document.querySelector("#pip-status").textContent)'))
        evaluate(pip, 'document.querySelector("#pip-rate-custom").value="0.25";document.querySelector("#pip-rate-form").requestSubmit()')
        self.assertEqual(evaluate(self.page, 'originalNode.playbackRate'), 0.25)
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-status").textContent'), '')

    def test_21_options_save_validate_restore_and_reset_preferences(self):
        manifest = json.loads((ROOT / 'extension/manifest.json').read_text(encoding='utf-8'))
        self.assertIn('options_ui', manifest, 'Settings page is missing')
        self.assertIn('storage', manifest['permissions'])
        url = f'chrome-extension://{self.extension_id}/options.html'
        target_id = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {'url': url}}])[0]['result']['targetId']
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target_id)
        try:
            wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
            evaluate(options, '''(() => {
              for (const [id, value] of Object.entries({
                'speed-mode': 'step', 'speed-step': '0.1', 'custom-rates': '1.234; 1,777',
                'auto-hide': false, 'direct-toolbar': false
              })) {
                const control = document.getElementById(id);
                control[typeof value === 'boolean' ? 'checked' : 'value'] = value;
                control.dispatchEvent(new Event('change', { bubbles: true }));
              }
            })()''')
            wait_for(options, 'document.querySelector("#prefs-status").textContent==="Сохранено"')
            saved = evaluate(options, 'chrome.storage.local.get("pipSettings")')['pipSettings']
            self.assertFalse(saved['directToolbar'])
            self.assertEqual(saved['speedStep'], 0.1)
            self.assertEqual(saved['customRates'], [1.234, 1.777])
            self.assertFalse(saved['autoHide'])
            evaluate(options, 'document.querySelector("#custom-rates").value="1.234; bad";document.querySelector("#custom-rates").dispatchEvent(new Event("change",{bubbles:true}))')
            wait_for(options, 'document.querySelector("#prefs-status").textContent.startsWith("Ошибка:")')
            self.assertEqual(evaluate(options, 'chrome.storage.local.get("pipSettings")')['pipSettings'], saved)
            rpc(options['webSocketDebuggerUrl'], [{'method': 'Page.reload'}])
            wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
            self.assertEqual(evaluate(options, 'document.querySelector("#speed-step").value'), '0.1')
            self.assertFalse(evaluate(options, 'document.querySelector("#auto-hide").checked'))
            self.activate()
            picker = self.picker_target()
            self.assertRegex(picker['url'], r'/picker\.html\?source=\d+&popup=1$')
            palette = {}
            for scheme in ('light', 'dark'):
                results = rpc(picker['webSocketDebuggerUrl'], [
                    {'method': 'Emulation.setEmulatedMedia',
                     'params': {'features': [{'name': 'prefers-color-scheme', 'value': scheme}]}},
                    {'method': 'Runtime.evaluate', 'params': {'returnByValue': True, 'expression': '''[
                      getComputedStyle(document.documentElement).backgroundColor,
                      getComputedStyle(document.querySelector('.video.playing')).backgroundColor
                    ]'''}},
                ])
                self.assertTrue(all(result['ok'] for result in results), results)
                palette[scheme] = results[1]['result']['result']['value']
            self.assertNotEqual(palette['light'][0], palette['dark'][0])
            self.assertNotEqual(palette['light'][1], palette['dark'][1])
            self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
            self.click_at(picker, '.video')
            wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-rate"))')
            pip = self.pip_target()
            wait_for(pip, 'Array.from(document.querySelector("#pip-rate").options,o=>o.value).includes("1.777")')
            rates = evaluate(pip, 'Array.from(document.querySelector("#pip-rate").options,o=>Number(o.value))')
            self.assertIn(1.234, rates)
            self.assertIn(1.2, rates)
            self.assertLess(len(rates), len(range(25, 401, 5)))
            evaluate(options, 'document.querySelector("#prefs-reset").click()')
            wait_for(options, 'document.querySelector("#prefs-status").textContent==="Настройки сброшены"')
            self.assertEqual(evaluate(options, 'chrome.storage.local.get("pipSettings")')['pipSettings'], {
                'speedMode': 'presets', 'speedStep': 0.05, 'customRates': [], 'autoHide': False,
                'musicTheme': 'standard', 'videoTheme': 'standard', 'loadArtwork': False,
                'buttonOrder': ['previous', 'play', 'back', 'forward', 'next', 'mute', 'time', 'rate', 'menu'],
                'headerOrder': ['return', 'close'], 'hiddenButtons': [],
                'waitForVideo': True, 'showSourceOverlay': False, 'directToolbar': True, 'showFavicons': False,
            })
            wait_for(pip, 'Array.from(document.querySelector("#pip-rate").options,o=>o.value).includes("1.15")')
        finally:
            rpc(self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': target_id}}])

    def test_site_favicon_loads_without_cache_permission_and_can_be_disabled(self):
        from functools import partial
        from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
        from threading import Thread

        class IconHandler(SimpleHTTPRequestHandler):
            def end_headers(self):
                self.send_header('Access-Control-Allow-Origin', '*')
                super().end_headers()

        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(IconHandler, directory=ROOT / 'tests/fixtures'))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        icon_url = f'http://127.0.0.1:{server.server_port}/site-icon.svg'
        evaluate(self.page, f'''(() => {{
          const icon = document.createElement('link');
          icon.rel = 'icon';
          icon.href = {json.dumps(icon_url)};
          document.head.append(icon);
        }})()''')
        url = f'chrome-extension://{self.extension_id}/options.html'
        target_id = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {'url': url}}])[0]['result']['targetId']
        self.addCleanup(rpc, self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': target_id}}])
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target_id)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready === "true"')
        self.assertFalse(evaluate(options, 'document.querySelector("#load-favicons").checked'))
        self.activate(menu=True)
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        worker = self.worker()
        wait_for(worker, f'chrome.tabs.query({{url:{json.dumps(URL)}}}).then(([tab]) => tab.favIconUrl === {json.dumps(icon_url)})')
        self.click_control('refresh', picker)
        wait_for(picker, 'document.body.dataset.ready === "true"')
        self.assertFalse(evaluate(picker, 'Boolean(document.querySelector(".video-favicon"))'))
        self.assertFalse(evaluate(options, 'chrome.permissions.contains({permissions:["favicon"]})'))
        self.click_control('load-favicons', options)
        wait_for(picker, f'document.querySelector(".video-favicon")?.src === {json.dumps(icon_url)} && document.querySelector(".video-favicon").naturalWidth === 16')
        self.assertEqual(evaluate(picker, 'document.querySelector(".video-favicon").referrerPolicy'), 'no-referrer')
        self.assertEqual(evaluate(picker, 'document.querySelector(".video-favicon").crossOrigin'), 'anonymous')
        self.assertTrue(evaluate(options, 'chrome.storage.local.get("loadSiteFavicons").then(({loadSiteFavicons}) => loadSiteFavicons)'))
        rpc(options['webSocketDebuggerUrl'], [{'method': 'Page.reload'}])
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready === "true" && document.querySelector("#load-favicons").checked')
        self.click_control('prefs-reset', options)
        wait_for(options, 'document.querySelector("#prefs-status").textContent === "Настройки сброшены"')
        self.assertFalse(evaluate(options, 'chrome.storage.local.get("loadSiteFavicons").then(({loadSiteFavicons}) => loadSiteFavicons)'))
        wait_for(picker, 'Boolean(document.querySelector(".video")) && !document.querySelector(".video-favicon")')

    def test_22_overlay_layout_fills_window_and_fits_compact_width(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        evaluate(self.page, 'originalNode.pause()')
        pip = self.pip_target()
        window_id = rpc(self.browser, [{'method': 'Browser.getWindowForTarget', 'params': {'targetId': pip['id']}}])[0]['result']['windowId']
        for width, height in [(620, 350), (320, 220)]:
            # Document PiP ignores Emulation metrics; resize its owned window.
            results = rpc(self.browser, [{'method': 'Browser.setWindowBounds', 'params': {'windowId': window_id, 'bounds': {'width': width, 'height': height}}}])
            self.assertTrue(results[0]['ok'], results)
            wait_for(pip, f'innerWidth <= {width} && innerWidth >= {width-32}')
            layout = evaluate(pip, '''(() => {
              const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}};
              const r=rect('pip-video'),time=rect('pip-time');
              return {video:r,width:innerWidth,height:innerHeight,timeCenter:time.x+time.w/2,
                overflow:document.body.scrollWidth>innerWidth,
                menu:!!document.querySelector('#pip-menu-toggle'),
                background:getComputedStyle(document.querySelector('#pip-play')).backgroundColor,
                controls:['pip-play','pip-back','pip-forward','pip-mute','pip-rate','pip-menu-toggle','pip-return','pip-close'].map(id=>document.getElementById(id)?{id,...rect(id)}:{id,missing:true})};
            })()''')
            self.assertEqual(layout['video']['y'], 0, layout)
            self.assertEqual(layout['video']['h'], layout['height'], layout)
            self.assertEqual(layout['video']['w'], layout['width'], layout)
            self.assertFalse(layout['overflow'], layout)
            self.assertTrue(layout['menu'], layout)
            self.assertEqual(layout['background'], 'rgba(0, 0, 0, 0)')
            self.assertAlmostEqual(layout['timeCenter'], layout['width']/2, delta=2)
            for control in layout['controls']:
                self.assertFalse(control.get('missing'), control)
                self.assertGreaterEqual(control['x'], 0, control)
                self.assertLessEqual(control['x']+control['w'], layout['width'], control)
                self.assertGreaterEqual(control['y'], 0, control)
                self.assertLessEqual(control['y']+control['h'], layout['height'], control)
            import base64
            image = rpc(pip['webSocketDebuggerUrl'], [{'method': 'Page.captureScreenshot', 'params': {'format': 'png', 'captureBeyondViewport': False}}])[0]
            self.assertTrue(image['ok'], image)
            folder = ROOT/'reports/screenshots'
            folder.mkdir(parents=True, exist_ok=True)
            (folder/f'pip-v1.2-{layout["width"]}x{layout["height"]}.png').write_bytes(base64.b64decode(image['result']['data']))
        self.click_control('pip-menu-toggle')
        self.assertTrue(evaluate(pip, '''(() => {
          const menu = document.querySelector('#pip-menu');
          return !menu.hidden && menu.scrollHeight <= menu.clientHeight && menu.scrollWidth <= menu.clientWidth;
        })()'''))
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-menu-toggle").getAttribute("aria-expanded")'), 'true')
        self.click_control('pip-menu-toggle')
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-menu").hidden'))

    def test_23_menu_escape_outside_click_and_options_button(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-menu"))')
        evaluate(self.page, 'originalNode.pause()')
        pip = self.pip_target()
        self.click_control('pip-menu-toggle')
        evaluate(pip, 'document.querySelector("#pip-options").focus()')
        rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': 'Escape', 'windowsVirtualKeyCode': 27}}])
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-menu").hidden'), 'Escape must dismiss the open menu')
        self.assertTrue(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
        self.click_control('pip-menu-toggle')
        self.click_control('pip-mute')
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-menu").hidden'))
        self.assertTrue(evaluate(self.page, 'originalNode.paused && originalNode.muted'))
        self.click_control('pip-menu-toggle')
        self.click_control('pip-options')
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-menu").hidden && document.querySelector("#pip-menu-toggle").getAttribute("aria-expanded")==="false"'))
        options_url = f'chrome-extension://{self.extension_id}/options.html'
        deadline = time.monotonic() + 5
        options = None
        while time.monotonic() < deadline:
            options = next((t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['url'] == options_url), None)
            if options:
                break
            time.sleep(0.15)
        self.assertIsNotNone(options, 'Settings button did not open the actual options page')
        try:
            wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
            self.assertTrue(evaluate(self.page, 'originalNode.paused && originalNode.parentNode===originalParent'))
        finally:
            rpc(self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': options['id']}}])

    def test_24_opt_in_auto_hide_wakes_and_respects_pause_focus_menu(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        pip = self.pip_target()
        worker = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['type'] == 'service_worker' and t['url'] == f'chrome-extension://{self.extension_id}/background.js')
        before = evaluate(worker, 'chrome.storage.local.get("pipSettings")').get('pipSettings', {'speedStep':0.05,'customRates':[],'autoHide':False})
        try:
            evaluate(worker, 'chrome.storage.local.set({pipSettings:{speedStep:0.05,customRates:[],autoHide:true}})')
            wait_for(pip, 'document.body.classList.contains("pip-ui-hidden")', timeout=7)
            wait_for(pip, 'getComputedStyle(document.querySelector("#pip-controls")).opacity==="0"')
            rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mouseMoved', 'x': 160, 'y': 100}}])
            wait_for(pip, '!document.body.classList.contains("pip-ui-hidden")')
            wait_for(pip, 'document.body.classList.contains("pip-ui-hidden")', timeout=7)
            self.click_control('pip-video')
            wait_for(self.page, 'originalNode.paused')
            wait_for(pip, '!document.body.classList.contains("pip-ui-hidden")')
            time.sleep(3.2)
            self.assertFalse(evaluate(pip, 'document.body.classList.contains("pip-ui-hidden")'))
            evaluate(self.page, 'originalNode.play()', True)
            self.click_control('pip-menu-toggle')
            time.sleep(3.2)
            self.assertFalse(evaluate(pip, 'document.body.classList.contains("pip-ui-hidden")'))
            self.click_control('pip-menu-toggle')
            evaluate(pip, 'document.querySelector("#pip-video").focus()')
            rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': 'Tab', 'windowsVirtualKeyCode': 9}}])
            self.assertTrue(evaluate(pip, 'Boolean(document.activeElement.closest("#pip-header,#pip-controls"))'))
            time.sleep(3.2)
            self.assertFalse(evaluate(pip, 'document.body.classList.contains("pip-ui-hidden")'))
        finally:
            evaluate(worker, f'chrome.storage.local.set({{pipSettings:{json.dumps(before)}}})')

    def test_25_space_on_video_and_button_toggles_exactly_once(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        pip = self.pip_target()
        evaluate(self.page, 'window.transitions=[];originalNode.addEventListener("play",()=>transitions.push("play"));originalNode.addEventListener("pause",()=>transitions.push("pause"))')
        def space(control):
            evaluate(pip, f'document.getElementById({json.dumps(control)}).focus()')
            results = rpc(pip['webSocketDebuggerUrl'], [
                {'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': ' ', 'text': ' ', 'windowsVirtualKeyCode': 32}},
                {'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyUp', 'key': ' ', 'windowsVirtualKeyCode': 32}},
            ])
            self.assertTrue(all(item['ok'] for item in results), results)
        space('pip-video')
        wait_for(self.page, 'originalNode.paused')
        space('pip-play')
        wait_for(self.page, '!originalNode.paused')
        space('pip-play')
        wait_for(self.page, 'originalNode.paused')
        space('pip-video')
        wait_for(self.page, '!originalNode.paused')
        self.assertEqual(evaluate(self.page, 'transitions'), ['pause', 'play', 'pause', 'play'])

    def test_26_corrupt_stored_preferences_are_bounded(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-rate"))')
        pip = self.pip_target()
        worker = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['type'] == 'service_worker' and t['url'] == f'chrome-extension://{self.extension_id}/background.js')
        try:
            evaluate(worker, 'chrome.storage.local.set({pipSettings:{speedStep:0,customRates:[0.1,5,"1.5",1.234,1.234],autoHide:"true"}})')
            wait_for(pip, 'Array.from(document.querySelector("#pip-rate").options,o=>o.value).includes("1.234")')
            rates = evaluate(pip, 'Array.from(document.querySelector("#pip-rate").options,o=>Number(o.value))')
            self.assertIn(1.05, rates)
            self.assertNotIn(0.1, rates)
            self.assertNotIn(5, rates)
            self.assertEqual(rates.count(1.234), 1)
            self.assertEqual(evaluate(pip, 'document.body.dataset.autoHide'), 'false')
        finally:
            evaluate(worker, 'chrome.storage.local.set({pipSettings:{speedStep:0.05,customRates:[],autoHide:false}})')

    def test_27_preferences_survive_owned_browser_restart(self):
        import warnings
        import urllib.error
        from browser_lab import start, RUNTIME
        state = json.loads((RUNTIME/'chrome.json').read_text(encoding='utf-8'))
        self.assertTrue(any(arg == f'--user-data-dir={RUNTIME / "chrome-profile"}' for arg in state['args']), 'Do not restart unowned browsers')
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        worker = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['type'] == 'service_worker' and t['url'] == f'chrome-extension://{self.extension_id}/background.js')
        saved = {'speedStep': 0.1, 'customRates': [1.234], 'autoHide': False}
        evaluate(worker, f'chrome.storage.local.set({{pipSettings:{json.dumps(saved)}}})')
        self.assertEqual(evaluate(worker, 'chrome.storage.local.get("pipSettings")')['pipSettings'], saved)
        rpc(self.browser, [{'method': 'Browser.close'}])
        deadline = time.monotonic()+8
        while time.monotonic() < deadline:
            try:
                fetch(f'http://127.0.0.1:{PORT}/json/version')
            except (urllib.error.URLError, ConnectionError):
                break
            time.sleep(0.1)
        else:
            self.fail('Owned browser did not shut down')
        with warnings.catch_warnings(record=True) as launch_warnings:
            warnings.simplefilter('always', ResourceWarning)
            version = start('chrome')
        cls = type(self)
        cls.browser = version['webSocketDebuggerUrl']
        extensions = rpc(cls.browser, [{'method': 'Extensions.getExtensions'}])[0]
        self.assertTrue(extensions['ok'], extensions)
        if not any(ext['id'] == self.extension_id for ext in extensions['result']['extensions']):
            loaded = rpc(cls.browser, [{'method': 'Extensions.loadUnpacked', 'params': {'path': str(ROOT/'extension'), 'enableInIncognito': False}}])[0]
            self.assertTrue(loaded['ok'], loaded)
            self.assertEqual(loaded['result']['id'], self.extension_id)
        page_id = rpc(cls.browser, [{'method': 'Target.createTarget', 'params': {'url': URL}}])[0]['result']['targetId']
        cls.page = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == page_id)
        wait_for(cls.page, 'document.querySelector("#main")?.readyState>=2')
        option_id = rpc(cls.browser, [{'method': 'Target.createTarget', 'params': {'url': f'chrome-extension://{self.extension_id}/options.html'}}])[0]['result']['targetId']
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == option_id)
        try:
            wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
            self.assertEqual(evaluate(options, 'chrome.storage.local.get("pipSettings")')['pipSettings'], saved)
            self.assertEqual(evaluate(options, 'document.querySelector("#speed-step").value'), '0.1')
            self.assertEqual(evaluate(options, 'document.querySelector("#custom-rates").value'), '1.234')
            evaluate(options, 'document.querySelector("#prefs-reset").click()')
            wait_for(options, 'document.querySelector("#prefs-status").textContent==="Настройки сброшены"')
            print('REAL_RESTART_PERSISTENCE', json.dumps(saved))
            self.assertEqual([str(item.message) for item in launch_warnings if item.category is ResourceWarning], [])
        finally:
            rpc(cls.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': option_id}}])

    def test_28_control_smoke_has_no_runtime_or_console_errors(self):
        import subprocess
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        pip = self.pip_target()
        expression = '''new Promise(resolve => {
          const rate=document.querySelector('#pip-rate');rate.value='custom';rate.dispatchEvent(new Event('change'));
          const input=document.querySelector('#pip-rate-custom');input.value='1.234';
          document.querySelector('#pip-rate-form').requestSubmit();
          const volume=document.querySelector('#pip-volume');volume.value='0.42';volume.dispatchEvent(new Event('input',{bubbles:true}));

          document.querySelector('#pip-menu-toggle').click();
          setTimeout(resolve,200);
        })'''
        payload = {'ws': pip['webSocketDebuggerUrl'], 'collectEvents': True, 'commands': [
            {'method': 'Runtime.enable'}, {'method': 'Log.enable'},
            {'method': 'Runtime.evaluate', 'params': {'expression': expression, 'awaitPromise': True, 'returnByValue': True, 'userGesture': True}},
        ]}
        run = subprocess.run(['node', str(ROOT/'tools/cdp.mjs')], input=json.dumps(payload), text=True, encoding='utf-8', capture_output=True, timeout=30, check=True)
        observed = json.loads(run.stdout)
        self.assertTrue(all(item['ok'] for item in observed['results']), observed)
        self.assertNotIn('exceptionDetails', observed['results'][-1]['result'])
        errors = [event for event in observed['events'] if event.get('method') == 'Runtime.exceptionThrown' or (event.get('method') == 'Log.entryAdded' and event['params']['entry']['level'] == 'error') or (event.get('method') == 'Runtime.consoleAPICalled' and event['params']['type'] == 'error')]
        self.assertEqual(errors, [])
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-status").textContent'), '')
        self.assertEqual(evaluate(self.page, 'originalNode.playbackRate'), 1.234)
        (ROOT/'reports/console-events-v1.2.json').write_text(json.dumps(observed, indent=2), encoding='utf-8')
        print('REAL_CONSOLE_ERRORS', len(errors))

    def test_29_close_releases_capture_and_storage_listener_with_pending_hide(self):
        import subprocess
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video"))')
        payload = {'ws':self.page['webSocketDebuggerUrl'],'collectEvents':True,'commands':[{'method':'Runtime.enable'}]}
        run = subprocess.run(['node',str(ROOT/'tools/cdp.mjs')],input=json.dumps(payload),text=True,encoding='utf-8',capture_output=True,timeout=30,check=True)
        contexts = [event['params']['context']['id'] for event in json.loads(run.stdout)['events'] if event.get('method')=='Runtime.executionContextCreated']
        def isolated(context, expression):
            item = rpc(self.page['webSocketDebuggerUrl'], [{'method':'Runtime.evaluate','params':{'contextId':context,'expression':expression,'returnByValue':True,'awaitPromise':True}}])[0]
            self.assertTrue(item['ok'],item)
            self.assertNotIn('exceptionDetails',item['result'])
            return item['result']['result'].get('value')
        context = next(context for context in contexts if isolated(context,'Boolean(globalThis.__independentPiPState)'))
        self.assertTrue(isolated(context,'chrome.storage.onChanged.hasListeners()'))
        isolated(context, '''MediaStreamTrack.prototype.applyConstraints = () => Promise.reject(new DOMException("Unsupported", "OverconstrainedError"));
          chrome.storage.local.set({fpsLimit:"30"})''')
        wait_for(self.pip_target(), 'document.querySelector("#pip-status").textContent.includes("авто")')
        self.assertEqual(isolated(context, 'chrome.storage.local.get("fpsLimit").then(s=>s.fpsLimit)'), 'auto')
        self.assertTrue(evaluate(self.pip_target(), 'document.querySelector("#pip-video").srcObject.getVideoTracks()[0].readyState === "live"'))
        isolated(context, 'chrome.storage.local.set({pipSettings:{speedStep:0.05,customRates:[],autoHide:true}})')
        wait_for(self.pip_target(), 'document.body.dataset.autoHide==="true"')
        isolated(context,'globalThis.__testTracks=globalThis.__independentPiPState.window.document.querySelector("#pip-video").srcObject.getTracks();globalThis.__independentPiPState.window.close()')
        wait_for(self.page, '!documentPictureInPicture.window')
        result = isolated(context, '({tracksEnded:__testTracks.every(t=>t.readyState==="ended"),stateGone:!globalThis.__independentPiPState,listenersGone:!chrome.storage.onChanged.hasListeners()})')
        self.assertTrue(all(result.values()),result)
        isolated(context, 'chrome.storage.local.set({pipSettings:{speedStep:0.05,customRates:[],autoHide:false}})')
        self.assertTrue(evaluate(self.page, 'originalNode.parentNode===originalParent && !originalNode.paused'))
        print('REAL_UI_CLEANUP',json.dumps(result))

    def test_01_toolbar_opens_mirror_without_detaching_source(self):
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2)')
        result = evaluate(self.page, '''(() => {
          const preview=documentPictureInPicture.window.document.querySelector('#pip-video');
          return {sameNode:originalNode===document.querySelector('#main'),sameParent:originalNode.parentNode===originalParent,sourceCount:document.querySelectorAll('video').length,playing:!originalNode.paused,muted:preview.muted,tracks:preview.srcObject.getTracks().map(t=>t.kind),sourceURL:originalNode.currentSrc,previewURL:preview.currentSrc,frames:preview.getVideoPlaybackQuality().totalVideoFrames};
        })()''')
        self.assertTrue(result['sameNode'], result)
        self.assertTrue(result['sameParent'], result)
        self.assertEqual(result['sourceCount'], 1, result)
        self.assertTrue(result['playing'], result)
        self.assertTrue(result['muted'], result)
        self.assertEqual(result['tracks'], ['video'], result)
        self.assertIn('flower.mp4', result['sourceURL'], result)
        self.assertEqual(result['previewURL'], '', result)
        self.assertGreater(result['frames'], 0, result)
        print('REAL_MIRROR', json.dumps(result))


if __name__ == '__main__':
    unittest.main(verbosity=2)
