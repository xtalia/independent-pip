// DOM and styling for the PiP document; media ownership stays with the caller.
(() => {
  'use strict';
  const winamp = `
      body{--edge:#131522;--light:#9296aa;--glow:#a2ff77;--amber:#ffbc49;--inset:clamp(6px,2.4vw,14px);
        --case:linear-gradient(112deg,#40465d,#26293b 68%,#393d53);
        --bevel:inset 1px 1px #999fb5,inset -2px -2px var(--edge),inset 3px 3px #575d74;color:#f1f3fc}
      #pip-header{height:28px;gap:4px}
      #pip-header::before,#pip-title::after{content:"";height:8px;flex:1;background:repeating-linear-gradient(#d7b674 0 1px,#926a35 1px 2px,#111320 2px 3px)}
      #pip-header::before{flex:.45}
      #pip-title{padding-left:4px;text-shadow:1px 1px #000;letter-spacing:1px;font:bold 12px/1 Consolas,monospace;text-transform:uppercase}
      #pip-favicon{width:14px;height:14px}
      #pip-time{font:bold 15px/1 Consolas,monospace;color:var(--amber)}
      #pip-timeline{display:flex;align-items:center;gap:2px}
      .pip-row,.pip-group{gap:2px}.pip-row{justify-content:space-between}.pip-group{flex:0 1 auto}
      #pip-seek{height:18px}#pip-seek:disabled{opacity:.42;cursor:default}
      #pip-seek::-webkit-slider-runnable-track{height:10px;border-radius:0;background:linear-gradient(90deg,#59472f var(--progress,0%),#111420 var(--progress,0%));box-shadow:inset 1px 2px #090a10,0 1px var(--light)}
      #pip-seek::-webkit-slider-thumb{height:14px;width:13px;border-radius:0;background:linear-gradient(90deg,#d79a38,#ffdc7f 35%,#9f6623 42% 52%,#ffcc6d 58%,#d89b3e);margin-top:-2px;border:1px solid #0e0e16}
      #pip-header button,.pip-row button,#pip-rate{height:30px;min-width:clamp(24px,8vw,42px);border:1px solid #10111b;border-radius:1px;
        background:linear-gradient(#d6d9e3,#9aa0b4);box-shadow:inset 1px 1px #f4f4ff,inset -2px -2px #646b81;color:#171c2a;
        font:bold 16px/1 'Segoe UI Symbol',sans-serif;text-shadow:0 1px #ffffff77}
      #pip-header button{min-width:19px;height:18px;font-size:12px}
      #pip-rate{font:bold 14px/1 Consolas,monospace;width:clamp(46px,14vw,68px)}
      #pip-play{color:#0e482b;background:linear-gradient(#deebd8,#96b69d)}
      #pip-back,#pip-forward{font:bold 12px/1 Consolas,monospace}
      #pip-back::before{content:"−"}#pip-forward::before{content:"+"}
      #pip-header button:hover,.pip-row button:hover,#pip-rate:hover{filter:brightness(1.13)}
      #pip-header button:active,.pip-row button:active{box-shadow:inset 2px 2px #5a6279;padding:2px 0 0 2px}
      #pip-menu,#pip-rate-form,#pip-volume-popup{border-radius:1px;background:#232637;border:1px solid var(--light)}
      @media(max-width:365px){.pip-row button,#pip-rate{height:26px;font-size:13px}#pip-rate{width:44px}#pip-time{font-size:12px}}
    `;
  const winampVideo = `
      #pip-header,#pip-controls{background:var(--case);box-shadow:var(--bevel);padding-inline:var(--inset)}
      #pip-header::before{flex:0 1 12%}#pip-title{color:var(--glow)}
      #pip-controls{padding-block:4px 7px;gap:3px;grid-template-columns:minmax(0,1fr)}
      #pip-time{background:#0b100e;box-shadow:inset 1px 1px #05070a,1px 1px var(--light);padding-inline:6px;color:var(--glow)}
      @media(max-width:430px){.pip-row button{min-width:24px}#pip-time{font-size:12px;padding-inline:3px}#pip-rate{width:44px}}
      @media(max-height:165px){#pip-header{height:24px}#pip-controls{padding-block:2px 4px;gap:1px}#pip-seek{height:14px}}
    `;
  const mpc = `
      body{--face:#e6e5df;--shadow:#898982;--raised:inset 1px 1px #fff,inset -1px -1px var(--shadow);
        --sunken:inset 1px 1px var(--shadow),inset -1px -1px #fff}
      #pip-header{height:25px;padding:2px 4px 2px 7px;gap:3px;background:linear-gradient(90deg,#0a276a,#427dbb 68%,#9bc7ea);color:#fff}
      #pip-title{font:bold 13px Tahoma,sans-serif;margin-inline:3px;text-shadow:1px 1px #143267}
      #pip-favicon{height:16px;width:16px}
      #pip-header button{min-width:20px;height:18px;border-radius:0;background:var(--face);box-shadow:var(--raised);font-size:13px;color:#111}
      #pip-controls{padding:3px 5px 4px;gap:2px;background:var(--face);box-shadow:0 -1px #fff;color:#161616;grid-template-columns:minmax(0,1fr)}
      #pip-timeline{display:flex}
      #pip-seek{height:16px}
      #pip-seek::-webkit-slider-runnable-track{height:7px;border-radius:0;box-shadow:var(--sunken);background:linear-gradient(to right,#316ac5 var(--progress,0%),#fff var(--progress,0%))}
      #pip-seek::-webkit-slider-thumb{height:15px;width:9px;margin-top:-4px;border-radius:0;background:var(--face);border:1px solid #555;box-shadow:var(--raised)}
      .pip-row,.pip-group{gap:1px}.pip-group{flex:0 1 auto}.pip-row{justify-content:space-between}
      .pip-row button,#pip-rate{height:26px;min-width:clamp(23px,7vw,32px);border-radius:0;color:#101010;font:16px 'Segoe UI Symbol',sans-serif;font-variant-emoji:text}
      #pip-back,#pip-forward{font:bold 12px Tahoma,sans-serif}
      #pip-back::before{content:"−"}#pip-forward::before{content:"+"}
      #pip-rate{width:53px;font:14px Tahoma,sans-serif}
      .pip-row button:hover,#pip-rate:hover,#pip-header button:hover{background:#f4f3ef;box-shadow:var(--raised)}
      .pip-row button:active,#pip-header button:active{box-shadow:var(--sunken)}
      #pip-controls :focus-visible,#pip-header button:focus-visible{outline:1px dotted #111;outline-offset:-3px}
      #pip-time{font:13px Tahoma,sans-serif;font-variant-numeric:tabular-nums;height:22px;padding-inline:6px;box-shadow:var(--sunken)}
      .mpc-default{flex-wrap:wrap}
      .mpc-default #pip-time{order:1;flex-basis:100%;justify-content:space-between}
      .mpc-default #pip-time::before{content:attr(data-state)}
      .mpc-default #pip-mute::after{content:"";margin:0 5px;width:clamp(36px,14vw,90px);height:14px;clip-path:polygon(0 100%,100% 0,100% 100%);
        background:linear-gradient(to right,#255ead var(--volume,0%),#aaa var(--volume,0%))}
      #pip-menu,#pip-rate-form,#pip-volume-popup{border-radius:0;border:1px solid var(--shadow);background:var(--face);color:#111;box-shadow:var(--raised),2px 2px 5px #0006}
      #pip-fps-current,#pip-status{color:#222}#pip-menu button:hover,#pip-rate-form button:hover{background:#316ac5;color:white}
      #pip-seek-tooltip{background:#ffffe1;color:#111;border-radius:0}
      #pip-menu,#pip-rate-form{bottom:76px;max-height:calc(100% - 78px)}
      @media(max-width:355px){.mpc-default #pip-mute::after{display:none}#pip-rate{width:44px}}
      @media(max-height:165px){#pip-header{height:21px}#pip-controls{padding-block:1px;gap:0}#pip-seek{height:14px}
        .pip-row button,#pip-rate{height:23px}#pip-time{height:18px;font-size:12px}#pip-menu,#pip-rate-form{bottom:54px;max-height:calc(100% - 55px)}}
    `;
  const mpcVideo = `
      body:not([data-auto-hide=true]){display:flex;flex-direction:column}
      body:not([data-auto-hide=true]) :is(#pip-header,#pip-viewport,#pip-controls){position:relative;inset:auto;flex:none}
      body:not([data-auto-hide=true]) #pip-header{order:-1}
      body:not([data-auto-hide=true]) #pip-viewport{flex:1;min-height:0}
      body:not([data-auto-hide=true]) #pip-subtitles{bottom:4px}
    `;
  const videoStyles = { standard: '', winamp: winampVideo, mpc: mpcVideo };
  const create = ({ document: doc, title: titleText, music = false }) => {
    const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
    doc.title = 'Independent PiP';
    const style = doc.createElement('style');
    style.textContent = `
      *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#000;color:#fff;font:13px system-ui;color-scheme:dark}
      body{position:relative;overflow:hidden}[hidden]{display:none!important}
      #pip-viewport{position:absolute;inset:0;background:#000}
      #pip-viewport[data-wait]::after{content:"▶";position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;color:white;background:#16203080;font-size:26px}
      video{display:block;width:100%;height:100%;object-fit:contain;cursor:pointer}
      #pip-header{position:absolute;z-index:2;inset:0 0 auto;display:flex;align-items:center;gap:8px;height:44px;padding:0 10px;background:linear-gradient(#000e,#0009,transparent)}
      #pip-header,#pip-controls{transition:opacity .15s}.pip-ui-hidden #pip-header,.pip-ui-hidden #pip-controls{opacity:0;pointer-events:none}.pip-ui-hidden #pip-subtitles{bottom:12px}
      #pip-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:600}
      #pip-subtitles{position:absolute;bottom:72px;left:5%;right:5%;padding:6px 10px;text-align:center;white-space:pre-line;font-size:16px;line-height:1.35;background:#000b;border-radius:5px;pointer-events:none}
      #pip-controls{position:absolute;z-index:2;inset:auto 0 0;padding:10px 12px 7px;display:grid;gap:5px;background:linear-gradient(transparent,#000c 30%,#000f)}
      .pip-row{display:flex;align-items:center;gap:8px;min-width:0}
      .pip-group{display:flex;align-items:center;gap:4px;flex:1;min-width:0;flex-wrap:wrap}.pip-right{justify-content:flex-end}
      #pip-rate,#pip-time{flex:none}
      button{display:inline-flex;align-items:center;justify-content:center;font:18px/1 'Segoe UI Symbol','Segoe UI Emoji',system-ui,sans-serif;color:inherit;background:transparent;border:0;border-radius:4px;min-width:30px;height:30px;padding:0;cursor:pointer;flex:none}
      button:hover{background:#ffffff24}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #fff;outline-offset:2px}
      #pip-rate{appearance:none;font:16px/30px system-ui;text-align:center;padding:0;color:#fff;background:transparent;border:0;border-radius:4px;width:68px;height:30px;cursor:pointer}#pip-rate option{background:#171717;color:#fff}
      input[type=range]{appearance:none;min-width:0;width:100%;height:14px;background:transparent;cursor:pointer;margin:0;accent-color:#fff}
      input[type=range]::-webkit-slider-runnable-track{height:3px;border-radius:3px;background:#777}
      #pip-seek::-webkit-slider-runnable-track{background:linear-gradient(to right,#fff var(--progress,0%),#777 var(--progress,0%))}
      #pip-seek-tooltip{position:fixed;z-index:5;padding:4px 7px;border:1px solid #666;border-radius:4px;background:#161616f5;font:11px ui-monospace,monospace;white-space:nowrap;pointer-events:none}
      input[type=range]::-webkit-slider-thumb{appearance:none;width:11px;height:11px;border-radius:50%;background:#fff;margin-top:-4px}
      #pip-time{display:flex;align-items:center;justify-content:center;height:30px;font:16px/1 system-ui;font-variant-numeric:tabular-nums;white-space:nowrap;text-align:center}
      #pip-favicon{width:18px;height:18px;object-fit:contain;flex:none}
      #pip-status{color:#ffd1c5;margin:0;font-size:12px;overflow-wrap:anywhere}#pip-status:empty{display:none}
      #pip-menu,#pip-rate-form{position:absolute;z-index:3;right:10px;bottom:66px;width:min(270px,calc(100% - 20px));max-height:calc(100% - 76px);overflow:auto;padding:12px;display:grid;gap:10px;background:#161616f5;border:1px solid #555;border-radius:8px;box-shadow:0 8px 28px #000a}
      #pip-rate-form{grid-template-columns:1fr 60px 30px;align-items:center;gap:8px;margin:0;width:min(340px,calc(100% - 20px))}
      #pip-rate-slider{height:30px}
      #pip-rate-custom{width:100%;min-width:0;font:15px system-ui;color:#fff;background:#252525;border:1px solid #666;border-radius:4px;padding:6px}
      #pip-fps-current{font-variant-numeric:tabular-nums;color:#ddd;font-size:14px}
      #pip-options{font:15px system-ui}
      #pip-volume-control{display:flex;align-items:center;flex:none}
      #pip-volume-popup{position:fixed;z-index:4;display:flex;align-items:center;padding:8px;background:#161616f5;border:1px solid #666;border-radius:6px;box-shadow:0 4px 16px #0008}
      #pip-volume-popup[data-orientation=horizontal]{width:116px;height:32px}
      #pip-volume-popup[data-orientation=vertical]{width:36px;justify-content:center}
      #pip-volume-popup[data-orientation=vertical] #pip-volume{writing-mode:vertical-lr;direction:rtl;width:16px;height:100%}
      #pip-volume-popup[data-orientation=vertical] #pip-volume::-webkit-slider-runnable-track{width:3px;height:100%}
      #pip-volume-popup[data-orientation=vertical] #pip-volume::-webkit-slider-thumb{margin-top:0;margin-left:-4px}
      #pip-volume-popup[data-orientation=horizontal] #pip-volume{width:100%;height:14px}
      @media(max-width:430px){#pip-header{height:38px}#pip-title{font-size:14px}#pip-controls{padding:8px 8px 5px}.pip-row{gap:4px}.pip-group{gap:0}button{min-width:24px;height:28px;font-size:16px}#pip-rate{width:56px;height:28px;font-size:14px;line-height:28px}#pip-time{height:28px;font-size:14px}}
      @media(max-width:330px){.pip-group button{min-width:22px}#pip-time{font-size:13px}}
      @media(max-width:295px){#pip-controls>.pip-row{flex-wrap:wrap}#pip-time{order:-1;flex-basis:100%;height:18px}}
      @media(max-height:210px){
        #pip-menu,#pip-rate-form{bottom:36px;max-height:calc(100% - 38px);padding:5px 9px;gap:3px}
        #pip-fps-current,#pip-options{font-size:13px}
        #pip-options{height:24px;padding:1px 5px}
        #pip-rate-form{bottom:54px;max-height:calc(100% - 56px)}
      }
    `;
    doc.head.append(style);
    const make = (tag, id, text) => {
      const element = doc.createElement(tag);
      if (id) element.id = id;
      if (text) element.textContent = text;
      return element;
    };
    const audioView = music ? globalThis.IndependentPiPMusic.create(doc, make) : null;
    const preview = audioView?.card || make('video', 'pip-video');
    if (!music) Object.assign(preview, { muted: true, playsInline: true, autoplay: true });
    const header = make('header', 'pip-header');
    const title = make('span', 'pip-title', titleText || 'Picture-in-Picture');
    title.title = title.textContent;
    if (music) title.replaceChildren(make('span', '', title.title));
    const favicon = make('img', 'pip-favicon');
    favicon.alt = '';
    favicon.hidden = true;
    favicon.referrerPolicy = 'no-referrer';
    header.append(favicon, title);
    const returnButton = make('button', 'pip-return', '↩');
    const closeButton = make('button', 'pip-close', '✕');
    header.append(returnButton, closeButton);
    const viewport = make('div', 'pip-viewport');
    const subtitles = music ? null : make('div', 'pip-subtitles');
    viewport.append(preview);
    if (subtitles) viewport.append(subtitles);
    const controls = make('section', 'pip-controls');
    const timeline = make('div', 'pip-timeline');
    const seek = make('input', 'pip-seek');
    Object.assign(seek, { type: 'range', min: '0', step: '0.05' });
    const seekTooltip = make('span', 'pip-seek-tooltip');
    seekTooltip.hidden = true;
    seekTooltip.setAttribute('aria-hidden', 'true');
    const timeLabel = make('span', 'pip-time');
    timeline.append(seek, seekTooltip);
    const row = make('div');
    const trackButton = (id, icon) => {
      const button = make('button', `pip-${id}`, icon);
      button.hidden = true;
      return button;
    };
    const previous = trackButton('previous', '⏮');
    const next = trackButton('next', '⏭');
    const back = make('button', 'pip-back', '⏪');
    const play = make('button', 'pip-play', '⏸');
    const forward = make('button', 'pip-forward', '⏩');
    const mute = make('button', 'pip-mute', '🔊');
    const volume = make('input', 'pip-volume');
    Object.assign(volume, { type: 'range', min: '0', max: '1', step: '0.01' });
    const volumeControl = make('div', 'pip-volume-control');
    const volumePopup = make('div', 'pip-volume-popup');
    volumePopup.hidden = true;
    volumePopup.append(volume);
    volumeControl.append(mute, volumePopup);
    mute.setAttribute('aria-controls', volumePopup.id);
    mute.setAttribute('aria-expanded', 'false');
    const rate = make('select', 'pip-rate');
    const custom = make('option');
    custom.value = 'custom';
    let transientRate;
    const selectRate = (currentRate) => {
      if (rate.value === String(currentRate)) return;
      if (![...rate.options].some(option => option.value === String(currentRate))) {
        if (!transientRate) {
          transientRate = make('option');
          rate.append(transientRate);
        }
        transientRate.textContent = `${currentRate}×`;
        transientRate.value = String(currentRate);
      }
      rate.value = String(currentRate);
    };
    const populateRates = (rates, currentRate) => {
      const values = [...new Set([...rates, currentRate])].sort((a, b) => a - b);
      const options = [];
      for (const value of values) {
        const option = make('option', '', `${value === 1.1 ? '1.10' : value}×`);
        option.value = String(value);
        options.push(option);
        if (value === 1) options.push(custom);
      }
      transientRate = undefined;
      rate.replaceChildren(...options);
      rate.value = String(currentRate);
    };
    const status = make('p', 'pip-status');
    status.setAttribute('role', 'status');
    const rateForm = make('form', 'pip-rate-form');
    rateForm.hidden = true;
    const customRate = make('input', 'pip-rate-custom');
    Object.assign(customRate, { type: 'text', inputMode: 'decimal', placeholder: '1.234', size: 6 });
    const applyRateButton = make('button', 'pip-rate-apply', '✓');
    applyRateButton.type = 'submit';
    const rateSlider = make('input', 'pip-rate-slider');
    Object.assign(rateSlider, { type: 'range', min: '0.25', max: '4', step: '0.05' });
    rateForm.append(rateSlider, customRate, applyRateButton);
    const menuToggle = make('button', 'pip-menu-toggle', '⋮');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-controls', 'pip-menu');
    const menu = make('section', 'pip-menu');
    menu.hidden = true;
    const optionsButton = make('button', 'pip-options');
    const fpsCurrent = make('span', 'pip-fps-current');
    if (!music) menu.append(fpsCurrent);
    menu.append(optionsButton);
    const left = make('div');
    left.className = 'pip-group';
    const right = make('div');
    right.className = 'pip-group pip-right';
    const items = { previous, play, back, forward, next, mute: volumeControl, time: timeLabel, rate, menu: menuToggle,
      return: returnButton, close: closeButton };
    let order, windowOrder, theme, themeStyle;
    const same = (ids, other) => ids.every((id, i) => id === other?.[i]);
    const layout = ({ buttonOrder, headerOrder, hiddenButtons, musicTheme, videoTheme }, tracks) => {
      for (const [id, element] of Object.entries(items)) {
        element.hidden = hiddenButtons.includes(id) || tracks[id] === false ||
          (id === 'previous' || id === 'next') && !tracks[id];
      }
      if (!same(headerOrder, windowOrder)) {
        header.replaceChildren(favicon, title, ...headerOrder.map(id => items[id]));
        windowOrder = headerOrder;
      }
      const nextTheme = music ? musicTheme : videoTheme;
      const changed = theme !== nextTheme;
      if (changed) {
        theme = nextTheme;
        const retro = theme !== 'standard';
        if (!themeStyle && (music || retro)) {
          themeStyle = doc.createElement('style');
          doc.head.append(themeStyle);
        }
        if (themeStyle) {
          const styles = music ? audioView.styles : videoStyles;
          themeStyle.textContent = (theme === 'winamp' ? winamp : '') + styles[theme] + (theme === 'mpc' ? mpc : '');
        }
        back.textContent = music || retro ? '10' : '⏪';
        forward.textContent = music || retro ? '10' : '⏩';
      }
      if (!changed && same(buttonOrder, order)) return;
      order = buttonOrder;
      const defaultOrder = same(order, globalThis.IndependentPiPSettings.defaults.buttonOrder);
      const classic = defaultOrder && theme === 'mpc';
      row.className = classic ? 'pip-row mpc-default' : 'pip-row';
      if (music) {
        timeline.replaceChildren(seek, seekTooltip);
        row.insertBefore(timeLabel, right);
      }
      if (classic || (music && defaultOrder && theme === 'winamp')) {
        if (!classic) audioView.info.append(timeLabel);
        left.replaceChildren(previous, play, back, forward, next);
        right.replaceChildren(volumeControl, rate, menuToggle);
      } else if (music && defaultOrder) {
        viewport.append(play);
        timeline.replaceChildren(previous, back, seek, seekTooltip, forward, next);
        left.replaceChildren(volumeControl);
        right.replaceChildren(rate, menuToggle);
      } else {
        const middle = order.indexOf('time');
        left.replaceChildren(...order.slice(0, middle).map(id => items[id]));
        right.replaceChildren(...order.slice(middle + 1).map(id => items[id]));
      }
    };
    row.append(left, timeLabel, right);
    controls.append(timeline, row, status);
    doc.body.append(viewport, header, controls, menu, rateForm);
    preview.tabIndex = 0;
    const describe = (button, key) => {
      button.title = i18n.getMessage(key);
      button.setAttribute('aria-label', button.title);
    };
    let paused = false, muted = false;
    const localizePlay = () => {
      describe(play, paused ? 'play' : 'pause');
      timeLabel.dataset.state = i18n.getMessage(paused ? 'paused' : 'playing');
    };
    const updatePlayback = (isPaused, isMuted) => {
      if (paused !== isPaused) {
        paused = isPaused;
        play.textContent = paused ? '▶' : '⏸';
        localizePlay();
      }
      if (muted !== isMuted) {
        muted = isMuted;
        mute.textContent = muted ? '🔇' : '🔊';
        mute.setAttribute('aria-pressed', String(muted));
        describe(mute, muted ? 'unmute' : 'mute');
      }
    };
    mute.setAttribute('aria-pressed', 'false');
    const localize = () => {
      doc.documentElement.lang = i18n.getMessage('language');
      describe(returnButton, 'returnToTab');
      describe(closeButton, 'closeWindow');
      describe(previous, 'previousTrack');
      describe(next, 'nextTrack');
      describe(back, 'skipBack');
      describe(forward, 'skipForward');
      localizePlay();
      describe(mute, muted ? 'unmute' : 'mute');
      describe(applyRateButton, 'applyExactSpeed');
      describe(menuToggle, 'pipMenu');
      describe(optionsButton, 'openExtensionSettings');
      preview.setAttribute('aria-label', i18n.getMessage('previewLabel'));
      seek.setAttribute('aria-label', i18n.getMessage('videoPosition'));
      volume.setAttribute('aria-label', i18n.getMessage('volume'));
      rate.setAttribute('aria-label', i18n.getMessage('playbackSpeed'));
      rateSlider.setAttribute('aria-label', i18n.getMessage('playbackSpeed'));
      rateSlider.title = i18n.getMessage('speedSliderHint');
      customRate.setAttribute('aria-label', i18n.getMessage('exactSpeedLabel'));
      customRate.title = i18n.getMessage('exactSpeedHint');
      custom.textContent = i18n.getMessage('customSpeed');
      menu.setAttribute('aria-label', i18n.getMessage('moreVideoSettings'));
      optionsButton.textContent = i18n.getMessage('pipSettings');
    };
    localize();
    return { preview, favicon, returnButton, closeButton, subtitles, seek, seekTooltip, timeLabel, localize, updatePlayback,
      previousTrack: previous, nextTrack: next, layout, updateMusic: audioView?.update, viewport,
      back, play, forward, mute, volume, volumeControl, volumePopup, rate, status,
      rateForm, rateSlider, customRate, applyRateButton, menuToggle, menu, fpsCurrent, optionsButton, populateRates, selectRate };
  };
  globalThis.IndependentPiPView = Object.freeze({ create });
})();
