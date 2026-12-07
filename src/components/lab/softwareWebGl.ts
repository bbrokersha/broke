/**
 * True when WebGL is drawn by the CPU (no hardware acceleration:
 * SwiftShader, llvmpipe, Microsoft Basic Render). Such a browser manages a
 * few frames a second on the page-wide home canvas, so the home stage keeps
 * a stage-sized canvas and skips its light show there.
 */
export const softwareWebGl = (() => {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(
      info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "",
    );
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
})();
