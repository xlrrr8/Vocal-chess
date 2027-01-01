// Synchronous pre-flight WebGL compatibility detection.
// Prevents mounting broken R3F <Canvas> contexts in browsers without WebGL
// and gives users a clear, calm explanation when automatically falling back to 2D.

export interface WebGLSupportInfo {
  supported: boolean;
  version: "webgl2" | "webgl1" | "none";
  renderer: string;
  isSoftware: boolean;
  reason?: string;
}

let cachedSupport: WebGLSupportInfo | null = null;

export function detectWebGLSupport(forceRefresh = false): WebGLSupportInfo {
  if (cachedSupport && !forceRefresh) return cachedSupport;
  if (typeof document === "undefined") {
    return {
      supported: false,
      version: "none",
      renderer: "",
      isSoftware: false,
      reason: "Browser environment unavailable.",
    };
  }

  try {
    const canvas = document.createElement("canvas");
    const gl2 = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) as WebGL2RenderingContext | null;
    const gl1 =
      gl2 ||
      (canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false }) as WebGLRenderingContext | null) ||
      (canvas.getContext("experimental-webgl", { failIfMajorPerformanceCaveat: false }) as WebGLRenderingContext | null);

    if (!gl1) {
      cachedSupport = {
        supported: false,
        version: "none",
        renderer: "",
        isSoftware: false,
        reason: "WebGL graphics acceleration is disabled or unsupported in this browser.",
      };
      return cachedSupport;
    }

    let renderer = "";
    try {
      const dbg = gl1.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        renderer = String(gl1.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
      }
    } catch {
      renderer = "";
    }

    const isSoftware = /swiftshader|llvmpipe|software|microsoft basic render/i.test(renderer);

    // Cleanly release probe context so we don't consume browser WebGL slots.
    try {
      gl1.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {}

    cachedSupport = {
      supported: true,
      version: gl2 ? "webgl2" : "webgl1",
      renderer,
      isSoftware,
    };
    return cachedSupport;
  } catch (err) {
    cachedSupport = {
      supported: false,
      version: "none",
      renderer: "",
      isSoftware: false,
      reason: (err as Error)?.message || "Unable to initialize WebGL context.",
    };
    return cachedSupport;
  }
}
