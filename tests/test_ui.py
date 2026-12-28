"""UI regressions exercised in the owned Chrome Document PiP window."""
import base64
import json
import math
import unittest
import test_extension as base
from test_extension import evaluate, wait_for, rpc, ROOT


class UITests(base.ExtensionTests):
    def open_pip(self):
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-video")?.readyState >= 2')
        return self.pip_target()

    def test_live_language_switch_preserves_video_capture_and_local_file(self):
        pip = self.open_pip()
        evaluate(pip, 'window.capture=document.querySelector("#pip-video").srcObject;void 0')
        local = self.local_picker()
        self.select_local_file(local, ROOT / 'tests/fixtures/flower.mp4')
        wait_for(local, '!document.querySelector("#local-open").disabled')
        self.click_control('pip-menu-toggle', pip)
        self.click_control('pip-options', pip)
        url = f'chrome-extension://{self.extension_id}/options.html'
        options = next(t for t in base.fetch(f'http://127.0.0.1:{base.PORT}/json/list') if t['url'] == url)
        self.addCleanup(self.close_picker, options)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        initial = evaluate(pip, 'document.documentElement.lang')
        def select(code):
            evaluate(options, f'''(() => {{
              const select = document.querySelector('#ui-language');
              select.value = {json.dumps(code)};
              select.dispatchEvent(new Event('change', {{bubbles:true}}));
            }})()''')
        try:
            for code in ('en', 'fr', 'es', 'de', 'zh_CN', 'ja', 'pl', 'uk', 'pt_BR', 'ru'):
                with self.subTest(locale=code):
                    messages = json.loads((ROOT / 'extension/_locales' / code / 'messages.json').read_text(encoding='utf-8'))
                    select(code)
                    wait_for(pip, f'document.querySelector("#pip-close").title==={json.dumps(messages["closeWindow"]["message"])}')
                    wait_for(local, f'document.querySelector("#local-choose span").textContent==={json.dumps(messages["changeFile"]["message"])}')
                    self.assertTrue(evaluate(local, 'document.querySelector("#local-video").readyState>=2 && !document.querySelector("#local-open").disabled'))
                    self.assertTrue(evaluate(pip, 'capture.active && document.querySelector("#pip-video").srcObject===capture'))
                    self.assertFalse(evaluate(self.page, 'originalNode.paused'))
        finally:
            select('auto')
            wait_for(pip, f'document.documentElement.lang==={json.dumps(initial)}')
            wait_for(options, 'chrome.storage.local.get("uiLanguage").then(value=>!value.uiLanguage)')

    def test_music_tracks_follow_page_and_keep_source_audio(self):
        evaluate(self.page, '''originalNode.pause();
          const player = document.createElement('section');
          document.body.append(player);
          window.song = new Audio();
          song.loop = true;
          const previous = document.createElement('button'), next = document.createElement('button');
          previous.setAttribute('aria-label','Предыдущий трек');
          next.setAttribute('aria-label','Следующий трек');
          player.append(previous, song, next);
          const page = document.createElement('button');
          page.textContent = 'Next page';
          player.append(page);
          window.events = [];
          page.onclick = () => events.push('pagination');
          window.changeTrack = index => {
            events.push(index);
            navigator.mediaSession.metadata = new MediaMetadata({
              title: index ? 'Другой трек' : 'Первый <трек>', artist: 'Исполнитель',
              artwork: [{src:new URL('/site-icon.svg',location.href).href}]
            });
            song.src = '/flower.mp4?track='+index;
            return song.play();
          };
          previous.onclick = () => changeTrack(0);
          next.onclick = () => changeTrack(1);
          changeTrack(0)''', True)
        self.activate()
        wait_for(self.page, 'Boolean(documentPictureInPicture.window?.document.querySelector("#pip-music"))')
        pip = self.pip_target()
        wait_for(pip, 'document.querySelector("#pip-track-title").textContent==="Первый <трек>"')
        self.assertFalse(evaluate(pip, 'document.querySelector("#pip-artwork").hasAttribute("src")'))
        worker = self.worker()
        self.addCleanup(evaluate, worker, 'chrome.storage.local.remove("pipSettings")')
        evaluate(worker, 'chrome.storage.local.set({pipSettings:{loadArtwork:true}})')
        wait_for(pip, 'document.querySelector("#pip-artwork").naturalWidth>0')
        evaluate(worker, 'chrome.storage.local.set({pipSettings:{loadArtwork:false}})')
        wait_for(pip, '!document.querySelector("#pip-artwork").hasAttribute("src")')
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-artist").textContent'), 'Исполнитель')
        self.assertFalse(evaluate(pip, '!!document.querySelector("audio,video,#pip-fps-current")'))
        self.click_control('pip-next', pip)
        wait_for(pip, 'document.querySelector("#pip-track-title").textContent==="Другой трек"')
        wait_for(self.page, 'song.readyState>=2 && !song.paused && song.currentSrc.endsWith("track=1")')
        self.click_control('pip-previous', pip)
        wait_for(self.page, 'song.readyState>=2 && !song.paused && song.currentSrc.endsWith("track=0")')
        self.assertEqual(evaluate(self.page, 'events'), [0,1,0])
        self.click_control('pip-play', pip)
        wait_for(self.page, 'song.paused && originalNode.paused')
        evaluate(self.page, 'next.disabled=true')
        wait_for(pip, 'document.querySelector("#pip-next").hidden')
        evaluate(self.page, '''const replacement = document.createElement('button');
          replacement.title='Next track';replacement.onclick=()=>changeTrack(1);
          next.replaceWith(replacement)''')
        wait_for(pip, '!document.querySelector("#pip-next").hidden')
        self.click_control('pip-next', pip)
        wait_for(self.page, 'song.readyState>=2 && !song.paused')
        self.assertEqual(evaluate(self.page, 'events'), [0,1,0,1])
        self.click_control('pip-close', pip)
        wait_for(self.page, '!documentPictureInPicture.window && !song.paused')

    def test_music_theme_changes_without_reopening_or_restarting_audio(self):
        evaluate(self.page, '''originalNode.pause();
          window.song=new Audio('/flower.mp4'); song.loop=true; document.body.append(song);
          window.interruptions=[]; for (const type of ['pause','emptied']) song.addEventListener(type,()=>interruptions.push(type));
          song.play()''', True)
        self.activate()
        wait_for(self.page, '!!documentPictureInPicture.window?.document.querySelector("#pip-music")')
        pip = self.pip_target()
        standard = 'getComputedStyle(document.querySelector("#pip-play")).borderRadius==="50%"'
        wait_for(pip, standard)
        self.click_control('pip-menu-toggle', pip)
        self.click_control('pip-options', pip)
        url = f'chrome-extension://{self.extension_id}/options.html'
        options = next(t for t in base.fetch(f'http://127.0.0.1:{base.PORT}/json/list') if t['url']==url)
        self.addCleanup(self.close_picker, options)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        try:
            self.click_at(options, 'label:has([name=musicTheme][value=winamp])')
            wait_for(pip, 'document.querySelector("#pip-info #pip-time")?.offsetWidth>0')
            self.assertFalse(evaluate(pip, standard))
            evaluate(self.page, 'song.volume=.62')
            meter = '''getComputedStyle(document.querySelector("#pip-time"),"::after").content'''
            wait_for(pip, f'''{meter} === '"62%"' ''')
            self.click_control('pip-mute', pip)
            wait_for(pip, f'''{meter} === '"0%"' ''')
            self.click_control('pip-mute', pip)
            wait_for(pip, f'''{meter} === '"62%"' ''')
            rpc(options['webSocketDebuggerUrl'], [{'method':'Page.reload'}])
            wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true" && document.querySelector("[name=musicTheme][value=winamp]").checked')
            self.click_at(options, '[name=musicTheme][value=mpc]')
            wait_for(pip, '!!document.querySelector(".pip-row #pip-time") && !!document.querySelector(".pip-row #pip-play")')
            self.click_at(options, '[data-button-id=back] [data-move=up]')
            wait_for(pip, '!!document.querySelector("#pip-back + #pip-play")')
            self.click_at(options, '[name=musicTheme][value=standard]')
            wait_for(pip, '!!document.querySelector("#pip-back + #pip-play") && getComputedStyle(document.body).backgroundImage==="none"')
            self.click_at(options, '[name=musicTheme][value=winamp]')
            wait_for(pip, 'getComputedStyle(document.body).backgroundImage!=="none"')
        finally:
            evaluate(options, 'document.querySelector("#prefs-reset").click()')
            wait_for(pip, standard)
        self.assertEqual(evaluate(self.page, 'interruptions'), [])
        self.click_control('pip-play', pip)
        wait_for(self.page, 'song.paused')

    def test_yandex_music_controls_without_dom_audio(self):
        # Serve a small offline page under the actual origin. Never contact the
        # site, use an account or load a track. The selectors match web 1.137.2.
        import subprocess
        url = 'https://music.yandex.ru/independent-pip-fixture'
        html = '''<!doctype html><meta charset=utf-8><title>Offline player</title>
          <link rel=icon href="data:,">
          <button data-test-id="PLAY_BUTTON" onclick="window.unrelated=true">Other</button>
          <main id="content" style="height:300px;overflow:hidden">
            <div style="height:210px"></div>
            <div id="playerSlot" style="height:500px"></div>
          </main>
          <section id="bar" class="PlayerBarDesktopWithBackgroundProgressBar_root__example">
            <span id="track" class="Meta_title__example">First song</span>
            <span class="Meta_artists__example">Artist</span>
            <button id="prev" class="BaseSonataControlsDesktop_sonataButton__example" disabled><svg><use xlink:href="#previous_xxs"/></svg></button>
            <button id="toggle" class="BaseSonataControlsDesktop_sonataButton__example" aria-label="Play"><svg><use xlink:href="#play_filled_l"/></svg></button>
            <button id="nextTrack" class="BaseSonataControlsDesktop_sonataButton__example"><svg><use xlink:href="#next_xxs"/></svg></button>
            <input id="position" class="PlayerBarDesktopWithBackgroundProgressBar_slider__example" type="range" max="165" value="34">
            <input id="level" class="ChangeVolume_slider__example" type="range" max="1" step=".01" value=".62">
          </section><script>
          toggle.onclick=()=>{
            toggle.ariaLabel=toggle.ariaLabel==='Play'?'Pause':'Play';
            toggle.querySelector('use').href.baseVal=toggle.ariaLabel==='Pause'?'#pause_filled_l':'#play_filled_l';
          };
          nextTrack.onclick=()=>{track.textContent='Second song';prev.disabled=false;nextTrack.disabled=true};
          prev.onclick=()=>{track.textContent='First song';prev.disabled=true;nextTrack.disabled=false};
          position.oninput=()=>window.seekTo=position.valueAsNumber;
          level.oninput=()=>window.changedVolume=level.valueAsNumber;
          </script>'''
        payload = {'ws':self.page['webSocketDebuggerUrl'], 'url':url, 'body':base64.b64encode(html.encode()).decode()}
        subprocess.run(['node', '--input-type=module', '-e', '''
          import { readFileSync } from 'node:fs';
          const { ws, url, body } = JSON.parse(readFileSync(0,'utf8'));
          const socket = new WebSocket(ws);
          const send = (id, method, params) => socket.send(JSON.stringify({ id, method, params }));
          socket.onopen = () => send(1, 'Fetch.enable', {});
          socket.onmessage = ({ data }) => {
            const { id, method, params, error } = JSON.parse(data);
            if (error) throw Error(error.message);
            if (id === 1) send(2, 'Page.navigate', { url });
            if (method === 'Fetch.requestPaused') {
              if (params.request.url !== url) throw Error('Unexpected request');
              send(3, 'Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200,
                responseHeaders: [{name:'Content-Type',value:'text/html; charset=utf-8'}], body });
            }
            if (id === 2) socket.close();
          };
        '''], input=json.dumps(payload), text=True, timeout=8, check=True)
        self.addCleanup(rpc, self.page['webSocketDebuggerUrl'], [{'method':'Page.navigate','params':{'url':base.URL}}])
        target = {**self.page, 'url':url}
        wait_for(target, 'window.toggle && !document.querySelector("audio,video")')
        evaluate(target, '''const initial=bar;initial.remove();
          setTimeout(()=>{playerSlot.append(initial);content.scrollTop=17},600)''')
        self.activate(target, menu=True)
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.assertEqual(evaluate(picker, 'document.querySelector(".video")?.textContent'), '♫First song')
        self.click_at(picker, '.video')
        wait_for(target, 'documentPictureInPicture.window?.document.querySelector("#pip-track-title")?.textContent==="First song"')
        pip = self.pip_target()
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-artist").textContent'), 'Artist')
        self.assertEqual(evaluate(pip, 'document.querySelector("#pip-time").textContent'), '0:34 / 2:45')
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-rate").hidden && document.querySelector("#pip-previous").hidden'))
        self.assertEqual(evaluate(target, 'toggle.ariaLabel'), 'Play')
        self.click_control('pip-play', pip)
        wait_for(target, 'toggle.ariaLabel==="Pause" && !window.unrelated')
        self.click_control('pip-forward', pip)
        wait_for(target, 'window.seekTo===44')
        self.click_control('pip-mute', pip)
        wait_for(target, 'window.changedVolume===0')
        self.click_control('pip-mute', pip)
        wait_for(target, 'window.changedVolume===.62')
        self.click_control('pip-next', pip)
        wait_for(pip, 'document.querySelector("#pip-track-title").textContent==="Second song" && document.querySelector("#pip-next").hidden')
        self.click_control('pip-previous', pip)
        wait_for(target, 'track.textContent==="First song"')
        self.assertEqual(evaluate(target, 'content.scrollTop'), 17)
        self.click_control('pip-return', pip)
        wait_for(target, '!documentPictureInPicture.window && toggle.ariaLabel==="Pause"')
        self.assertEqual(evaluate(target, 'content.scrollTop'), 17)
        evaluate(self.worker(), 'chrome.action.setPopup({popup:""})')
        self.activate(target)
        wait_for(target, '!!documentPictureInPicture.window?.document.querySelector("#pip-music")')
        evaluate(target, '''window.before=documentPictureInPicture.window;
          const replacement=bar.cloneNode(true);
          replacement.querySelector("#toggle").onclick=toggle.onclick;
          replacement.className="VibePlayerBar_root__example";
          replacement.querySelector("#toggle").className="VibePlayerControls_playButton__example";
          replacement.querySelector("#toggle use").href.baseVal="#pause";
          replacement.querySelector("#position").className="VibePlayerbarMeta_slider__example";
          replacement.querySelector("#position").disabled=true;
          bar.remove();setTimeout(()=>document.body.append(replacement),100)''')
        wait_for(target, '''window.bar && before===documentPictureInPicture.window &&
          before.document.querySelector("#pip-seek").disabled && before.document.querySelector("#pip-back").hidden''')
        self.click_control('pip-play')
        wait_for(target, 'toggle.ariaLabel==="Play"')
        evaluate(target, 'bar.remove()')
        wait_for(target, '!documentPictureInPicture.window')

    def test_html_audio_before_first_play(self):
        import io
        import wave
        data = io.BytesIO()
        with wave.open(data, 'wb') as audio:
            audio.setparams((1, 1, 8000, 0, 'NONE', ''))
            audio.writeframes(bytes([128]) * 16000)
        url = 'data:audio/wav;base64,' + base64.b64encode(data.getvalue()).decode()
        evaluate(self.page, f'''originalNode.remove();
          const url = {json.dumps(url)};
          window.song = document.createElement('audio');
          song.controls = song.loop = true;
          song.preload = 'none';
          song.title = 'Before playback';
          const source = document.createElement('source');
          source.src = url;
          source.type = 'audio/wav';
          song.append(source);
          document.body.append(song);
          const second = document.createElement('audio');
          second.preload = 'none';
          second.src = url;
          second.hidden = true;
          document.body.append(second);void 0''')
        self.assertEqual(evaluate(self.page, '[song.readyState,second.readyState]'), [0,0])
        self.activate()
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.assertEqual(evaluate(picker, 'document.querySelectorAll(".video:not(:has(.video-start))").length'), 2)
        self.click_at(picker, '.video[title^="Before playback"]')
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-track-title")?.textContent==="Before playback"')
        self.assertTrue(evaluate(self.page, 'song.paused && second.paused && song.readyState===0'))
        pip = self.pip_target()
        self.assertNotIn('LIVE', evaluate(pip, 'document.querySelector("#pip-time").textContent'))
        self.click_control('pip-play', pip)
        wait_for(self.page, '!song.paused && song.currentTime>0 && second.paused')
        wait_for(pip, 'document.querySelector("#pip-time").textContent.endsWith("0:02")')
        self.click_control('pip-close', pip)
        wait_for(self.page, '!documentPictureInPicture.window && !song.paused')
        self.activate()
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-track-title")?.textContent==="Before playback"')

    def test_picker_opens_paused_audio_without_taking_over_video(self):
        evaluate(self.page, '''const song = new Audio('/flower.mp4');
          song.title='Another player';
          document.body.append(song);''')
        wait_for(self.page, 'song.readyState >= 2')
        self.activate(menu=True)
        picker = self.picker_target()
        self.addCleanup(self.close_picker, picker)
        self.click_at(picker, 'button[title^="Another player"]')
        wait_for(self.page, 'documentPictureInPicture.window?.document.querySelector("#pip-track-title")?.textContent==="Another player"')
        self.assertTrue(evaluate(self.page, 'song.paused && !originalNode.paused'))

    def test_video_track_buttons_ignore_unrelated_controls_and_replace_capture(self):
        evaluate(self.page, '''const next = document.createElement("button");
          next.title="Next video";next.onclick=()=>{originalNode.src="flower.mp4?track=2";originalNode.play()};
          originalNode.parentElement.append(next);
          const nav = document.createElement("nav"), prev=document.createElement("button");
          prev.title="Previous track";nav.append(prev);originalNode.parentElement.append(nav)''')
        pip = self.open_pip()
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-previous").hidden'))
        evaluate(pip, 'window.first=document.querySelector("video").srcObject.getVideoTracks()[0]')
        self.click_control('pip-next', pip)
        wait_for(self.page, 'originalNode.currentSrc.endsWith("track=2") && !originalNode.paused')
        wait_for(pip, '''first.readyState==="ended" && document.querySelector("video").readyState>=2 &&
          document.querySelector("video").srcObject?.getVideoTracks()[0].readyState==="live"''')
        evaluate(self.page, 'next.after(next.cloneNode(true))')
        wait_for(pip, 'document.querySelector("#pip-next").hidden')

    def test_video_winamp_theme_keeps_capture_and_music_preference(self):
        pip = self.open_pip()
        evaluate(pip, 'window.originalStream=document.querySelector("#pip-video").srcObject;void 0')
        self.click_control('pip-menu-toggle', pip)
        self.click_control('pip-options', pip)
        url = f'chrome-extension://{self.extension_id}/options.html'
        options = next(t for t in base.fetch(f'http://127.0.0.1:{base.PORT}/json/list') if t['url']==url)
        self.addCleanup(self.close_picker, options)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        retro = 'getComputedStyle(document.querySelector("#pip-play")).backgroundImage!=="none"'
        try:
            self.click_at(options, 'label:has([name=videoTheme][value=winamp])')
            wait_for(pip, retro)
            self.assertTrue(evaluate(pip, '''document.querySelector("#pip-video").srcObject===originalStream &&
              originalStream.active && document.querySelector("#pip-video").clientHeight===innerHeight'''))
            self.assertFalse(evaluate(self.page, 'originalNode.paused'))
            rpc(options['webSocketDebuggerUrl'], [{'method':'Page.reload'}])
            wait_for(options, '''document.querySelector("#prefs-form")?.dataset.ready==="true" &&
              document.querySelector("[name=videoTheme][value=winamp]").checked &&
              document.querySelector("[name=musicTheme][value=standard]").checked''')
            self.click_at(options, '[name=videoTheme][value=mpc]')
            wait_for(pip, '''document.querySelector("#pip-video").getBoundingClientRect().bottom <=
              document.querySelector("#pip-controls").getBoundingClientRect().top''')
            self.assertTrue(evaluate(pip, 'document.querySelector("#pip-video").srcObject===originalStream && originalStream.active'))
            self.click_control('pip-play', pip)
            wait_for(self.page, 'originalNode.paused')
            self.click_control('pip-back', pip)
            wait_for(self.page, 'originalNode.currentTime===0')
        finally:
            evaluate(options, 'document.querySelector("#prefs-reset").click()')
            wait_for(pip, f'!({retro})')
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-video").srcObject===originalStream && originalStream.active'))

    def test_live_control_order_and_visibility(self):
        pip = self.open_pip()
        self.click_control('pip-menu-toggle', pip)
        self.click_control('pip-options', pip)
        url = f'chrome-extension://{self.extension_id}/options.html'
        options = next(t for t in base.fetch(f'http://127.0.0.1:{base.PORT}/json/list') if t['url']==url)
        self.addCleanup(self.close_picker, options)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        try:
            self.click_at(options, '[data-button-id=back] [data-move=up]')
            self.click_at(options, '[data-button-id=close] [data-move=up]')
            self.click_at(options, '[data-button-id=rate] input')
            wait_for(pip, '''document.querySelector("#pip-back + #pip-play") &&
              document.querySelector("#pip-close + #pip-return") && document.querySelector("#pip-rate").hidden''')
            self.click_control('pip-play', pip)
            wait_for(self.page, 'originalNode.paused')
        finally:
            evaluate(options, 'document.querySelector("#prefs-reset").click()')
            wait_for(pip, 'document.querySelector("#pip-play + #pip-back") && !document.querySelector("#pip-rate").hidden')

    def test_local_audio_uses_music_card_without_autoplay(self):
        import tempfile
        import wave
        with tempfile.TemporaryDirectory() as folder:
            filename = ROOT / folder / 'silence.wav'
            with wave.open(str(filename), 'wb') as audio:
                audio.setparams((1, 1, 8000, 0, 'NONE', ''))
                audio.writeframes(bytes([128]) * 16000)
            picker = self.local_picker()
            self.select_local_file(picker, filename)
            wait_for(picker, '!document.querySelector("#local-open").disabled')
            self.click_control('local-open', picker)
            wait_for(picker, 'documentPictureInPicture.window?.document.querySelector("#pip-track-title")?.textContent==="silence.wav"')
            self.assertTrue(evaluate(picker, 'document.querySelector("#local-video").paused'))
            pip = self.pip_target()
            self.assertTrue(evaluate(pip, 'document.querySelector("#pip-previous").hidden && document.querySelector("#pip-next").hidden'))
            self.click_control('pip-play', pip)
            wait_for(picker, '!document.querySelector("#local-video").paused')
            self.click_control('pip-close', pip)

    def test_unavailable_caption_toggle_is_not_offered(self):
        pip = self.open_pip()
        self.assertTrue(evaluate(pip, '!document.querySelector("#pip-captions")'))

    def test_title_tooltip_contains_full_untruncated_safe_title(self):
        title = ('Длинное название видео <b>без HTML</b> — ' * 8).strip()

        evaluate(self.page, f'document.title = {json.dumps(title)}')
        pip = self.open_pip()
        result = evaluate(pip, '''(() => {
          const title = document.querySelector('#pip-title');
          return {text: title.textContent, tooltip: title.title,
            truncated: title.scrollWidth > title.clientWidth, children: title.children.length};
        })()''')
        self.assertEqual(result['text'], title)
        self.assertTrue(result['truncated'])
        self.assertEqual(result['children'], 0)
        self.assertEqual(result['tooltip'], title)

    def test_pip_site_icon_respects_live_opt_in(self):
        evaluate(self.page, '''const link = document.createElement('link');
          link.rel = 'icon'; link.href = '/site-icon.svg'; document.head.append(link)''')
        pip = self.open_pip()
        worker = self.worker()
        self.addCleanup(evaluate, worker, 'chrome.storage.local.remove("loadSiteFavicons")')
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-favicon").hidden'))
        evaluate(worker, 'chrome.storage.local.set({loadSiteFavicons:true})')
        wait_for(pip, 'document.querySelector("#pip-header img:not([hidden])")?.naturalWidth === 16')
        evaluate(worker, 'chrome.storage.local.set({loadSiteFavicons:false})')
        wait_for(pip, 'document.querySelector("#pip-favicon").hidden && !document.querySelector("#pip-favicon").hasAttribute("src")')

    def test_timeline_hover_previews_pointer_time_without_seeking(self):
        pip = self.open_pip()
        evaluate(self.page, 'originalNode.pause(); originalNode.currentTime = 1')
        wait_for(pip, 'document.querySelector("#pip-seek").value === "1"')
        self.assertTrue(evaluate(pip, 'Boolean(document.querySelector("#pip-seek-tooltip"))'), 'Timeline time tooltip is missing')
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-seek-tooltip").hidden'))
        bounds = evaluate(pip, '''(() => {
          const e = document.querySelector('#pip-seek'), r = e.getBoundingClientRect();
          return {x: r.x, y: r.y + r.height / 2, width: r.width, min: +e.min, max: +e.max};
        })()''')

        for fraction in [0, .25, .75, 1]:
            x = bounds['x'] + 5.5 + (bounds['width'] - 11) * fraction
            result = rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mouseMoved', 'x': x, 'y': bounds['y']}}])[0]
            self.assertTrue(result['ok'], result)
            wait_for(pip, '!document.querySelector("#pip-seek-tooltip").hidden')
            seconds = math.floor(bounds['min'] + (bounds['max'] - bounds['min']) * fraction)
            expected = f'{seconds // 60}:{seconds % 60:02d}'
            self.assertEqual(evaluate(pip, 'document.querySelector("#pip-seek-tooltip").textContent'), expected)
            self.assertTrue(evaluate(pip, '''(() => {
              const e = document.querySelector('#pip-seek-tooltip'), r = e.getBoundingClientRect();
              return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && getComputedStyle(e).pointerEvents === 'none';
            })()'''))
        self.assertAlmostEqual(evaluate(self.page, 'originalNode.currentTime'), 1, places=2)
        rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mouseMoved', 'x': 160, 'y': 100}}])
        wait_for(pip, 'document.querySelector("#pip-seek-tooltip").hidden')

    def test_time_and_speed_share_icon_row_height_at_both_sizes(self):
        pip = self.open_pip()
        window_id = rpc(self.browser, [{'method': 'Browser.getWindowForTarget', 'params': {'targetId': pip['id']}}])[0]['result']['windowId']
        for width in [520, 320]:
            rpc(self.browser, [{'method': 'Browser.setWindowBounds', 'params': {'windowId': window_id, 'bounds': {'width': width, 'height': 350}}}])
            wait_for(pip, f'innerWidth <= {width} && innerWidth >= {width - 32}')
            geometry = evaluate(pip, '''(() => {
              const ids = ['pip-play', 'pip-mute', 'pip-time', 'pip-rate', 'pip-menu-toggle'];
              return ids.map(id => {
                const e = document.getElementById(id), r = e.getBoundingClientRect();
                return {id, height: r.height, center: r.y + r.height / 2};
              });
            })()''')
            for item in geometry:
                self.assertAlmostEqual(item['height'], geometry[0]['height'], delta=.5, msg=str(geometry))
                self.assertAlmostEqual(item['center'], geometry[0]['center'], delta=.5, msg=str(geometry))
            point = evaluate(pip, '(() => {const r = document.querySelector("#pip-seek").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()')
            rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mouseMoved', **point}}])
            wait_for(pip, '!document.querySelector("#pip-seek-tooltip").hidden')
            screenshot = rpc(pip['webSocketDebuggerUrl'], [{'method': 'Page.captureScreenshot', 'params': {'format': 'png', 'captureBeyondViewport': False}}])[0]
            self.assertTrue(screenshot['ok'], screenshot)
            folder = ROOT / 'reports/screenshots'
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f'pip-ui-{width}.png').write_bytes(base64.b64decode(screenshot['result']['data']))

    def test_speed_selector_remains_keyboard_operable(self):
        pip = self.open_pip()
        evaluate(pip, 'document.querySelector("#pip-rate").focus()')
        result = rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': 'ArrowDown', 'windowsVirtualKeyCode': 40}}])[0]
        self.assertTrue(result['ok'], result)
        wait_for(pip, 'document.activeElement.id === "pip-rate-custom"')
        rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': 'Escape', 'windowsVirtualKeyCode': 27}}])
        self.assertTrue(evaluate(pip, 'document.querySelector("#pip-rate-form").hidden && document.activeElement.id === "pip-rate"'))
        self.assertEqual(evaluate(self.page, 'originalNode.playbackRate'), 1)
        rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchKeyEvent', 'params': {'type': 'keyDown', 'key': 'End', 'windowsVirtualKeyCode': 35}}])
        wait_for(self.page, 'originalNode.playbackRate === 2')

    def test_fps_settings_limit_only_the_mirror_and_restore_auto(self):
        evaluate(self.page, '''const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          window.stream = canvas.captureStream(60);
          window.track = stream.getVideoTracks()[0];
          window.timer = setInterval(() => {
            ctx.fillStyle = `hsl(${performance.now() % 360} 70% 50%)`;
            ctx.fillRect(0,0,300,150);
          }, 8);
          originalNode.srcObject = stream; originalNode.play()''', True)
        self.addCleanup(evaluate, self.page, 'clearInterval(timer);track.stop()')
        pip = self.open_pip()
        self.click_control('pip-menu-toggle', pip)
        self.assertFalse(evaluate(pip, 'Boolean(document.querySelector("#pip-fps"))'))
        evaluate(pip, 'window.current = () => document.querySelector("#pip-video").srcObject.getVideoTracks()[0]')
        url = f'chrome-extension://{self.extension_id}/options.html'
        tid = rpc(self.browser, [{'method':'Target.createTarget','params':{'url':url}}])[0]['result']['targetId']
        self.addCleanup(rpc, self.browser, [{'method':'Target.closeTarget','params':{'targetId':tid}}])
        options = next(t for t in base.fetch(f'http://127.0.0.1:{base.PORT}/json/list') if t['id']==tid)
        wait_for(options, 'document.querySelector("#prefs-form")?.dataset.ready==="true"')
        evaluate(options, '''const fps = document.querySelector("#fps-limit");
          window.choose = value => { fps.value = value; fps.dispatchEvent(new Event("change",{bubbles:true})); };
          choose("30")''')
        wait_for(pip, 'current().getConstraints().frameRate?.max === 30')
        wait_for(pip, 'Number(document.querySelector("#pip-fps-current").textContent.match(/[0-9]+/)?.[0]) > 0')
        self.assertLessEqual(evaluate(pip, 'current().getSettings().frameRate'), 30)
        self.assertLessEqual(evaluate(pip, 'Number(document.querySelector("#pip-fps-current").textContent.match(/[0-9]+/)[0])'), 33)
        self.assertTrue(evaluate(self.page, '!track.getConstraints().frameRate && track.readyState === "live" && originalNode.playbackRate === 1'))
        evaluate(options, 'choose("60")')
        wait_for(pip, 'current().getConstraints().frameRate?.max === 60')
        self.assertEqual(evaluate(pip, 'current().getSettings().frameRate'), 60)
        evaluate(options, 'choose("auto")')
        wait_for(pip, '!current().getConstraints().frameRate')
        evaluate(options, 'choose("screen")')
        wait_for(pip, 'current().getConstraints().frameRate?.max > 0')
        evaluate(pip, 'const limited=current()')
        evaluate(options, 'document.querySelector("#prefs-reset").click()')
        wait_for(pip, 'limited.readyState === "ended" && !current().getConstraints().frameRate')
        self.assertTrue(evaluate(self.page, 'track.readyState === "live" && !originalNode.paused'))

    def test_unseekable_live_stream_does_not_offer_hover_time(self):
        evaluate(self.page, '''(() => {
          const canvas = document.createElement('canvas');
          canvas.width = 320; canvas.height = 180;
          canvas.getContext('2d').fillRect(0, 0, 320, 180);
          window.liveStream = canvas.captureStream(10);
          originalNode.srcObject = liveStream;
          return originalNode.play();
        })()''', True)
        wait_for(self.page, 'originalNode.readyState >= 2 && originalNode.duration === Infinity')
        pip = self.open_pip()
        try:
            self.assertTrue(evaluate(pip, 'document.querySelector("#pip-seek").disabled'))
            point = evaluate(pip, '(() => {const r = document.querySelector("#pip-seek").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()')
            rpc(pip['webSocketDebuggerUrl'], [{'method': 'Input.dispatchMouseEvent', 'params': {'type': 'mouseMoved', **point}}])
            self.assertTrue(evaluate(pip, 'document.querySelector("#pip-seek-tooltip").hidden'))
            self.assertIn('LIVE', evaluate(pip, 'document.querySelector("#pip-time").textContent'))
        finally:
            evaluate(self.page, 'liveStream.getTracks().forEach(track => track.stop())')


# Reuse only the harness, not inherited regression cases.
for name in dir(base.ExtensionTests):
    if name.startswith('test_'):
        setattr(UITests, name, None)


if __name__ == '__main__':
    unittest.main(verbosity=2)
