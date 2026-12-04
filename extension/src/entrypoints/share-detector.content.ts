/**
 * Runs in the page's MAIN world (where Meet / Zoom web / Teams call the API) and wraps
 * `getDisplayMedia` to detect browser screen-sharing. Only posts a boolean — never touches the stream.
 * Limitation: native apps (Zoom desktop, OBS) capture outside the browser and can't be detected.
 */
export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  allFrames: true,
  world: 'MAIN',

  main() {
    const md = globalThis.MediaDevices?.prototype;
    const original = md?.getDisplayMedia;
    if (!md || !original) return;

    const live = new Set<MediaStreamTrack>();
    const post = () => window.postMessage({ __veil: 'sharing', sharing: live.size > 0 }, location.origin === 'null' ? '*' : location.origin);

    md.getDisplayMedia = async function (this: MediaDevices, ...args: Parameters<MediaDevices['getDisplayMedia']>) {
      const stream = await original.apply(this, args);
      for (const track of stream.getVideoTracks()) {
        live.add(track);
        const end = () => {
          if (live.delete(track)) post();
        };
        track.addEventListener('ended', end);
        // Apps usually stop via track.stop(), which does NOT fire 'ended' — wrap it.
        const stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          end();
        };
      }
      post();
      return stream;
    };
    window.addEventListener('pagehide', () => {
      live.clear();
      post();
    });
  },
});
