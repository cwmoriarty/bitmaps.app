import type { DisplayMode } from '../types/map';

const VS_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
}
`;

const FS_SRC = `
precision mediump float;
uniform sampler2D u_map;
uniform sampler2D u_lut;
uniform vec2 u_size;
uniform float u_mode;       // 0=passthrough, 1=lut, 2=xyvector, 3=mac1bit, 4=zxclash
uniform float u_tickStep;   // 0=off, else pixel spacing for subtle grid ticks
uniform vec3 u_tickColor;
uniform float u_scanlines;  // 0=off, 1=CRT scanlines
uniform float u_beamY;      // <0 off, else pixel row for 1px raster cursor
uniform vec3 u_beamColor;
varying vec2 v_uv;

vec3 sampleLut(vec3 rgb) {
  float r5 = floor(clamp(rgb.r, 0.0, 1.0) * 31.0 + 0.5);
  float g5 = floor(clamp(rgb.g, 0.0, 1.0) * 31.0 + 0.5);
  float b5 = floor(clamp(rgb.b, 0.0, 1.0) * 31.0 + 0.5);
  float col = g5 * 32.0 + b5;
  return texture2D(u_lut, vec2((col + 0.5) / 1024.0, (r5 + 0.5) / 32.0)).rgb;
}

float bayer4(vec2 p) {
  vec2 c = mod(floor(p), 4.0);
  float x = c.x;
  float y = c.y;
  float idx = 0.0;
  if (y < 0.5) {
    idx = x < 0.5 ? 0.0 : x < 1.5 ? 8.0 : x < 2.5 ? 2.0 : 10.0;
  } else if (y < 1.5) {
    idx = x < 0.5 ? 12.0 : x < 1.5 ? 4.0 : x < 2.5 ? 14.0 : 6.0;
  } else if (y < 2.5) {
    idx = x < 0.5 ? 3.0 : x < 1.5 ? 11.0 : x < 2.5 ? 1.0 : 9.0;
  } else {
    idx = x < 0.5 ? 15.0 : x < 1.5 ? 7.0 : x < 2.5 ? 13.0 : 5.0;
  }
  return (idx + 0.5) / 16.0;
}

