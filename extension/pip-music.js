// The source page keeps the only decoder and audio output. This card is just a remote.
(() => {
  'use strict';
  const cardLayout = `
      body{display:flex;flex-direction:column;background:#292b2e;color:#f5f6f7;--inset:clamp(10px,4vw,20px)}
      #pip-header,#pip-viewport,#pip-controls{position:relative;inset:auto;background:none;padding-inline:var(--inset)}
      #pip-header{order:-1;height:34px;flex:none;color:#ccd1d9}#pip-title{font:13px system-ui}
      #pip-viewport{display:flex;align-items:center;gap:14px;min-height:0;flex:1;padding-block:4px}
      #pip-music{display:flex;align-items:center;gap:14px;min-width:0;height:100%;flex:1;cursor:pointer;user-select:none}
      #pip-cover{flex:none;height:100%;max-height:min(100px,24vw);aspect-ratio:1;display:grid;place-items:center;overflow:hidden;border-radius:9px;background:linear-gradient(135deg,#405670,#143659);color:#ccdef4;font-size:30px}
      #pip-artwork{width:100%;height:100%;object-fit:cover;pointer-events:none;min-width:0;min-height:0}
      #pip-info{min-width:0;display:grid;gap:5px}#pip-info>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #pip-track-title{font-size:clamp(15px,4vw,19px)}#pip-artist{font-size:15px;color:#cbd1d9}
      #pip-controls{flex:none;padding-block:6px;gap:2px;grid-template-columns:minmax(0,1fr)}#pip-timeline{display:flex;align-items:center;gap:6px}
      @media(max-height:115px){#pip-header{display:none}}
    `;
  const standard = cardLayout + `
      #pip-viewport>#pip-play{background:#005885;border-radius:50%;width:clamp(38px,12vw,60px);height:auto;aspect-ratio:1;font-size:23px}
      #pip-viewport>#pip-play:hover{background:#0873a5}
      .pip-group{flex:1 1 auto}.pip-row{justify-content:space-between}
      #pip-seek:disabled{opacity:.42;cursor:default}
      #pip-time,#pip-rate{font-size:13px;color:#d4d8df}#pip-seek::-webkit-slider-runnable-track{background:linear-gradient(to right,#add6ff var(--progress,0%),#55595e var(--progress,0%))}
      #pip-seek::-webkit-slider-thumb{background:#add6ff}#pip-timeline button{color:#e1e6eb}
      :is(#pip-back,#pip-forward){position:relative;font:600 10px system-ui;padding-top:3px}
      :is(#pip-back,#pip-forward)::before{content:'';position:absolute;width:18px;height:18px;border:1.5px solid;border-top-color:transparent;border-radius:50%;transform:translateY(-1px) rotate(34deg)}
      #pip-forward::before{transform:translateY(-1px) scaleX(-1) rotate(34deg)}
      :is(#pip-back,#pip-forward)::after{content:'';position:absolute;top:calc(50% - 12px);border:4px solid transparent;border-right-color:currentColor;transform:translateX(-4px)}
      #pip-forward::after{transform:translateX(4px) scaleX(-1)}
      @media(max-height:165px){#pip-header{height:27px}#pip-controls{padding-block:2px;gap:0}#pip-viewport{padding-block:0}#pip-info{gap:0}#pip-artist{font-size:12px}#pip-track-title{font-size:14px}}
      @media(max-height:135px){#pip-header{height:23px}#pip-header button{height:21px}#pip-controls button,#pip-time,#pip-rate{height:25px}#pip-viewport{gap:8px}#pip-music{gap:8px}}
    `;
  const mpc = cardLayout + `
      #pip-viewport{background:#101010;box-shadow:inset 0 0 0 1px #000;padding:6px 10px}
      #pip-cover{border-radius:0;background:#26344a;color:#cbe1ff;font-size:clamp(14px,14vh,32px)}
      #pip-info{gap:2px;font-family:Tahoma,sans-serif}
      #pip-track-title{font-size:clamp(14px,4vw,18px)}
      #pip-artist{font-size:13px;color:#b1cef0}
      @media(max-height:135px){#pip-artist{display:none}#pip-viewport{padding-block:2px}}
    `;
  const winamp = `
      body{display:flex;flex-direction:column;padding:4px;background:var(--case);box-shadow:var(--bevel)}
      #pip-header,#pip-viewport,#pip-controls{position:relative;inset:auto;background:none;padding-inline:var(--inset)}
      #pip-header{order:-1;flex:none}
      #pip-title{display:flex;align-items:center;gap:8px;flex:1 1 auto}
      #pip-title>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60vw}
      #pip-viewport{display:flex;min-height:0;flex:1;padding-block:3px}
      #pip-music{display:flex;align-items:center;gap:clamp(8px,3vw,16px);min-width:0;width:100%;padding:clamp(5px,4vh,10px);cursor:pointer;user-select:none;
        background:repeating-linear-gradient(#0b100e 0 2px,#101813 2px 3px);border:2px solid;border-color:#10121c var(--light) var(--light) #10121c;box-shadow:inset 0 0 8px #000}
      #pip-cover{flex:none;height:100%;max-height:min(110px,21vw);aspect-ratio:1;display:grid;place-items:center;overflow:hidden;
        background:repeating-linear-gradient(90deg,#17211d 0 2px,#0b100e 2px 4px);color:var(--glow);font-size:clamp(18px,12vh,36px);border:1px solid #39493b}
      #pip-artwork{width:100%;height:100%;object-fit:cover;pointer-events:none;min-width:0;min-height:0}
      #pip-info{min-width:0;flex:1;display:grid;grid-template-columns:minmax(0,1fr);gap:clamp(2px,2vh,7px);
        font:600 clamp(14px,4vw,20px)/1.1 Consolas,monospace;color:var(--glow);text-shadow:0 0 6px #81ff6033}
      #pip-info>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #pip-artist{font-size:.84em;color:#8ab58c}
      #pip-time{height:auto;justify-content:flex-start;gap:10px}
      #pip-info #pip-time{font-size:clamp(15px,4vw,21px)}
      #pip-info #pip-time[data-volume]::before{content:"";order:1;flex:1;height:10px;background:
        linear-gradient(to right,transparent var(--volume),#28352a var(--volume)),linear-gradient(90deg,#76ed61 55%,#ffbc49 78%,#ef6742);
        mask:repeating-linear-gradient(90deg,black 0 4px,transparent 4px 6px)}
      #pip-info #pip-time[data-volume]::after{content:attr(data-volume);order:2;color:var(--glow);font-size:.85em}
      #pip-controls{flex:none;padding-block:3px 6px;gap:5px}
      @media(max-height:165px){#pip-header{height:22px}#pip-controls{padding-block:0 3px;gap:2px}#pip-viewport{padding-block:1px}#pip-music{padding:4px}#pip-info{gap:1px;font-size:14px}#pip-info #pip-time{font-size:14px}#pip-seek{height:14px}}
      @media(max-height:132px){#pip-header{height:18px}#pip-info,#pip-info #pip-time{font-size:13px}#pip-music{padding:2px}#pip-controls{padding:0 var(--inset);gap:0}}
      @media(max-height:117px){#pip-artist{display:none}}
      @media(max-height:100px){#pip-header{display:none}}
    `;
  const styles = Object.freeze({ standard, winamp, mpc });
  const create = (doc, make) => {
    const card = make('div', 'pip-music');
    const cover = make('div', 'pip-cover');
    const note = make('span', '', '♫');
    note.setAttribute('aria-hidden', 'true');
    const image = make('img', 'pip-artwork');
    image.alt = '';
    image.hidden = true;
    image.referrerPolicy = 'no-referrer';
    image.onload = () => {
      if (!artwork) return;
      image.hidden = false;
      note.hidden = true;
    };
    image.onerror = () => { image.hidden = true; note.hidden = false; };
    cover.append(note, image);
    const info = make('div', 'pip-info');
    const title = make('strong', 'pip-track-title');
    const artist = make('span', 'pip-artist');
    info.append(title, artist);
    card.append(cover, info);
    let artwork;
    const update = (source, metadata = source.ownerDocument.defaultView.navigator.mediaSession?.metadata, loadArtwork = false) => {
      const page = source.ownerDocument;
      const name = metadata?.title || source.getAttribute('aria-label') || source.title || page.title;
      const byline = metadata?.artist || metadata?.album || (name !== page.title ? page.title : '');
      if (title.textContent !== name) title.title = title.textContent = name;
      if (artist.textContent !== byline) artist.title = artist.textContent = byline;
      const url = loadArtwork === true
        ? metadata?.artwork?.find(item => globalThis.IndependentPiPSettings.allowedImage(item.src))?.src
        : undefined;
      if (url !== artwork) {
        artwork = url;
        image.hidden = true;
        note.hidden = false;
        if (url) image.src = url;
        else image.removeAttribute('src');
      }
    };
    return { card, info, update, styles };
  };
  globalThis.IndependentPiPMusic = Object.freeze({ create });
})();
