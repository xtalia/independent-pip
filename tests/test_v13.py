"""Cross-tab picker regression: actual Chrome actions, media and pointer input."""
import base64
import json
import hashlib
import time
import unittest
import test_extension as base
from test_extension import evaluate, wait_for, fetch, rpc, PORT, URL


class ConsentCase(base.ExtensionTests):
    granted_sites = None
    @classmethod
    def setUpClass(cls):
        # Bootstrap prior consent in an isolated copied extension, then reload
        # the exact production manifest. Chrome remembers previously accepted
        # host access for granted-state tests without a native dialog. Actual
        # first-use native consent remains unverified. No API responses mocked.
        import shutil
        from browser_lab import RUNTIME
        cls.original_root = base.ROOT
        cls.stage = RUNTIME / 'cross-tab-consent-fixture'
        shutil.copytree(cls.original_root / 'extension', cls.stage / 'extension', dirs_exist_ok=True)
        path = cls.stage / 'extension/manifest.json'
        production = path.read_bytes()
        manifest = json.loads(production)
        optional = manifest.pop('optional_host_permissions')
        manifest['host_permissions'] = cls.granted_sites or optional
        manifest['permissions'].append(manifest.pop('optional_permissions')[0])
        path.write_text(json.dumps(manifest), encoding='utf-8')
        base.ROOT = cls.stage
        cls.addClassCleanup(setattr, base, 'ROOT', cls.original_root)
        try:
            super().setUpClass()
        finally:
            path.write_bytes(production)
        manager_id = rpc(cls.browser, [{'method':'Target.createTarget','params':{'url':'chrome://extensions/'}}])[0]['result']['targetId']
        manager = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id']==manager_id)
        try:
            evaluate(manager, 'chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true})')
            evaluate(manager, f'chrome.developerPrivate.reload({json.dumps(cls.extension_id)})')
        finally:
            rpc(cls.browser, [{'method':'Target.closeTarget','params':{'targetId':manager_id}}])
        cls.production_hashes = {p.relative_to(cls.stage/'extension').as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in (cls.stage/'extension').rglob('*') if p.is_file()}
        assert all((cls.stage/'extension'/p.relative_to(cls.original_root/'extension')).read_bytes()==p.read_bytes() for p in (cls.original_root/'extension').rglob('*') if p.is_file())

    @classmethod
    def tearDownClass(cls):
        base.ROOT = cls.original_root

    def setUp(self):
        super().setUp()
        self.extra_targets = []
        self.assertEqual({p.relative_to(self.stage/'extension').as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in (self.stage/'extension').rglob('*') if p.is_file()}, self.production_hashes)
        if self.granted_sites:
            return
        # Start each test with optional access off. Prior consent remains known
        # to Chrome, exactly as after a user revokes and re-enables access.
        tid = rpc(self.browser, [{'method':'Target.createTarget','params':{'url':f'chrome-extension://{self.extension_id}/options.html'}}])[0]['result']['targetId']
        target = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id']==tid)
        wait_for(target, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        evaluate(target, 'chrome.permissions.remove({origins:["http://*/*","https://*/*"]})')
        rpc(self.browser, [{'method':'Target.closeTarget','params':{'targetId':tid}}])

    def tearDown(self):
        super().tearDown()
        for tid in self.extra_targets:
            rpc(self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': tid}}])
        for t in fetch(f'http://127.0.0.1:{PORT}/json/list'):
            if t['url'].startswith(f'chrome-extension://{self.extension_id}/picker.html'):
                rpc(self.browser, [{'method': 'Target.closeTarget', 'params': {'targetId': t['id']}}])

    def picker(self):
        deadline = time.monotonic() + 6
        while time.monotonic() < deadline:
            target = next((t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['url'].startswith(f'chrome-extension://{self.extension_id}/picker.html')), None)
            if target:
                wait_for(target, 'document.body?.dataset.ready === "true"')
                return target
            time.sleep(.1)
        self.fail('No video picker opened after toolbar activation')

    def click(self, target, selector):
        point = evaluate(target, f'(() => {{const e=document.querySelector({json.dumps(selector)});e.scrollIntoView();const r=e.getBoundingClientRect();return {{x:r.x+r.width/2,y:r.y+r.height/2}};}})()')
        result = rpc(target['webSocketDebuggerUrl'], [
            {'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mousePressed', 'button': 'left', 'clickCount': 1, **point}},
            {'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mouseReleased', 'button': 'left', 'clickCount': 1, **point}},
        ])
        self.assertTrue(all(r['ok'] for r in result), result)


