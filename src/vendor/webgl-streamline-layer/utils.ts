import type { FrameState } from 'ol/Map';
import { getWidth, getHeight } from 'ol/extent';
import type WebGLStreamlineLayer from './WebglStreamlineLayer';

export const createSetup = (id: string, role: string, className: string): [HTMLDivElement, HTMLCanvasElement, WebGL2RenderingContext] => {
  // create a div element to contain the canvas
  const div = document.createElement('div');
  div.style.setProperty('width', '100%');
  div.style.setProperty('height', '100%');
  div.style.setProperty('position', 'absolute');

  // create a canvas element
  const canvas = document.createElement('canvas');
  canvas.className = className;
  canvas.id = id;
  canvas.role = role;
  canvas.style.setProperty('position', 'absolute');
  canvas.style.setProperty('width', '100%');
  canvas.style.setProperty('height', '100%');

  div.appendChild(canvas);

  // get the WebGL context
  const gl = canvas.getContext('webgl2', {
    premultipliedAlpha: false  // Ask for non-premultiplied alpha
  });
  if (!gl) {
    throw new Error('Failed to get WebGL context');
  }

  return [div, canvas, gl];
};

export const createShader = (gl: WebGLRenderingContext, type: number, source: string): WebGLShader => {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to create shader');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  const success = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
  if (!success) {
    console.warn(success, gl.getShaderInfoLog(shader));
    throw new Error('Failed to compile shader');
  }
  return shader;
};

export const createProgram = (gl: WebGLRenderingContext, vertexShader: WebGLShader, fragmentShader: WebGLShader): WebGLProgram => {
  // Create and link the shader program
  const program = gl.createProgram();
  if (!program) {
    throw new Error('Failed to create program');
  }
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  return program;
};

export const screenwiseCanvas  = (glCanvas: HTMLCanvasElement, frameState: FrameState) => {
  const isCanvasElement = (canvas: HTMLCanvasElement | OffscreenCanvas) =>  canvas instanceof HTMLCanvasElement;

  // set the canvas size to match the viewport size
  const canvas = glCanvas;
  const pixelRatio = frameState.pixelRatio;
  // const width = Math.round(frameState.size[0] * pixelRatio);
  // const height = Math.round(frameState.size[1] * pixelRatio);
  const width = Math.round(getWidth(frameState.extent ?? []) / frameState.viewState.resolution * pixelRatio);
  const height = Math.round(getHeight(frameState.extent ?? []) / frameState.viewState.resolution * pixelRatio);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  if (isCanvasElement(canvas)) {
    canvas.style.setProperty('transform-origin', 'left top');
    canvas.style.setProperty('position', 'absolute');
    canvas.style.setProperty('left', '0px');
    canvas.style.setProperty('transform', `matrix(${pixelRatio}, 0, 0, ${pixelRatio}, 0, 0)`);
  }

  return canvas;
};

export const countLargerThan254 = (arr: Uint8Array) => {
  let count = 0;
  arr.map((v) => {
    if (v >= 254 || v <= -254) count += 1;
    return v;
  });
  return count;
};

export const getMax = (arr?: Float32Array) => {
  let max = 0;
  arr?.map((v) => {
    if (Math.abs(v) > max) max = Math.abs(v);
    return Math.abs(v);
  });
  return max;
};

export const setTexture = (gl: WebGL2RenderingContext, layerParams: WebGLStreamlineLayer, animation: () => void) => {
  const {dataResolution, uvData, animate} = layerParams;

  // fill texture with width x height pixels
  const level = 0;
  const internalFormat = gl.RGBA;
  const [width, height] = dataResolution;
  const border = 0;
  const format = gl.RGBA;
  const type = gl.UNSIGNED_BYTE;
  const alignment = gl.UNPACK_ALIGNMENT;

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
  gl.texImage2D(gl.TEXTURE_2D, level, internalFormat, width, height, border, format, type, uvData);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

  if (animate) {
    animation();
  }
};


export const fetchAndDecodeBinary = async (url: string) => {
  async function fetchBinaryFile(url: string): Promise<ArrayBuffer> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch binary file: ${response.statusText}`);
    }
    return await response.arrayBuffer();
  }

  function decodeFloat32ArrayBigEndian(buffer: ArrayBuffer): Float32Array {
    const dataView = new DataView(buffer);
    const floatArray = new Float32Array(buffer.byteLength / 4);

    for (let i = 0; i < floatArray.length; i++) {
      floatArray[i] = dataView.getFloat32(i * 4, false); // false for big-endian
    }

    return floatArray;
  }

  async function main() {
    try {
      const buffer = await fetchBinaryFile(url);
      const floatArray = decodeFloat32ArrayBigEndian(buffer);
      const array = (floatArray.map((value) => value * 255 / 15));
      return array;
    } catch (error) {
      console.error(error);
    }
  }

  return main();
};

export const fetchAndDecodeGzipBinary = async (url: string) => {
  async function fetchBinaryFile(url: string): Promise<ArrayBuffer> {
    const ds = new DecompressionStream('gzip');
    const responseStream = (await fetch(url)).body;
    const decompressedStream = responseStream?.pipeThrough(ds);
    const decompressedArrayBuffer = await new Response(decompressedStream).arrayBuffer();
    return decompressedArrayBuffer;
  }

  function decodeFloat32ArrayBigEndian(buffer: ArrayBuffer): Float32Array {
    const dataView = new DataView(buffer);
    const floatArray = new Float32Array(buffer.byteLength / 4);

    for (let i = 0; i < floatArray.length; i++) {
      floatArray[i] = dataView.getFloat32(i * 4, false); // false for big-endian
    }

    return floatArray;
  }

  async function main() {
    try {
      const buffer = await fetchBinaryFile(url);
      const floatArray = decodeFloat32ArrayBigEndian(buffer);
      const array = (floatArray.map((value) => value * 255 / 15));
      return array;
    } catch (error) {
      console.error(error);
    }
  }

  return main();
};