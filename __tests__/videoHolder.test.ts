import { describe, expect, it } from 'vitest';
import { keepInPage, releaseVideo } from '../app/lib/videoHolder';

describe('camera video holder', () => {
  it('keeps the camera video in the page (a detached video is paused by the browser)', () => {
    const v = document.createElement('video');
    keepInPage(v);
    expect(v.isConnected).toBe(true);
    expect(v.muted).toBe(true);
    expect(v.closest('[aria-hidden="true"]')).not.toBeNull();
    // Still in the page after a preview elsewhere opens and closes.
    const preview = document.createElement('div');
    document.body.appendChild(preview);
    preview.remove();
    expect(v.isConnected).toBe(true);
  });
  it('reuses one holder and removes the video when the camera stops', () => {
    const a = document.createElement('video');
    const b = document.createElement('video');
    keepInPage(a);
    keepInPage(b);
    expect(a.parentElement).toBe(b.parentElement);
    releaseVideo(a);
    expect(a.isConnected).toBe(false);
    expect(b.isConnected).toBe(true);
    releaseVideo(null);
  });
});
