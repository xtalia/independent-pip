'use strict';
// Enhanced Picture-in-Picture controls for the source video.
globalThis.IndependentPiPOpen = async (selectedId, { documentOnly = false, title = document.title, windowSnapshot, start = false } = {}) => {
  globalThis.__independentPiPCancelPick?.();
  const key = '__independentPiPState';
  const settings = globalThis.IndependentPiPSettings;
  const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
  let preferences = settings.normalize(settings.defaults);
  const previous = globalThis[key];
  if (!selectedId && previous?.window && !previous.window.closed) {
    previous.window.close();
    return { ok: true, mode: 'closed' };
  }
  if (!selectedId) {
    const frame = globalThis.IndependentPiPFrame.take();
    if (frame) return { ok: true, mode: 'close-frame', frame };
  }
  let capture;
  let pipWindow;
  let source;
  try {
    const media = globalThis.IndependentPiPMedia;
    const videos = media.collect();
    if (selectedId) {
      source = videos.find(video => media.id(video) === selectedId);
      if (!source) throw new Error(i18n.getMessage('videoGone'));
      if (!documentOnly && source.ownerDocument.pictureInPictureElement === source) return { ok: true, mode: 'native' };
      if (start) await media.startSelected(source);
      const reason = media.unavailableReason(source);
      if (reason === 'blocked') throw new Error(i18n.getMessage('videoNoLongerAllowed'));
      if (reason) throw new Error(i18n.getMessage('videoGone'));
    } else {
      const nativeSource = videos.find(video => video.ownerDocument.pictureInPictureElement === video);
      if (nativeSource) {
        await nativeSource.ownerDocument.exitPictureInPicture();
        return { ok: true, mode: 'closed' };
      }
      const choose = { ok: true, mode: 'choose' };
      let deadline;
      for (let candidates = videos; ; candidates = media.collect()) {
        if (deadline !== undefined && !navigator.userActivation.isActive) return choose;
        let loading = candidates.length === 0;
        for (const video of candidates) {
          const reason = media.unavailableReason(video);
          if (reason === 'notReady') loading = true;
          if (reason || !media.playing(video)) continue;
          if (source) return choose;
          source = video;
        }
        if (source) break;
        // Once waiting, allow the page to start playback even if decoding already finished.
        if (deadline === undefined) {
          if (!loading || !navigator.userActivation.isActive) return choose;
          deadline = performance.now() + 2000;
          if (!(await settings.read().catch(() => null))?.waitForVideo) return choose;
        }
        const remaining = deadline - performance.now();
        if (remaining <= 0) return choose;
        await new Promise(resolve => setTimeout(resolve, Math.min(150, remaining)));
      }
    }
    const music = media.isAudio(source);
    let remote = globalThis.IndependentPiPYandex?.get(source);
    const sessionOnly = music && source === document.documentElement;
    // Even a lone DOM audio element can coexist with a detached session.
    const session = !documentOnly && (sessionOnly || remote) ? globalThis.IndependentPiPSession : undefined;
    let player = remote || (sessionOnly ? session : source);
    const clock = () => session?.duration > 0 && (sessionOnly || session.has('seekto')) ? session : player;
    const nativePiP = async () => {
      capture?.dispose();
      capture = undefined;
      if (documentOnly) throw new Error(i18n.getMessage('localPiPFailed'));
      if (!source.ownerDocument.pictureInPictureEnabled || typeof source.requestPictureInPicture !== 'function') throw new Error(i18n.getMessage('pipPolicyBlocked'));
      await source.requestPictureInPicture();
      previous?.window.close();
      return { ok: true, mode: 'native' };
    };
    if (!music) {
      if (!window.documentPictureInPicture || source.mediaKeys || typeof source.captureStream !== 'function') return await nativePiP();
      try { capture = globalThis.IndependentPiPCapture.open(source); }
      catch { return await nativePiP(); }
      if (!capture.hasVideo()) return await nativePiP();
    }
    try {
      pipWindow = await documentPictureInPicture.requestWindow(music
        ? { width: 470, height: 220, preferInitialWindowPlacement: true }
        : { width: 520, height: 360 });
    } catch (error) {
      if (music) throw error;
      return await nativePiP();
    }
    const doc = pipWindow.document;
    const { preview, viewport,
      favicon, returnButton, closeButton, subtitles, seek, seekTooltip, timeLabel,
      back, play, forward, mute, volume, volumeControl, volumePopup, rate, status,
      rateForm, rateSlider, customRate, menuToggle, menu, fpsCurrent, optionsButton, populateRates, selectRate,
      previousTrack, nextTrack, layout, updateMusic, localize, updatePlayback
    } = globalThis.IndependentPiPView.create({
      document: doc, music, title: music && !documentOnly ? source.ownerDocument.location.host : title,
    });
    let sourceEvents;
    const listenSource = (target, type, handler) => target.addEventListener(type, handler, { signal: sourceEvents.signal });
    const abort = new AbortController();
    const nonce = crypto.randomUUID();
    const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: abort.signal });
    if (!remote && !sessionOnly) populateRates(settings.rates(preferences), source.playbackRate);
    const tracks = {};
    layout(preferences, tracks);
    const range = () => {
      const timer = clock();
      if (timer.seekable?.length) return { start: timer.seekable.start(0), end: timer.seekable.end(timer.seekable.length - 1) };
      return { start: 0, end: Number.isFinite(timer.duration) ? timer.duration : 0 };
    };
    const setTime = value => {
      const bounds = range();
      if (bounds.end <= bounds.start || !Number.isFinite(value)) return;
      const target = Math.max(bounds.start, Math.min(value, bounds.end - 0.01));
      if (!session?.run('seekto', target) && !sessionOnly) player.currentTime = target;
    };
    const skip = seconds => {
      if (!session?.run(seconds < 0 ? 'seekbackward' : 'seekforward', Math.abs(seconds))) setTime(clock().currentTime + seconds);
    };
    const formatTime = (value) => {
      const seconds = Math.floor(Number.isFinite(value) && value > 0 ? value : 0);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    };
    const hideSeekTooltip = () => { seekTooltip.hidden = true; };
    const previewTime = (event) => {
      const bounds = range();
      if (bounds.end <= bounds.start) { hideSeekTooltip(); return; }
      const rect = seek.getBoundingClientRect();
      // The thumb centre travels between half-thumb insets, not edge to edge.
      const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left - 5.5) / Math.max(1, rect.width - 11)));
      seekTooltip.textContent = formatTime(bounds.start + fraction * (bounds.end - bounds.start));
      seekTooltip.hidden = false;
      const tip = seekTooltip.getBoundingClientRect();
      seekTooltip.style.left = `${Math.max(2, Math.min(pipWindow.innerWidth - tip.width - 2, event.clientX - tip.width / 2))}px`;
      seekTooltip.style.top = `${Math.max(2, rect.top - tip.height - 4)}px`;
    };
    listen(seek, 'pointerenter', previewTime);
    listen(seek, 'pointermove', previewTime);
    for (const event of ['pointerleave', 'pointercancel']) listen(seek, event, hideSeekTooltip);
    listen(pipWindow, 'blur', hideSeekTooltip);
    listen(pipWindow, 'resize', hideSeekTooltip);
    const watchedTracks = new WeakSet();
    let lastVolume;
    let hideTimer;
    let volumeHideTimer;
    let pointerDown = false;
    const keepControlsVisible = () => {
      const focused = doc.activeElement;
      const keyboardControl = focused?.closest('#pip-header,#pip-controls,#pip-menu') && focused.matches(':focus-visible');
      return player.paused || !menu.hidden || !rateForm.hidden || !volumePopup.hidden || pointerDown || Boolean(status.textContent) || keyboardControl;
    };
    const revealControls = () => {
      if (abort.signal.aborted || pipWindow.closed) return;
      pipWindow.clearTimeout(hideTimer);
      doc.body.classList.remove('pip-ui-hidden');
      if (!music && preferences.autoHide && !keepControlsVisible()) {
        hideTimer = pipWindow.setTimeout(() => {
          if (!abort.signal.aborted && !keepControlsVisible()) doc.body.classList.add('pip-ui-hidden');
        }, 3000);
      }
    };
    listen(doc, 'pointermove', revealControls);
    const positionVolume = () => {
      if (volumePopup.hidden) return;
      const button = mute.getBoundingClientRect();
      const limit = timeLabel.getBoundingClientRect().left;
      const horizontal = limit - button.right - 6 >= 116;
      volumePopup.dataset.orientation = horizontal ? 'horizontal' : 'vertical';
      volume.setAttribute('aria-orientation', horizontal ? 'horizontal' : 'vertical');
      const height = horizontal ? 32 : Math.max(44, Math.min(120, button.top - 8));
      volumePopup.style.height = `${height}px`;
      const width = horizontal ? 116 : 36;
      const x = horizontal ? button.right + 5 : button.left + (button.width - width) / 2;
      const y = horizontal ? button.top + (button.height - height) / 2 : button.top - height - 3;
      volumePopup.style.left = `${Math.max(2, Math.min(pipWindow.innerWidth - width - 2, x))}px`;
      volumePopup.style.top = `${Math.max(2, Math.min(pipWindow.innerHeight - height - 2, y))}px`;
    };
    const closeVolume = () => {
      pipWindow.clearTimeout(volumeHideTimer);
      volumePopup.hidden = true;
      mute.setAttribute('aria-expanded', 'false');
      revealControls();
    };
    const openVolume = () => {
      pipWindow.clearTimeout(volumeHideTimer);
      volumePopup.hidden = false;
      mute.setAttribute('aria-expanded', 'true');
      positionVolume();
      revealControls();
    };
    const deferVolumeClose = () => {
      pipWindow.clearTimeout(volumeHideTimer);
      volumeHideTimer = pipWindow.setTimeout(() => {
        const keyboardFocus = volumeControl.contains(doc.activeElement) && doc.activeElement.matches(':focus-visible');
        if (!pointerDown && !volumeControl.matches(':hover') && !keyboardFocus) closeVolume();
      }, 180);
    };
    listen(volumeControl, 'pointerenter', openVolume);
    listen(mute, 'pointermove', openVolume);
    listen(volumeControl, 'pointerleave', deferVolumeClose);
    listen(volumeControl, 'focusin', openVolume);
    listen(volumeControl, 'focusout', deferVolumeClose);
    listen(pipWindow, 'resize', positionVolume);
    listen(doc, 'pointerdown', () => { pointerDown = true; revealControls(); });
    for (const event of ['pointerup', 'pointercancel']) listen(doc, event, () => { pointerDown = false; deferVolumeClose(); revealControls(); });
    listen(doc, 'keydown', revealControls);
    listen(doc, 'focusin', revealControls);
    listen(doc, 'focusout', () => queueMicrotask(revealControls));
    let statusKey, statusDetail;
    const setStatus = (key, detail = '') => {
      statusKey = key;
      statusDetail = detail;
      status.textContent = key ? i18n.getMessage(key, detail) : detail;
    };
    const update = () => {
      const { paused, volume: level = 0 } = player;
      const { currentTime, duration } = clock();
      const muted = player.muted || level === 0;
      if (level > 0) lastVolume = level;
      if (paused || status.textContent) revealControls();
      updatePlayback(paused, muted);
      volume.value = String(muted ? 0 : level);
      if (!remote && !sessionOnly) selectRate(source.playbackRate);
      const bounds = range();
      seek.min = String(bounds.start);
      seek.max = String(bounds.end || 1);
      seek.disabled = bounds.end <= bounds.start || sessionOnly && !session.has('seekto');
      seek.value = String(currentTime);
      const progress = `${bounds.end > bounds.start ? Math.max(0, Math.min(100, (currentTime - bounds.start) / (bounds.end - bounds.start) * 100)) : 0}%`;
      seek.style.setProperty('--progress', progress);
      const classic = (music ? preferences.musicTheme : preferences.videoTheme) === 'mpc';
      if ((music || classic) && !sessionOnly) {
        const percent = `${muted ? 0 : Math.round(level * 100)}%`;
        if (remote && tracks.mute === false) delete timeLabel.dataset.volume;
        else if (timeLabel.dataset.volume !== percent) {
          timeLabel.dataset.volume = percent;
          timeLabel.style.setProperty('--volume', percent);
          mute.style.setProperty('--volume', percent);
        }
      }
      const end = Number.isNaN(duration) ? '–:––' : Number.isFinite(duration) ? formatTime(duration) : 'LIVE';
      timeLabel.textContent = `${formatTime(currentTime)} / ${end}`;
      if (music) {
        const metadata = session?.available && navigator.mediaSession.metadata || remote?.metadata(preferences.loadArtwork);
        updateMusic(source, metadata, preferences.loadArtwork);
        return;
      }
      const lines = [];
      for (const track of source.textTracks) {
        if (!watchedTracks.has(track)) {
          watchedTracks.add(track);
          listenSource(track, 'cuechange', update);
        }
        if (track.mode === 'showing') {
          for (const cue of track.activeCues || []) lines.push(typeof cue.getCueAsHTML === 'function' ? cue.getCueAsHTML().textContent : cue.text || '');
        }
      }
      subtitles.textContent = lines.join('\n');
      subtitles.hidden = !subtitles.textContent;
    };
    const togglePlay = async () => {
      try {
        if (!session?.run(player.paused ? 'play' : 'pause') && !sessionOnly) {
          if (remote) remote.toggle();
          else if (source.paused) await source.play();
          else source.pause();
        }
        setStatus();
      } catch (error) { setStatus(undefined, String(error.message || error)); }
      update();
    };
    listen(play, 'click', togglePlay);
    let trackDeadline = 0;
    let transport;
    const step = direction => {
      if (session?.run(`${direction}track`) || transport?.step(direction)) {
        trackDeadline = performance.now() + 5000;
        update();
      }
    };
    listen(previousTrack, 'click', () => step('previous'));
    listen(nextTrack, 'click', () => step('next'));
    const dragController = globalThis.IndependentPiPDrag.attach({
      document: doc, preview: music ? preview : viewport, pipWindow, signal: abort.signal, nonce,
      sendMessage: message => chrome.runtime.sendMessage(message),
      createGesture: () => crypto.randomUUID(),
      onBoundary: limited => {
        if (limited === (statusKey === 'dragScreenBoundary')) return;
        setStatus(limited ? 'dragScreenBoundary' : undefined);
        revealControls();
      },
      onError: error => { setStatus('dragError', String(error.message || error)); revealControls(); }
    });
    listen(pipWindow, 'blur', () => { pointerDown = false; revealControls(); });
    listen(music ? preview : viewport, 'click', event => {
      if (dragController.shouldSuppressClick(event)) { event.preventDefault(); return; }
      togglePlay();
    });
    listen(back, 'click', () => skip(-10));
    listen(forward, 'click', () => skip(10));
    listen(seek, 'input', () => setTime(Number(seek.value)));
    const toggleMute = () => {
      if (sessionOnly) return;
      if (remote) remote.volume = remote.volume === 0 ? lastVolume : 0;
      else if (source.muted || source.volume === 0) {
        if (source.volume === 0) source.volume = lastVolume;
        source.muted = false;
      } else source.muted = true;
      update();
    };
    listen(mute, 'click', toggleMute);
    const applyVolume = () => {
      player.volume = volume.valueAsNumber;
      if (!remote) source.muted = source.volume === 0;
      update();
    };
    listen(volume, 'input', applyVolume);
    listen(volumeControl, 'wheel', event => {
      if (event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      const before = volume.value;
      if (event.deltaY < 0) volume.stepUp(5);
      else volume.stepDown(5);
      if (volume.value !== before) applyVolume();
    });
    const fpsMenu = !music && globalThis.IndependentPiPFps.attach({
      pipWindow, preview, fpsCurrent, signal: abort.signal,
      setFrameLimit: (limit, failed) => capture?.setFrameLimit(limit, failed),
      onError: (key, detail) => { setStatus(key, detail); revealControls(); },
    });
    const setMenuOpen = open => {
      menu.hidden = !open;
      menuToggle.setAttribute('aria-expanded', String(open));
      if (fpsMenu) fpsMenu.setVisible(open);
      revealControls();
    };
    const closeRate = () => {
      rateForm.hidden = true;
      setStatus();
      revealControls();
    };
    const applyRate = (text, live = false) => {
      let value;
      try { value = settings.parseRate(text); }
      catch { setStatus('invalidRate'); revealControls(); return; }
      try {
        source.playbackRate = value;
        if (live) {
          customRate.value = String(source.playbackRate);
          setStatus();
        } else {
          if (!rateForm.hidden) rate.focus();
          closeRate();
        }
      } catch (error) { setStatus(undefined, String(error.message || error)); }
      update();
    };
    listen(rate, 'change', () => {
      if (rate.value !== 'custom') return applyRate(rate.value);
      selectRate(source.playbackRate);
      if (!menu.hidden) setMenuOpen(false);
      rateSlider.value = customRate.value = String(source.playbackRate);
      rateForm.hidden = false;
      customRate.focus();
      customRate.select();
      revealControls();
    });
    listen(rateSlider, 'input', () => applyRate(rateSlider.value, true));
    listen(rateSlider, 'wheel', event => {
      if (event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      const before = rateSlider.value;
      if (event.deltaY < 0) rateSlider.stepUp();
      else rateSlider.stepDown();
      if (rateSlider.value !== before) applyRate(rateSlider.value, true);
    });
    listen(rateForm, 'submit', event => { event.preventDefault(); applyRate(customRate.value); });
    listen(menuToggle, 'click', () => {
      if (!rateForm.hidden) closeRate();
      setMenuOpen(menu.hidden);
    });
    listen(doc, 'pointerdown', event => {
      if (!rateForm.hidden && !rateForm.contains(event.target)) closeRate();
      if (!menu.hidden && !menu.contains(event.target) && !menuToggle.contains(event.target)) setMenuOpen(false);
    });
    listen(optionsButton, 'click', async () => {
      setMenuOpen(false);
      try {
        const response = await chrome.runtime.sendMessage({ type: 'independent-pip:options' });
        if (response?.ok) setStatus();
        else if (response?.message) setStatus(undefined, response.message);
        else setStatus('openSettingsFailed');
      } catch (error) { setStatus(undefined, String(error.message || error)); }
    });
    const returnToPage = () => {
      window.focus();
      // Centering a music bar can scroll even overflow:hidden site containers.
      if (!music) source.scrollIntoView({ block: 'center' });
      pipWindow.close();
    };
    listen(returnButton, 'click', returnToPage);
    listen(closeButton, 'click', () => pipWindow.close());
    listen(doc, 'keydown', (event) => {
      if (event.key === 'Escape' && !volumePopup.hidden) {
        mute.focus();
        closeVolume();
        event.preventDefault();
        return;
      }
      if (event.key === 'Escape' && !rateForm.hidden) {
        closeRate();
        rate.focus();
        event.preventDefault();
        return;
      }
      if (event.key === 'Escape' && !menu.hidden) {
        closeVolume();
        setMenuOpen(false);
        menuToggle.focus();
        event.preventDefault();
        return;
      }
      if (event.target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(event.target.tagName)) return;
      if (event.key === ' ') togglePlay();
      else if (event.key === 'ArrowLeft') skip(event.shiftKey ? -30 : -10);
      else if (event.key === 'ArrowRight') skip(event.shiftKey ? 30 : 10);
      else if (event.key.toLowerCase() === 'm') toggleMute();
      else if (event.key === 'Escape') pipWindow.close();
      else return;
      event.preventDefault();
    });
    let removeSourceOverlay;
    let remounting = false;
    const observeSource = () => {
      if (!music && (source.disablePictureInPicture || source.mediaKeys)) return pipWindow.close();
      if (source.isConnected || remounting) return;
      if (!remote) return pipWindow.close();
      // Follow only the same document's transport when switching to My Wave.
      remounting = true;
      globalThis.IndependentPiPYandex.whenReady(2500, abort.signal).then(bar => {
        remounting = false;
        if (abort.signal.aborted) return;
        if (!bar || media.unavailableReason(bar)) return pipWindow.close();
        remote = globalThis.IndependentPiPYandex.get(bar);
        source = bar;
        player = remote;
        attachSource();
      });
    };
    const observer = new MutationObserver(observeSource);
    const lost = () => pipWindow.close();
    const reconnect = async () => {
      if (capture) return;
      if (source.mediaKeys || media.isAudio(source) || media.unavailableReason(source)) return lost();
      let next;
      try {
        next = capture = globalThis.IndependentPiPCapture.open(source);
        if (!next.hasVideo()) return lost();
        await next.attach(preview);
        if (capture === next && !abort.signal.aborted) fpsMenu.setLimit(preferences.fpsLimit);
      } catch { if (capture === next && !abort.signal.aborted) lost(); }
    };
    const attachSource = () => {
      sourceEvents?.abort();
      sourceEvents = new AbortController();
      lastVolume = player.volume || 0.5;
      setStatus();
      let fallback = {};
      const onChange = available => {
        fallback = available;
        Object.assign(tracks, available);
        if (session) {
          tracks.previous = !!available.previous || session.has('previoustrack');
          tracks.next = !!available.next || session.has('nexttrack');
          const seek = session.has('seekto') && clock().duration > 0;
          tracks.back = available.back !== false || seek || session.has('seekbackward');
          tracks.forward = available.forward !== false || seek || session.has('seekforward');
          tracks.play = available.play !== false || session.has(player.paused ? 'play' : 'pause');
        }
        layout(preferences, tracks);
        positionVolume();
      };
      if (session) {
        const refresh = () => {
          session.refresh();
          if (sessionOnly && !globalThis.IndependentPiPSession) return pipWindow.close();
          onChange(fallback);
          update();
        };
        if (sessionOnly) fallback = { play: false, back: false, forward: false, mute: false, rate: false };
        refresh();
        // MediaSession exposes no metadata or playback-state change event.
        const timer = pipWindow.setInterval(refresh, 500);
        sourceEvents.signal.addEventListener('abort', () => pipWindow.clearInterval(timer), { once: true });
        if (sessionOnly) return;
      }
      if (remote) {
        transport = remote;
        remote.attach({ signal: sourceEvents.signal, onChange, update });
        return;
      }
      if (!documentOnly) transport = globalThis.IndependentPiPTracks.attach({ source, signal: sourceEvents.signal, onChange });
      listenSource(source, 'play', revealControls);
      for (const event of ['play', 'pause', 'timeupdate', 'volumechange', 'ratechange', 'durationchange', 'seeked']) listenSource(source, event, update);
      if (music) {
        listenSource(source, 'loadedmetadata', update);
        listenSource(source, 'error', lost);
      } else {
        for (const event of ['addtrack', 'removetrack', 'change']) listenSource(source.textTracks, event, update);
        listenSource(source, 'emptied', () => {
          if (!capture) return;
          if (!trackDeadline || performance.now() > trackDeadline) return lost();
          trackDeadline = 0;
          capture.dispose();
          capture = undefined;
        });
        listenSource(source, 'error', () => { if (!capture) lost(); });
        listenSource(source, 'loadeddata', reconnect);
        if (preferences.showSourceOverlay) removeSourceOverlay = globalThis.IndependentPiPSourceOverlay.show(source, returnToPage);
      }
      update();
    };
    attachSource();
    observer.observe(source.ownerDocument, { childList: true, subtree: true });
    const root = source.getRootNode();
    if (root !== source.ownerDocument) observer.observe(root, { childList: true, subtree: true });
    if (!music) observer.observe(source, { attributeFilter: ['disablepictureinpicture'] });
    if (source.ownerDocument.defaultView !== window) listen(source.ownerDocument.defaultView, 'pagehide', lost);
    if (remote) observeSource();
    listen(window, 'pagehide', lost);
    const state = { window: pipWindow };
    globalThis[key] = state;
    let iconRevision = 0;
    const updateIcon = ({ showFavicons, loadFavicons }) => {
      const revision = ++iconRevision;
      favicon.hidden = true;
      favicon.removeAttribute('src');
      if (documentOnly || !/^https?:$/.test(location.protocol)) return;
      const cached = async () => {
        if (!showFavicons) return;
        const result = await chrome.runtime.sendMessage({ type: 'independent-pip:cached-icon' }).catch(() => null);
        if (result?.ok && revision === iconRevision && !abort.signal.aborted) {
          favicon.onerror = null;
          favicon.src = result.url;
        }
      };
      favicon.onload = () => { favicon.hidden = false; };
      if (!loadFavicons) return cached();
      const url = document.querySelector('link[rel~="icon" i]')?.href;
      const direct = url || new URL('/favicon.ico', location.href).href;
      if (!settings.allowedImage(direct)) return cached();
      favicon.crossOrigin = 'anonymous';
      favicon.onerror = cached;
      favicon.src = direct;
    };
    const applyPreferences = (raw) => {
      if (abort.signal.aborted) return;
      const next = settings.normalize(raw);
      if (next.showFavicons !== preferences.showFavicons || next.loadFavicons !== preferences.loadFavicons) updateIcon(next);
      if (fpsMenu && next.fpsLimit !== preferences.fpsLimit) fpsMenu.setLimit(next.fpsLimit);
      preferences = next;
      if (!music && preferences.showSourceOverlay) removeSourceOverlay ??= globalThis.IndependentPiPSourceOverlay.show(source, returnToPage);
      else if (removeSourceOverlay) {
        removeSourceOverlay();
        removeSourceOverlay = undefined;
      }
      doc.body.dataset.autoHide = String(preferences.autoHide);
      layout(preferences, tracks);
      if (menuToggle.hidden && !menu.hidden) setMenuOpen(false);
      if (rate.hidden && !rateForm.hidden) closeRate();
      if (volumeControl.hidden && !volumePopup.hidden) closeVolume();
      positionVolume();
      if (!remote && !sessionOnly) populateRates(settings.rates(preferences), source.playbackRate);
      update();
      revealControls();
    };
    const mergeChanges = (base, changes) => {
      const prefs = changes[settings.key], direct = changes[settings.loadFaviconsKey], fps = changes[settings.fpsKey];
      return {
        ...(prefs ? prefs.newValue : base),
        fpsLimit: fps ? fps.newValue : base.fpsLimit,
        loadFavicons: direct ? direct.newValue : base.loadFavicons,
      };
    };
    // A delayed initial read must not undo a change, especially an artwork opt-out.
    let pendingChanges;
    let reading = true;
    const storageChanged = (changes, area) => {
      if (area !== 'local' || !(changes[settings.key] || changes[settings.loadFaviconsKey] || changes[settings.fpsKey])) return;
      if (reading) Object.assign(pendingChanges ??= {}, changes);
      applyPreferences(mergeChanges(preferences, changes));
    };
    chrome.storage.onChanged.addListener(storageChanged);
    // Read only after requestWindow: storage must not delay the activating gesture.
    settings.read().then(raw => applyPreferences(pendingChanges ? mergeChanges(raw, pendingChanges) : raw)).catch(error => {
      if (!abort.signal.aborted) { setStatus('settingsNotRead', String(error.message || error)); revealControls(); }
    }).finally(() => { reading = false; pendingChanges = undefined; });
    const localizeDrag = () => {
      preview.title = i18n.getMessage(doc.body.dataset.dragAvailable === 'true' ? 'dragClickHint' : 'moveNativeFrame');
    };
    const unsubscribe = i18n.subscribe?.(() => {
      localize();
      localizeDrag();
      if (statusKey) setStatus(statusKey, statusDetail);
      positionVolume();
    });
    pipWindow.addEventListener('pagehide', () => {
      unsubscribe?.();
      removeSourceOverlay?.();
      observer.disconnect();
      dragController.cleanup();
      chrome.runtime.sendMessage({ type: 'independent-pip:release', nonce }).catch(() => {});
      pipWindow.clearTimeout(hideTimer);
      pipWindow.clearTimeout(volumeHideTimer);
      chrome.storage.onChanged.removeListener(storageChanged);
      sourceEvents.abort();
      abort.abort();
      capture?.dispose();
      if (globalThis[key] === state) delete globalThis[key];
    }, { once: true });
    if (capture) {
      // A paused source in a background frame may not deliver a frame until
      // the user presses Play. Keep the picker and window binding responsive.
      if (source.paused) {
        viewport.dataset.wait = '';
        if (source.poster) preview.poster = source.poster;
        preview.addEventListener('loadeddata', () => {
          delete viewport.dataset.wait;
          preview.removeAttribute('poster');
        }, { once: true, signal: abort.signal });
      }
      const initial = capture;
      initial.attach(preview).catch(error => {
        if (!abort.signal.aborted && capture === initial && error.name !== 'AbortError') lost();
      });
    }
    try {
      const message = { type: 'independent-pip:bind', nonce };
      if (windowSnapshot) {
        message.priorWindowIds = await windowSnapshot;
        if (!message.priorWindowIds || abort.signal.aborted) throw new Error(i18n.getMessage('windowNotDraggable'));
      }
      const bound = await chrome.runtime.sendMessage(message);
      if (!abort.signal.aborted) {
        doc.body.dataset.dragAvailable = String(Boolean(bound?.ok));
        if (!bound?.ok && bound?.message) preview.title = bound.message;
        else localizeDrag();
      }
    } catch {
      if (!abort.signal.aborted) { doc.body.dataset.dragAvailable = 'false'; localizeDrag(); }
    }
    return { ok: true, mode: 'document' };
  } catch (error) {
    capture?.dispose();
    pipWindow?.close();
    return { ok: false, message: String(error?.message || error) };
  }
};
