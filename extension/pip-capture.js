// Video-only mirror and ownership for a single source element.
(() => {
  'use strict';
  const discardTrack = event => event.currentTarget.removeTrack(event.track);
  const retireOwnedStream = (stream, owned = stream.getTracks()) => {
    // Later metadata changes can add borrowed tracks to this URL capture.
    // Drop them from our stream, but never stop an unknown track.
    stream.addEventListener('addtrack', discardTrack);
    for (const track of stream.getTracks()) stream.removeTrack(track);
    for (const track of owned) track.stop();
  };
  const open = source => {
    // Blink captureStream() shares the actual components of a MediaStream-backed
    // element. Mirror its tracks without capturing (or ever stopping) them.
    const upstream = source.srcObject;
    const borrowed = typeof upstream?.getVideoTracks === 'function';
    let stream = borrowed ? upstream : source.captureStream();
    let owned = borrowed ? undefined : new Set(stream.getTracks());
    const url = source.currentSrc;
    let preview;
    let mirror;
    let frame;
    let disposed = false;

    const sync = () => {
      const tracks = stream.getVideoTracks();
      if (mirror && tracks.length === mirror.length && tracks.every((track, i) => mirror[i] === track)) return;
      mirror = tracks;
      preview.srcObject = new MediaStream(tracks);
      // A stream that went inactive at end of playback may need another play().
      if (tracks.length) preview.play().catch(() => {});
    };
    const resumeCapture = () => {
      if (source.srcObject !== upstream || source.currentSrc !== url) return;
      // Register after Blink's listener so recreated URL tracks are already present.
      if (!stream.getVideoTracks().some(track => track.readyState === 'live')) {
        let next;
        try { next = source.captureStream(); }
        catch { return; }
        replace(next);
      } else {
        for (const track of owned) if (track.readyState === 'ended') owned.delete(track);
        for (const track of stream.getTracks()) owned.add(track);
        sync();
      }
    };
    const listen = () => {
      stream.addEventListener('addtrack', sync);
      stream.addEventListener('removetrack', sync);
    };
    const retire = () => {
      stream.removeEventListener('addtrack', sync);
      stream.removeEventListener('removetrack', sync);
      if (!borrowed) retireOwnedStream(stream, owned);
    };
    const replace = next => {
      retire();
      source.removeEventListener('play', resumeCapture);
      stream = next;
      owned = new Set(stream.getTracks());
      source.addEventListener('play', resumeCapture);
      listen();
      sync();
    };
    const rate = value => value.getVideoTracks()[0]?.getCapabilities().frameRate?.max;
    const attach = target => {
      preview = target;
      listen();
      if (!borrowed) source.addEventListener('play', resumeCapture);
      mirror = stream.getVideoTracks();
      preview.srcObject = new MediaStream(mirror);
      return preview.play().then(() => {
        // Refresh the initial Blink 30 FPS default once metadata has settled.
        if (disposed || borrowed || rate(stream) !== 30) return;
        frame = source.requestVideoFrameCallback(() => {
          frame = undefined;
          if (disposed || source.srcObject !== upstream || source.currentSrc !== url) return;
          let next;
          try { next = source.captureStream(); }
          catch { return; }
          const nextRate = rate(next);
          if (!nextRate || nextRate === 30) {
            retireOwnedStream(next);
            return;
          }
          replace(next);
        });
      });
    };
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      if (frame !== undefined) source.cancelVideoFrameCallback(frame);
      if (!borrowed) source.removeEventListener('play', resumeCapture);
      retire();
      if (preview) preview.srcObject = null;
    };
    return { hasVideo: () => stream.getVideoTracks().length > 0, attach, dispose };
  };
  globalThis.IndependentPiPCapture = Object.freeze({ open });
})();
