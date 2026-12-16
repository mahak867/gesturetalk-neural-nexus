// Browsers pause a <video> that is not in the page (HTML spec: removing a media element from
// the document pauses it). The camera's video must keep playing while no preview is shown,
// or hand, face and eye tracking stop as soon as the glove sheet closes. So the video that
// MediaPipe reads lives in a tiny invisible holder for as long as the camera runs, and the
// preview shows the same camera stream in its own <video>.

const HOLDER_ID = 'gt-camera-holder';

function holder(doc: Document): HTMLElement {
  let el = doc.getElementById(HOLDER_ID);
  if (!el) {
    el = doc.createElement('div');
    el.id = HOLDER_ID;
    el.setAttribute('aria-hidden', 'true');
    // In the viewport (so nothing treats it as off-screen) but invisible and untouchable.
    el.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1';
    doc.body.appendChild(el);
  }
  return el;
}

/** Keep the camera video in the page so it never pauses while the camera runs. */
export function keepInPage(video: HTMLVideoElement, doc: Document = document): void {
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:2px;height:2px';
  holder(doc).appendChild(video);
}

/** Take the camera video out of the page when the camera stops. */
export function releaseVideo(video: HTMLVideoElement | null): void {
  video?.remove();
}