# Reuse the harness without duplicating its regression suite.
for name in dir(base.ExtensionTests):
    if name.startswith('test_'):
        setattr(ConsentCase, name, None)


class AccessSettingsTests(ConsentCase):
    granted_sites = ['http://*/*', 'https://*/*']

    def test_settings_revoke_search_and_icon_access_independently(self):
        target = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {
            'url': f'chrome-extension://{self.extension_id}/options.html'}}])[0]['result']['targetId']
        self.extra_targets.append(target)
        options = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        self.click_at(options, '#show-favicons')
        wait_for(options, 'document.querySelector("#show-favicons").checked')
        self.click_at(options, '#revoke-favicon')
        wait_for(options, 'chrome.permissions.contains({permissions:["favicon"]}).then(granted=>!granted)')
        wait_for(options, '!document.querySelector("#show-favicons").checked')
        self.assertTrue(evaluate(options, 'chrome.permissions.contains({origins:["http://*/*","https://*/*"]})'))
        self.click_at(options, '#revoke-search')
        wait_for(options, 'chrome.permissions.getAll().then(p=>!p.origins.length)')
        self.assertTrue(evaluate(self.page, '!originalNode.paused'))


class SessionTests(ConsentCase):
    granted_sites = ['http://127.0.0.1/*', 'http://localhost/*']

    def test_media_session_site_opt_in_and_revocation(self):
        def new_tab(url):
            tid = rpc(self.browser, [{'method':'Target.createTarget','params':{'url':url}}])[0]['result']['targetId']
            self.extra_targets.append(tid)
            return next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id']==tid)
        options = new_tab(f'chrome-extension://{self.extension_id}/options.html')
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        self.assertFalse(evaluate(options, '!!document.querySelector("#session-sites button")'))
        evaluate(options, 'document.querySelector("#session-site").value="https://*.example.com"')
        self.click(options, '#session-add')
        wait_for(options, 'document.querySelector("#session-status").textContent && !document.querySelector("#session-sites button")')
        evaluate(options, f'document.querySelector("#session-site").value={json.dumps(URL)}')
        self.click(options, '#session-add')
        wait_for(options, '!!document.querySelector("#session-sites button")')
        try:
            page = new_tab(URL + 'session.html')
            wait_for(page, 'navigator.mediaSession?.metadata?.title==="Detached player"')
            self.assertTrue(evaluate(page, 'song.paused && !song.isConnected && !document.querySelector("audio,video")'))
            self.activate(page)
            picker = self.picker()
            self.assertIn('Detached player', evaluate(picker, 'document.querySelector(".video")?.textContent || ""'))
            self.click(picker, '.video')
            wait_for(page, '!!documentPictureInPicture.window?.document.querySelector("#pip-music")')
            pip = self.pip_target()
            self.assertTrue(evaluate(page, 'song.paused && commands.length===0'))
            self.assertEqual(evaluate(pip, 'document.querySelector("#pip-time").textContent'), '0:24 / 3:00')
            self.click_control('pip-forward', pip)
            wait_for(pip, 'document.querySelector("#pip-time").textContent==="0:34 / 3:00"')
            self.click_control('pip-back', pip)
            self.click_control('pip-play', pip)
            wait_for(page, '!song.paused && song.currentTime>0')
            self.click_control('pip-play', pip)
            wait_for(page, 'song.paused')
            self.click_control('pip-next', pip)
            wait_for(pip, 'document.querySelector("#pip-track-title").textContent==="Second track"')
            self.click_control('pip-previous', pip)
            self.assertEqual(evaluate(page, 'commands'), [34,-10,'play','pause','next','previous'])
            evaluate(page, 'session.setActionHandler("nexttrack",null);session.setPositionState()')
            wait_for(pip, 'document.querySelector("#pip-next").hidden && document.querySelector("#pip-seek").disabled')
            # A second previously granted host avoids a native consent prompt.
            # Its first visit must not get the hook just because access exists.
            other = new_tab('http://localhost:8766/session.html')
            wait_for(other, 'navigator.mediaSession.metadata?.title==="Detached player"')
            self.assertTrue(evaluate(other, 'session.setActionHandler===MediaSession.prototype.setActionHandler'))
            evaluate(options, 'document.querySelector("#session-site").value="http://localhost"')
            self.click(options, '#session-add')
            wait_for(options, 'document.querySelectorAll("#session-sites button").length===2')
            self.click(options, '#session-sites button')
            wait_for(page, '!documentPictureInPicture.window && session.setActionHandler===MediaSession.prototype.setActionHandler')
            wait_for(options, 'document.querySelectorAll("#session-sites button").length===1')
            rpc(other['webSocketDebuggerUrl'], [{'method':'Page.reload'}])
            wait_for(other, 'navigator.mediaSession.metadata?.title==="Detached player" && session.setActionHandler!==MediaSession.prototype.setActionHandler')
            evaluate(other, '''window.inlineAudio=new Audio('/flower.mp4');document.body.append(inlineAudio)''')
            wait_for(other, 'inlineAudio.readyState>=2')
            self.activate(other)
            picker = self.picker()
            self.click(picker, '.video')
            wait_for(other, '!!documentPictureInPicture.window?.document.querySelector("#pip-music")')
            self.click_control('pip-play')
            wait_for(other, '!inlineAudio.paused && song.paused && commands.length===0')
            self.click_control('pip-play')
            wait_for(other, 'inlineAudio.paused && song.paused && commands.length===0')
            evaluate(options, 'chrome.permissions.remove({origins:["http://localhost/*"]})')
            wait_for(options, '!document.querySelector("#session-sites button")')
            wait_for(options, 'chrome.scripting.getRegisteredContentScripts().then(s=>!s.length)')
            rpc(other['webSocketDebuggerUrl'], [{'method':'Page.reload'}])
            wait_for(other, 'navigator.mediaSession.metadata?.title==="Detached player" && session.setActionHandler===MediaSession.prototype.setActionHandler')
        finally:
            if evaluate(options, '!!document.querySelector("#session-sites button")'):
                self.click(options, '#prefs-reset')
                wait_for(options, '!document.querySelector("#session-sites button")')


