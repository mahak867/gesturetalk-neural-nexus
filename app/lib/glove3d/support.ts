// Whether to show the 3D glove or the 2D sensor bars.

export type HandViewChoice = '2d' | '3d';
export const VIEW_KEY = 'gt.handView';

export interface GpuInfo {
  webgl2: boolean;
  /** A CPU rasteriser (SwiftShader, llvmpipe…): WebGL works but far too slowly for 3D. */
  software: boolean;
  renderer: string;
}

/** Probe WebGL2 on a throwaway canvas without logging errors. */
export function probeGpu(): GpuInfo {
  const none: GpuInfo = { webgl2: false, software: false, renderer: '' };
  if (typeof document === 'undefined') return none;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl) return none;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl2: true, software: isSoftwareRenderer(renderer), renderer };
  } catch {
    return none;
  }
}

export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
}

/**
 * The view to start with. An explicit choice wins (if 3D can run at all); otherwise 3D only
 * on a real GPU and when the person has not asked the system for reduced motion.
 */
export function initialView(gpu: GpuInfo, reducedMotion: boolean, saved: HandViewChoice | null): HandViewChoice {
  if (!gpu.webgl2) return '2d';
  if (saved) return saved;
  if (reducedMotion || gpu.software) return '2d';
  return '3d';
}

export const isViewChoice = (v: unknown): v is HandViewChoice => v === '2d' || v === '3d';

/** Height of the 3D view (Tailwind classes), shared by the canvas and its loading placeholder. */
export const GLOVE_VIEW_HEIGHT = 'h-[clamp(210px,58vw,320px)]';