void main() {
  vec2 px = floor(v_uv * u_size);
  vec2 snappedUv = (px + 0.5) / u_size;
  vec3 src = texture2D(u_map, snappedUv).rgb;
  vec3 outCol = src;

  if (u_mode > 0.5 && u_mode < 1.5) {
    outCol = sampleLut(src);
  } else if (u_mode > 1.5 && u_mode < 2.5) {
    // XY Vector CRT phosphor bloom (5-tap glow around bright vector strokes)
    vec3 center = sampleLut(src);
    vec2 stepUv = 1.0 / u_size;
    vec3 n1 = sampleLut(texture2D(u_map, snappedUv + vec2(stepUv.x, 0.0)).rgb);
    vec3 n2 = sampleLut(texture2D(u_map, snappedUv - vec2(stepUv.x, 0.0)).rgb);
    vec3 n3 = sampleLut(texture2D(u_map, snappedUv + vec2(0.0, stepUv.y)).rgb);
    vec3 n4 = sampleLut(texture2D(u_map, snappedUv - vec2(0.0, stepUv.y)).rgb);
    float halo = max(max(n1.g, n2.g), max(n3.g, n4.g));
    outCol = max(center, vec3(0.04, 0.36, 0.28) * halo);
  } else if (u_mode > 2.5 && u_mode < 3.5) {
    // Macintosh Plus 1-bit ordered Bayer monochrome bitmap
    float luma = dot(src, vec3(0.299, 0.587, 0.114));
    float bit = step(bayer4(px), luma);
    outCol = vec3(bit);
  } else if (u_mode > 3.5) {
    // ZX Spectrum 8x8 attribute block quantization using the Spectrum LUT
    vec2 cellOrigin = floor(px / 8.0) * 8.0 + 4.0;
    vec3 cellAvg = texture2D(u_map, clamp(cellOrigin / u_size, 0.001, 0.999)).rgb;
    vec3 paper = sampleLut(cellAvg);
    vec3 ink = sampleLut(src);
    float diff = length(src - cellAvg);
    outCol = diff > 0.14 ? ink : paper;
  }

  // Subtle retro registration grid ticks
  if (u_tickStep > 0.5 && px.x >= u_tickStep && px.y >= u_tickStep) {
    if (mod(px.x, u_tickStep) < 1.0 && mod(px.y, u_tickStep) < 1.0) {
      outCol = u_tickColor;
    }
  }

  // Optional CRT scanline phosphor mask
  if (u_scanlines > 0.5) {
    float lineMask = mod(px.y, 2.0) < 1.0 ? 1.0 : 0.78;
    outCol *= lineMask;
  }

  // 1px CRT raster sweep cursor during stepped redraw
  if (u_beamY >= 0.0 && abs(px.y - u_beamY) < 0.6) {
    outCol = u_beamColor;
  }

  gl_FragColor = vec4(outCol, 1.0);
}
`;

export interface RetroGpuPipeline {
  render: (
    srcCanvas: HTMLCanvasElement,
    cols: number,
    rows: number,
    displayMode: DisplayMode,
    lut: Uint32Array | null,
    opts: {
      tickStep: number;
      tickRgb: [number, number, number];
      scanlines: boolean;
      beamY: number;
      beamRgb: [number, number, number];
      clipY0?: number;
      clipY1?: number;
      /** Skip redundant texSubImage2D across multi-band CRT scan sweeps of the same frame */
      uploadSource?: boolean;
    }
  ) => void;
  dispose: () => void;
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/**
 * Creates a GPU-accelerated WebGL post-processor for retro display quantization,
 * eliminating per-frame CPU getImageData/putImageData stalls (50x–200x faster).
 */
export function createRetroGpuPipeline(canvas: HTMLCanvasElement): RetroGpuPipeline | null {
  const gl =
    canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
    }) ||
    (canvas.getContext('experimental-webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
    }) as WebGLRenderingContext | null);

  if (!gl) return null;

  let contextLost = false;
  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  let prog: WebGLProgram | null = null;
  let quadBuf: WebGLBuffer | null = null;
  let mapTex: WebGLTexture | null = null;
  let lutTex: WebGLTexture | null = null;
  let aPos = -1;
  let uMap: WebGLUniformLocation | null = null;
  let uLut: WebGLUniformLocation | null = null;
  let uSize: WebGLUniformLocation | null = null;
  let uMode: WebGLUniformLocation | null = null;
  let uTickStep: WebGLUniformLocation | null = null;
  let uTickColor: WebGLUniformLocation | null = null;
  let uScanlines: WebGLUniformLocation | null = null;
  let uBeamY: WebGLUniformLocation | null = null;
  let uBeamColor: WebGLUniformLocation | null = null;
  let uploadedLutRef: Uint32Array | null = null;
  let lastSrcW = 0;
  let lastSrcH = 0;

  const initResources = (): boolean => {
    vs = compile(gl, gl.VERTEX_SHADER, VS_SRC);
    fs = compile(gl, gl.FRAGMENT_SHADER, FS_SRC);
    if (!vs || !fs) return false;

    prog = gl.createProgram();
    if (!prog) return false;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      prog = null;
      return false;
    }

    quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    aPos = gl.getAttribLocation(prog, 'a_pos');
    uMap = gl.getUniformLocation(prog, 'u_map');
    uLut = gl.getUniformLocation(prog, 'u_lut');
    uSize = gl.getUniformLocation(prog, 'u_size');
    uMode = gl.getUniformLocation(prog, 'u_mode');
    uTickStep = gl.getUniformLocation(prog, 'u_tickStep');
    uTickColor = gl.getUniformLocation(prog, 'u_tickColor');
    uScanlines = gl.getUniformLocation(prog, 'u_scanlines');
    uBeamY = gl.getUniformLocation(prog, 'u_beamY');
    uBeamColor = gl.getUniformLocation(prog, 'u_beamColor');

    mapTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, mapTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    lutTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

    uploadedLutRef = null;
    lastSrcW = 0;
    lastSrcH = 0;
    return true;
  };

  if (!initResources()) return null;

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = !initResources();
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  return {
    render(srcCanvas, cols, rows, displayMode, lut, opts) {
      if (contextLost || gl.isContextLost() || !prog || !quadBuf || !mapTex || !lutTex) return;
      if (canvas.width !== cols || canvas.height !== rows) {
        canvas.width = cols;
        canvas.height = rows;
      }

      gl.viewport(0, 0, cols, rows);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      // Upload MapLibre WebGL canvas directly GPU -> GPU (skip redundant uploads during multi-band scan sweeps)
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, mapTex);
      if (opts.uploadSource !== false || lastSrcW === 0 || srcCanvas.width !== lastSrcW || srcCanvas.height !== lastSrcH) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        if (srcCanvas.width !== lastSrcW || srcCanvas.height !== lastSrcH) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
          lastSrcW = srcCanvas.width;
          lastSrcH = srcCanvas.height;
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
        }
      }
      gl.uniform1i(uMap, 0);

      // Upload 1024x32 RGB555 LUT only when adapter LUT changes
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, lutTex);
      if (lut && lut !== uploadedLutRef) {
        const bytes = new Uint8Array(lut.buffer, lut.byteOffset, lut.byteLength);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 32, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        uploadedLutRef = lut;
      }
      gl.uniform1i(uLut, 1);

      const modeId =
        displayMode === 'mac1bit'
          ? 3
          : displayMode === 'zxclash'
            ? 4
            : displayMode === 'xyvector' && lut
              ? 2
              : lut
                ? 1
                : 0;

      gl.uniform2f(uSize, cols, rows);
      gl.uniform1f(uMode, modeId);
      gl.uniform1f(uTickStep, opts.tickStep);
      gl.uniform3f(uTickColor, opts.tickRgb[0] / 255, opts.tickRgb[1] / 255, opts.tickRgb[2] / 255);
      gl.uniform1f(uScanlines, opts.scanlines ? 1 : 0);
      gl.uniform1f(uBeamY, opts.beamY);
      gl.uniform3f(uBeamColor, opts.beamRgb[0] / 255, opts.beamRgb[1] / 255, opts.beamRgb[2] / 255);

      if (opts.clipY0 !== undefined && opts.clipY1 !== undefined) {
        const y0 = Math.max(0, Math.min(rows, opts.clipY0));
        const y1 = Math.max(y0, Math.min(rows, opts.clipY1));
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, rows - y1, cols, y1 - y0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.disable(gl.SCISSOR_TEST);
      } else {
        gl.disable(gl.SCISSOR_TEST);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      if (!gl.isContextLost()) {
        if (mapTex) gl.deleteTexture(mapTex);
        if (lutTex) gl.deleteTexture(lutTex);
        if (quadBuf) gl.deleteBuffer(quadBuf);
        if (prog) gl.deleteProgram(prog);
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