class V13Tests(ConsentCase):
    def test_40_no_video_opens_picker_with_permission_explanation(self):
        evaluate(self.page, 'originalNode.remove()')
        self.activate()
        picker = self.picker()
        self.assertTrue(evaluate(picker, 'Boolean(document.querySelector("#grant-access"))'))
        self.assertIn('других вкладках', evaluate(picker, 'document.body.textContent'))
        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
        self.click(picker, '#grant-access')
        self.assert_picker_dismissed(picker)
        chooser = self.picker()
        self.assertRegex(chooser['url'], r'/picker\.html\?source=\d+$')
        self.assertFalse(evaluate(chooser, 'document.querySelector("#grant-access").hidden'))


    def test_41_paused_local_videos_can_be_selected_without_autoplay(self):
        evaluate(self.page, 'originalNode.pause();window.second=originalNode.cloneNode();second.id="second";document.body.append(second)')
        wait_for(self.page, 'second.readyState>=2')
        self.activate()
        picker = self.picker()
        wait_for(picker, 'document.querySelectorAll(".video").length === 2')
        self.click(picker, '.video:last-child')
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        self.assertTrue(evaluate(self.page, 'originalNode.paused && second.paused'))
        self.click_control('pip-play')
        wait_for(self.page, '!second.paused')
        self.assertTrue(evaluate(self.page, 'originalNode.paused'))
        self.assertEqual(evaluate(self.pip_target(), 'document.body.dataset.dragAvailable'), 'true')


    def test_45_toolbar_reopens_attached_picker_without_creating_a_tab(self):
        evaluate(self.page, 'originalNode.remove()')
        self.activate()
        first = self.picker()
        self.close_picker(first)
        self.assert_picker_dismissed(first)
        self.activate()
        second = self.picker()
        self.assertRegex(second['url'], r'/picker\.html\?source=\d+&popup=1$')
        self.assertEqual(evaluate(self.worker(), 'chrome.tabs.query({}).then(tabs=>tabs.filter(t=>t.url===location.origin + "/picker.html" || t.url?.startsWith(location.origin + "/picker.html?")).length)'), 0)

    def other_video(self, suffix='remote'):
        url = f'http://localhost:8766/?{suffix}'
        tid = rpc(self.browser, [{'method':'Target.createTarget','params':{'url':url}}])[0]['result']['targetId']
        self.extra_targets.append(tid)
        target = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id']==tid)
        wait_for(target, 'document.querySelector("video")?.readyState>=2')
        evaluate(target, 'document.title="Remote <img src=x onerror=alert(1)>";document.querySelector("video").play()', True)
        return target

    def test_42_current_tab_precedes_playing_remote_video_that_opens_from_real_click(self):
        remote = self.other_video()
        evaluate(self.page, 'originalNode.pause()')
        self.activate()
        picker = self.picker()
        self.assertTrue(evaluate(picker, 'document.querySelector("#access").hidden'))
        wait_for(picker, 'document.querySelectorAll(".video").length===2')
        groups = evaluate(picker, '''Array.from(document.querySelectorAll('#videos section'), section => ({
          heading: section.querySelector('h2')?.textContent ?? null,
          titles: Array.from(section.querySelectorAll('.video strong'), title => title.textContent),
          playing: Array.from(section.querySelectorAll('.video-mark'), mark => mark.textContent)
        }))''')
        self.assertEqual([group['playing'] for group in groups], [['⏸'], ['▶']])
        self.assertEqual([group['heading'] for group in groups], [None, None])
        self.assertIn('<img', groups[1]['titles'][0])
        self.assertEqual(evaluate(picker, 'document.querySelectorAll("#videos img:not(.video-favicon)").length'), 0)
        screenshot = rpc(picker['webSocketDebuggerUrl'], [{'method':'Page.captureScreenshot','params':{'format':'png'}}])[0]
        self.assertTrue(screenshot['ok'], screenshot)
        folder = self.original_root/'reports/screenshots'
        folder.mkdir(parents=True, exist_ok=True)
        (folder/'picker-grouped.png').write_bytes(base64.b64decode(screenshot['result']['data']))
        self.click(picker, '.video.playing')
        wait_for(remote, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        self.assertTrue(evaluate(self.page, 'originalNode.paused && !documentPictureInPicture.window'))
        self.assertEqual(evaluate(self.pip_target(), 'document.body.dataset.dragAvailable'), 'true')
        self.click_control('pip-play')
        wait_for(remote, 'document.querySelector("video").paused')
        print('REAL_CROSS_TAB_SELECTION', json.dumps({'source': remote['url'], 'gesture': 'Input.dispatchMouseEvent', 'dragBound': True}))


class V13GrantedTests(V13Tests):
    test_42_current_tab_precedes_playing_remote_video_that_opens_from_real_click = V13Tests.test_42_current_tab_precedes_playing_remote_video_that_opens_from_real_click

    def test_start_unready_remote_player_in_its_own_tab(self):
        remote = self.other_video('unready')
        evaluate(remote, '''const old = document.querySelector('video'), v = document.createElement('video');
          old.pause(); old.replaceWith(v)''')
        self.activate(menu=True)
        picker = self.picker()
        evaluate(remote, '''document.addEventListener('visibilitychange', () => {
          if (!document.hidden) v.src = '/flower.webm?remote';
        }, {once:true})''')
        self.click(picker, '.video-start')
        wait_for(remote, '!v.paused && documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
        self.assertTrue(evaluate(self.worker(), 'chrome.tabs.query({active:true}).then(tabs => tabs.some(tab => tab.url?.endsWith("?unready")))'))
        self.assertTrue(evaluate(self.page, '!documentPictureInPicture.window && !originalNode.paused'))

    def test_pip_can_show_cached_icon_without_site_loading(self):
        evaluate(self.page, '''const link = document.createElement('link');
          link.rel='icon'; link.href='/site-icon.svg'; document.head.append(link)''')
        worker = self.worker()
        self.addCleanup(evaluate, worker, 'chrome.storage.local.remove("pipSettings")')
        evaluate(worker, 'chrome.storage.local.set({pipSettings:{showFavicons:true}})')
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-favicon:not([hidden])")?.src.startsWith("data:image/")')

    def test_43_restricted_current_tab_offers_remote_video(self):
        remote = self.other_video('restricted-source')
        evaluate(self.page, 'originalNode.remove()')
        tid = rpc(self.browser, [{'method':'Target.createTarget','params':{'url':'chrome://version/'}}])[0]['result']['targetId']
        self.extra_targets.append(tid)
        target = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id']==tid)
        self.activate(target)
        picker = self.picker()
        wait_for(picker, 'Boolean(document.querySelector(".video.playing"))')
        self.click(picker, '.video.playing')
        wait_for(remote, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')

    def test_unavailable_video_can_focus_its_tab_in_another_window(self):
        url = f'http://localhost:8766/?unavailable-source'
        created = rpc(self.browser, [{'method': 'Target.createTarget', 'params': {'url': url, 'newWindow': True}}])[0]
        self.assertTrue(created['ok'], created)
        target_id = created['result']['targetId']
        self.extra_targets.append(target_id)
        remote = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list') if t['id'] == target_id)
        wait_for(remote, 'document.querySelector("video")?.readyState >= 2')
        evaluate(remote, '''(() => {
          const video = document.querySelector('video');
          video.pause();
          video.disablePictureInPicture = true;
          document.title = 'Недоступное видео';
        })()''')
        worker = self.worker()
        window_id = evaluate(worker, f'chrome.tabs.query({{url:{json.dumps(url)}}}).then(([tab]) => tab.windowId)')
        blank_id = evaluate(worker, f'chrome.tabs.create({{windowId:{window_id},url:"about:blank"}}).then(tab => tab.id)')
        self.addCleanup(evaluate, worker, f'chrome.tabs.remove({blank_id})')
        source_window = evaluate(worker, f'chrome.tabs.query({{url:{json.dumps(URL)}}}).then(([tab]) => tab.windowId)')
        self.assertNotEqual(source_window, window_id)
        self.activate(menu=True)
        picker = self.picker()
        self.click(picker, '[aria-label="Перейти на вкладку: Недоступное видео"]')
        wait_for(worker, f'chrome.tabs.query({{active:true,windowId:{window_id}}}).then(([tab]) => tab.url === {json.dumps(url)})')
        self.assert_picker_dismissed(picker)
        self.assertTrue(evaluate(remote, 'document.querySelector("video").paused && !documentPictureInPicture.window && !document.pictureInPictureElement'))

    def test_44_stale_video_does_not_open_a_different_player(self):
        remote = self.other_video('stale-source')
        evaluate(self.page, 'originalNode.remove()')
        self.activate()
        picker = self.picker()
        wait_for(picker, 'document.querySelectorAll(".video").length===1')
        evaluate(remote, 'document.querySelector("video").remove()')
        self.click(picker, '.video')
        wait_for(picker, 'document.querySelector("#status").textContent.includes("больше недоступно")')
        self.assertFalse(evaluate(remote, 'Boolean(documentPictureInPicture.window)'))
        self.assertTrue(evaluate(picker, 'Boolean(document.querySelector(".video-source-action"))'))
        self.click(picker, '#refresh')
        wait_for(picker, 'document.body.dataset.ready==="true" && document.querySelectorAll(".video").length===0')
        self.assertFalse(evaluate(picker, 'Boolean(document.querySelector(".video-source-action"))'))

    def setUp(self):
        base.ExtensionTests.setUp(self)
        self.extra_targets = []

    test_40_no_video_opens_picker_with_permission_explanation = None
    test_41_paused_local_videos_can_be_selected_without_autoplay = None
    def test_46_stale_selection_preserves_existing_pip(self):
        evaluate(self.page, 'window.second=originalNode.cloneNode();second.id="second";document.body.append(second)')
        wait_for(self.page, 'second.readyState>=2')
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        evaluate(self.page, 'window.oldPip=documentPictureInPicture.window;window.oldTrack=oldPip.document.querySelector("#pip-video").srcObject.getVideoTracks()[0]')
        remote = self.other_video('stale-existing-picker')
        evaluate(remote, 'document.querySelector("video").remove()')
        self.activate(remote)
        picker = self.picker()
        wait_for(picker, 'document.querySelectorAll(".video").length===2')
        evaluate(self.page, 'second.remove()')
        self.click(picker, '.video:last-child')
        wait_for(picker, 'document.querySelector("#status").textContent.includes("больше недоступно")')
        self.assertTrue(evaluate(self.page, 'documentPictureInPicture.window===oldPip && !oldPip.closed && oldTrack.readyState==="live" && !originalNode.paused'))

    def test_48_selection_replaces_existing_pip_with_the_chosen_video(self):
        evaluate(self.page, 'window.second=originalNode.cloneNode();second.id="second";second.title="Second source";document.body.append(second)')
        wait_for(self.page, 'second.readyState>=2')
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        evaluate(self.page, 'window.oldPip=documentPictureInPicture.window;window.oldTrack=oldPip.document.querySelector("#pip-video").srcObject.getVideoTracks()[0]')
        remote = self.other_video('replacement-picker')
        evaluate(remote, 'document.querySelector("video").remove()')
        self.activate(remote)
        picker = self.picker()
        wait_for(picker, 'document.querySelectorAll(".video").length===2')
        self.assertIn('Second source', evaluate(picker, 'document.querySelector(".video:last-child").textContent'))
        self.click(picker, '.video:last-child')
        wait_for(self.page, 'documentPictureInPicture.window && documentPictureInPicture.window!==oldPip && documentPictureInPicture.window.document.querySelector("#pip-video")?.readyState>=2')
        self.assertTrue(evaluate(self.page, 'oldPip.closed && oldTrack.readyState==="ended" && second.paused && !originalNode.paused'))
        self.click_control('pip-play')
        wait_for(self.page, '!second.paused')

    def test_50_selecting_existing_native_pip_keeps_it_open(self):
        evaluate(self.page, 'originalNode.src="http://localhost:8766/flower.mp4"')
        wait_for(self.page, 'originalNode.readyState>=2')
        evaluate(self.page, 'originalNode.play()', True)
        self.activate()
        wait_for(self.page, 'document.pictureInPictureElement===originalNode')
        remote = self.other_video('native-picker')
        evaluate(remote, 'document.querySelector("video").remove()')
        self.activate(remote)
        picker = self.picker()
        wait_for(picker, 'document.querySelectorAll(".video").length===1')
        self.click(picker, '.video')
        deadline = time.monotonic()+5
        while any(t['id']==picker['id'] for t in fetch(f'http://127.0.0.1:{PORT}/json/list')) and time.monotonic()<deadline:
            time.sleep(.1)
        self.assertFalse(any(t['id']==picker['id'] for t in fetch(f'http://127.0.0.1:{PORT}/json/list')))
        self.assertTrue(evaluate(self.page, 'document.pictureInPictureElement===originalNode'))


    def test_59_revoking_access_removes_remote_and_embedded_videos(self):
        remote = self.other_video('permission-source')
        self.embedded_video()
        evaluate(self.page, 'originalNode.remove()')
        self.activate()
        picker = self.picker()
        wait_for(picker, 'document.querySelectorAll(".video").length===2 && document.querySelector(".video[data-frame-host]") && document.querySelector("#access").hidden')
        evaluate(picker, 'chrome.permissions.remove({origins:["http://*/*","https://*/*"]})')
        wait_for(picker, 'document.body.dataset.ready==="true" && document.querySelectorAll(".video").length===0 && !document.querySelector("#access").hidden')
        self.assertTrue(evaluate(remote, '!document.querySelector("video").paused'))

    def embedded_video(self, allow='picture-in-picture'):
        evaluate(self.page, f'''new Promise(resolve => {{
          originalNode.pause();
          const frame = document.createElement('iframe');
          frame.id = 'embedded';
          frame.allow = {json.dumps(allow)};
          frame.onload = resolve;
          frame.src = 'http://localhost:8766/index.html?embedded';
          document.body.append(frame);
        }})''')

    def evaluate_embedded(self, function):
        worker = next(t for t in fetch(f'http://127.0.0.1:{PORT}/json/list')
                      if t['type'] == 'service_worker' and self.extension_id in t['url'])
        return evaluate(worker, f'''(async () => {{
          const tab = (await chrome.tabs.query({{}})).find(t => t.url === {json.dumps(URL)});
          const frames = await chrome.scripting.executeScript({{
            target: {{tabId:tab.id,allFrames:true}},
            func: () => location.hostname === 'localhost' ? ({function})() : null
          }});
          return frames.find(frame => frame.result != null)?.result;
        }})()''')

    def embedded_pip_state(self):
        return self.evaluate_embedded('''() => ({
          host:location.hostname, pip:Boolean(document.pictureInPictureElement),
          paused:document.querySelector('#video-shadow')?.shadowRoot.querySelector('video').paused ?? document.querySelector('video').paused
        })''')

    def test_51_embedded_picker_opens_native_without_autoplay_and_toolbar_closes_it(self):
        self.embedded_video()
        self.evaluate_embedded('''() => {
          const host = document.createElement('div');
          host.id = 'video-shadow';
          const video = document.querySelector('video');
          document.body.append(host);
          host.attachShadow({mode:'open'}).append(video);
        }''')
        evaluate(self.page, '''new Promise(resolve => {
          const frame = document.createElement('iframe');
          frame.onload = resolve;
          frame.src = '/index.html?same-origin';
          document.body.append(frame);
        })''')
        self.activate()
        picker = self.picker()
        native = '.video[data-frame-host]'
        wait_for(picker, f'Boolean(document.querySelector({json.dumps(native)}))')
        self.assertEqual(evaluate(picker, 'document.querySelectorAll(".video").length'), 3)
        self.assertIn('Нативный PiP', evaluate(picker, f'document.querySelector({json.dumps(native)}).title'))
        self.click(picker, native)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and any(t['id'] == picker['id'] for t in fetch(f'http://127.0.0.1:{PORT}/json/list')):
            time.sleep(.1)
        self.assertEqual(self.embedded_pip_state(), {'host': 'localhost', 'pip': True, 'paused': True})
        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window)'))
        self.activate()
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and self.embedded_pip_state()['pip']:
            time.sleep(.1)
        self.assertFalse(self.embedded_pip_state()['pip'])

    def test_52_embedded_picker_respects_policy(self):
        self.embedded_video("picture-in-picture 'none'")
        self.activate()
        picker = self.picker()
        self.assertIn('Запрещено открывать в PiP', evaluate(picker, 'document.querySelector("#videos").textContent'))
        self.assertEqual(evaluate(picker, 'document.querySelectorAll(".video").length'), 1)

    def test_53_embedded_picker_rejects_selection_after_frame_navigation(self):
        self.embedded_video()
        self.activate()
        picker = self.picker()
        wait_for(picker, 'Boolean(document.querySelector(".video[data-frame-host]"))')
        evaluate(self.page, '''new Promise(resolve => {
          const frame = document.querySelector('#embedded');
          frame.onload = resolve;
          frame.src = 'http://localhost:8766/index.html?navigated';
        })''')
        self.click(picker, '.video[data-frame-host]')
        wait_for(picker, 'document.querySelector("#status").textContent.includes("больше недоступно")')
        self.assertFalse(self.embedded_pip_state()['pip'])

    def test_54_removed_embedded_source_does_not_consume_next_toolbar_click(self):
        self.embedded_video()
        self.activate()
        picker = self.picker()
        self.click(picker, '.video[data-frame-host]')
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and any(t['id'] == picker['id'] for t in fetch(f'http://127.0.0.1:{PORT}/json/list')):
            time.sleep(.1)
        self.assertTrue(self.embedded_pip_state()['pip'])
        evaluate(self.page, 'document.querySelector("#embedded").remove(); originalNode.play()', True)
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')

    def test_47_unsupported_current_video_offers_remote_playback(self):
        remote = self.other_video('unsupported-current')
        evaluate(self.page, 'originalNode.disablePictureInPicture=true')
        self.activate()
        picker = self.picker()
        wait_for(picker, 'document.querySelectorAll(".video").length===1')
        self.assertFalse(evaluate(picker, 'Boolean(document.querySelector(".video").textContent.includes("Текущая вкладка"))'))
        self.click(picker, '.video')
        wait_for(remote, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState>=2')
        self.assertFalse(evaluate(self.page, 'Boolean(documentPictureInPicture.window || document.pictureInPictureElement)'))

V13Tests.test_42_current_tab_precedes_playing_remote_video_that_opens_from_real_click = None

if __name__ == '__main__':
    unittest.main(verbosity=2)
