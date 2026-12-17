/**
 * 2024.04.18 KOAST staff Daewon Kim
 *
 * Reference
 * https://webglfundamentals.org/webgl/lessons/ko/webgl-fundamentals.html
 */

import type { FrameState } from 'ol/Map';
import type { Source } from 'ol/source.js';
import { Layer } from 'ol/layer';
import type { Options } from 'ol/layer/Layer';
import type { Extent } from 'ol/extent';
import { transformExtent } from 'ol/proj';
import { createProgram, createSetup, createShader, fetchGzipBuffer, packUvData, screenwiseCanvas, setTexture } from './utils';
import defaultVertexShaderSource from './shaders/default.vert?raw';
import defaultFragmentShaderSource from './shaders/default.frag?raw';
import CanvasLayerRenderer from 'ol/renderer/canvas/Layer';

const defaultProperties = {
  animate: false,
  extent: [0, 0, 0, 0],
  dataResolution: [1000, 1000] as [number, number],
  url: ['3000/schism_horizontalVelX_202406050010.bin.gzip', '3000/schism_horizontalVelY_202406050010.bin.gzip'] as [string, string],
  uvData: new Uint8Array(0),
};

const FRAME_MS = 1000 / 60;
// koast: 흐름선 개수의 기준 화면 넓이. 이보다 작은 화면은 넓이에 비례해 줄여 밀도를 같게 유지한다.
const REFERENCE_AREA = 800 * 690;
const SLOW_FRAME_MS = 40;
const MIN_QUALITY = 0.25;

export interface WebGLStreamlineLayerOptions extends Options<Source>{
  /**
   * Whether to animate the layer.
   * If set to `true`, the layer will animate.
   * If set to `false`, the layer will not animate.
   * Default is `false`.
   * @type {boolean}
   */
  animate?: boolean;
  /**
   * The extent of the vector field.
   * The extent should be in the form of `[minLon, minLat, maxLon, maxLat]`.
   * The coordinates should be in EPSG:4326.
   * Default is `[0, 0, 0, 0]`.
   * @required
   * @type {Extent}
   */
  extent: Extent;
  /**
   * The resolution of the data.
   * The resolution should be in the form of `[width, height]`.
   * Default is `[1000, 1000]`.
   * @required
   * @type {[number, number]}
   */
  dataResolution: [number, number];
  /**
   * The URL of the data.
   * The URL should be in the form of `[urlX, urlY]`.
   * The URL **does not need to be provided** if the `uvData` is provided.
   * Default is `['3000/schism_horizontalVelX_202406050010.bin.gzip', '3000/schism_horizontalVelY_202406050010.bin.gzip']`.
   * @optional
   * @type {[string, string]}
   */
  url?: [string, string];
  /**
   * The UV data.
   * The UV data should be in the form of `Uint8Array`.
   * The UV data **does not need to be provided** if the `url` is provided.
   * The UV data should be in the form of `[u, v, 0, positivity, u, v, 0, positivity, ...]`.
   * Default is `new Uint8Array(0)`.
   * @optional
   * @type {Uint8Array}
   */
  uvData?: Uint8Array;
  /**
   * Whether to use color.
   * If set to `true`, the layer will use color.
   * If set to `false`, the layer will not use color.
   * Default is `false`.
   */
  isColor?: boolean;

  /**
   * The color of the layer.
   * The color should be in the form of `[r, g, b]`.
   * Default is `[1, 1, 1]`.
   * @type {[number, number, number]}
   * @optional
   */
  color?: [number, number, number];

  /**
   * Whether the layer is visible.
   * If set to `true`, the layer will be visible.
   * If set to `false`, the layer will not be visible.
   * Default is `true`.
   * @type {boolean}
   * @optional
   */
  visible?: boolean;

  /**
   * The id of the layer.
   * Default is `WebGLStreamlineLayer`.
   * @type {string}
   * @optional
   */
  id?: string;

  /**
   * The role of the layer.
   * Default is `WebGLStreamlineLayer`.
   * @type {string}
   * @optional
   */
  role?: string;

  /**
   * The class name of the layer.
   * Default is `WebglStreamlineLayer`.
   * @type {string}
   * @optional
   */

  className?: string;

  /**
   * Whether to use debug mode. Not to use in production.
   * If set to `true`, the layer will use debug mode.
   * If set to `false`, the layer will not use debug mode.
   * Default is `false`.
   */
  debug?: boolean;
}

/**
 * WebGLStreamlineLayer
 *
 * @module WebGLStreamlineLayer
 *
 * @param {WebGLStreamlineLayerOptions} options - WebGLStreamlineLayer options
 * @class
 * @constructor
 * @public
 */
export default class WebGLStreamlineLayer extends Layer {
  createRenderer(): WebGLRenderer {
    return new WebGLRenderer(this);
  }
  animate: boolean = false;
  extent: Extent = defaultProperties.extent;
  uvData: Uint8Array = defaultProperties.uvData;
  dataResolution: [number, number] = defaultProperties.dataResolution;
  url: [string, string] = defaultProperties.url;
  isColor: boolean = false;
  color: [number, number, number] = [255, 255, 255];
  debug: boolean = false;
  id: string = 'WebGLStreamlineLayer';
  role: string = 'WebGLStreamlineLayer';
  className: string = 'WebglStreamlineLayer';
  visible: boolean = true;
  paused: boolean = false;
  loaded: boolean = false;

  setExtent(extent: Extent): void {
    this.extent = extent;
  }
  setDataResolution(dataResolution: [number, number]): void {
    this.dataResolution = dataResolution;
  }
  setAnimate(animate: boolean): void {
    this.animate = animate;
  }
  setUVData(uvData: Uint8Array): void {
    this.uvData = uvData;
  }
  setUrl(url: [string, string]): void {
    this.url = url;
  }
  setVisible(visible: boolean): void {
    this.visible = visible;
  }
  setColor(color: [number, number, number]): void {
    this.color = color;
  }
  setRole(role: string): void {
    this.role = role;
  }
  setId(id: string): void {
    this.id = id;
  }
  setClassName(className: string): void {
    this.className = className;
  }

  constructor (options: WebGLStreamlineLayerOptions) {
    super(options);

    if (!options.extent) {
      console.error('WebglStreamlineLayer: options property extent is required. check the documentation.');
      return;
    }
    if (!options.dataResolution) {
      console.error('WebglStreamlineLayer: options property dataResolution is required. check the documentation.');
      return;
    }
    if (!options.url && !options.uvData) {
      console.error('WebglStreamlineLayer: options property url or uvData is required. check the documentation.');
      return;
    }

    this.extent = options.extent;
    this.dataResolution = options.dataResolution;
    options.animate && (this.animate = options.animate);
    options.isColor && (this.isColor = options.isColor);
    options.debug && (this.debug = options.debug);
    options.url && (this.url = options.url);
    options.uvData && (this.uvData = options.uvData);
    options.visible && (this.visible = options.visible);
    options.role && (this.role = options.role);
    options.id && (this.id = options.id);
    options.className && (this.className = options.className);
    options.color && (this.color = options.color);
  }
}

class WebGLRenderer extends CanvasLayerRenderer<WebGLStreamlineLayer> {
  layer: WebGLStreamlineLayer;
  layerParams: WebGLStreamlineLayer = this.layer_;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  canvas: HTMLCanvasElement;
  div: HTMLDivElement;
  vertexShader: WebGLShader | null = null;
  previousZoom = 7;
  previousUrl: [string, string] = this.layerParams.url;
  previousExtent: Extent = this.layerParams.extent;
  previousDataResolution: [number, number] = this.layerParams.dataResolution;
  animationId: number | null = null;
  animationTime = 0;
  lastFrameAt = 0;
  quality = 1;
  sampleCount = 0;
  sampleTotal = 0;
  warmedUp = false;
  animation: () => void = () => {
    this.animationId = requestAnimationFrame(this.animation);
    const now = performance.now();
    let delta = now - this.lastFrameAt;
    this.lastFrameAt = now;
    // koast: 화면 밖이거나 일시정지면 다시 그리지 않는다. 원본은 보이지 않아도 매 프레임 전체를 그렸다.
    if (this.layerParams.paused || !this.layerParams.animate) {
      this.sampleCount = 0;
      this.sampleTotal = 0;
      return;
    }
    if (delta > 250) {
      delta = FRAME_MS;
      this.sampleCount = 0;
      this.sampleTotal = 0;
    }
    // koast: 프레임 수가 아니라 시간으로 진행시켜 120Hz 화면이나 느린 기기에서도 속도가 같다.
    this.animationTime += delta / FRAME_MS;
    this.sampleTotal += delta;
    this.sampleCount += 1;
    if (this.sampleCount === 60) {
      // koast: 프레임이 계속 밀리면 흐름선 개수를 줄인다. 첫 구간은 셰이더 컴파일이 섞여 제외한다.
      if (this.warmedUp && this.sampleTotal / 60 > SLOW_FRAME_MS) this.quality = Math.max(MIN_QUALITY, this.quality * 0.7);
      this.warmedUp = true;
      this.sampleCount = 0;
      this.sampleTotal = 0;
    }
    this.layer.changed();
  };
  fetch: () => Promise<void> = async () => {
    try {
      const [uBuffer, vBuffer] = await Promise.all(this.layerParams.url.map(fetchGzipBuffer));
      if (uBuffer && vBuffer) this.layerParams.uvData = packUvData(uBuffer, vBuffer);
    } catch (error) {
      console.error(error);
    }
  };
  upload: () => void = () => {
    if (this.layerParams.uvData.length === 0) return;
    setTexture(this.gl, this.layerParams);
    // koast: GPU 에 올린 뒤에는 원본 36MB 를 쥐고 있을 이유가 없다.
    this.layerParams.uvData = new Uint8Array(0);
    this.layerParams.loaded = true;
    this.layer.changed();
  };

  constructor(layer: WebGLStreamlineLayer) {
    super(layer);
    this.layer = layer;
    const {id, role, className} = this.layerParams;
    [this.div, this.canvas, this.gl] = createSetup(id, role, className);

    const vertexShader = createShader(this.gl, this.gl.VERTEX_SHADER, defaultVertexShaderSource);
    const fragmentShader = createShader(this.gl, this.gl.FRAGMENT_SHADER, defaultFragmentShaderSource);

    this.program = createProgram(this.gl, vertexShader, fragmentShader);
    this.gl.useProgram(this.program);

    // Enable depth testing
    // this.gl.enable(this.gl.DEPTH_TEST);
    this.gl.disable(this.gl.DEPTH_TEST);
    this.gl.enable(this.gl.BLEND);
    this.gl.blendFunc(this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA);

    // Clear the canvas
    this.gl.clearColor(1.0, 1.0, 1.0, 1.0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT);

    const texture = this.gl.createTexture();
    this.gl.activeTexture(this.gl.TEXTURE0 + 0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);

    this.fetch().then(() => { // fetch data and prepare texture, then animate
      this.upload();
      this.animation();
    });
  }

  disposeInternal(): void {
    cancelAnimationFrame(this.animationId ?? 0);
    this.animationId = null;
    // koast: 원본은 컨텍스트를 놓지 않아 페이지 이동마다 WebGL 컨텍스트가 쌓인다.
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    super.disposeInternal();
  }

  prepareFrame(): boolean {
    const isExtentChanged = this.layerParams.extent !== this.previousExtent;
    const isDataResolutionChanged = this.layerParams.dataResolution !== this.previousDataResolution;
    const isUrlChanged = this.layerParams.url !== this.previousUrl;

    if (isExtentChanged || isDataResolutionChanged || isUrlChanged) { // if extent, data resolution, or url is changed, fetch the data and update the texture
      this.fetch().then(this.upload);
    }
    return true;  /* Return true if preparation was successful */
  }

  renderFrame(frameState: FrameState): HTMLElement {
    screenwiseCanvas(this.canvas, frameState);
    const screenExtent = (frameState.extent ?? [0]).map((x) => Math.round(x * 1000000) / 1000000);
    const vectorFieldExtent = transformExtent(this.layerParams.extent, 'EPSG:4326', 'EPSG:3857');

    // Clear the canvas
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);

    const isZoomChanged = frameState.viewState.zoom !== this.previousZoom;

    if (!isZoomChanged && this.layerParams.visible) { // if zoom level is not changed, just draw the canvas
      const transformX = [frameState.coordinateToPixelTransform[0], frameState.coordinateToPixelTransform[2], frameState.coordinateToPixelTransform[4]];
      const transformY = [frameState.coordinateToPixelTransform[1], frameState.coordinateToPixelTransform[3], frameState.coordinateToPixelTransform[5]];

      const resolutionUniformLocation = this.gl.getUniformLocation(this.program, 'u_resolution');
      const transformXUniformLocation = this.gl.getUniformLocation(this.program, 'u_transformX');
      const transformYUniformLocation = this.gl.getUniformLocation(this.program, 'u_transformY');
      const textureResolutionUniformLocation = this.gl.getUniformLocation(this.program, 'u_textureResolution');
      const extentUniformLocation = this.gl.getUniformLocation(this.program, 'u_extent');
      const timeUniformLocation = this.gl.getUniformLocation(this.program, 'u_time');
      const screenExtentUniformLocation = this.gl.getUniformLocation(this.program, 'u_screenExtent');
      const zoomLevelUniformLocation = this.gl.getUniformLocation(this.program, 'u_zoomLevel');
      const isColorUniformLocation = this.gl.getUniformLocation(this.program, 'u_isColor');
      const isDebugUniformLocation = this.gl.getUniformLocation(this.program, 'u_isDebug');
      const colorUniformLocation = this.gl.getUniformLocation(this.program, 'u_color');
      // this.gl.uniform2f(resolutionUniformLocation, canvas.width, canvas.height);
      this.gl.uniform2f(resolutionUniformLocation, this.canvas.width, this.canvas.height);
      this.gl.uniform3fv(transformXUniformLocation, transformX);
      this.gl.uniform3fv(transformYUniformLocation, transformY);
      this.gl.uniform4fv(extentUniformLocation, vectorFieldExtent);
      this.gl.uniform1i(timeUniformLocation, Math.floor(this.animationTime));
      this.gl.uniform4fv(screenExtentUniformLocation, new Float64Array(screenExtent));
      this.gl.uniform1f(zoomLevelUniformLocation, frameState.viewState.zoom);
      this.gl.uniform2f(
        textureResolutionUniformLocation,
        Math.floor(50),
        Math.floor(50)
      );
      this.gl.uniform1i(isColorUniformLocation, this.layerParams.isColor ? 1 : 0);
      this.gl.uniform1i(isDebugUniformLocation, this.layerParams.debug ? 1 : 0);
      this.gl.uniform3fv(colorUniformLocation, this.layerParams.color.map((x) => x / 255));
      const areaScale = Math.min(1, frameState.size[0] * frameState.size[1] / REFERENCE_AREA);
      const streamCount = Math.floor(500 * 10000 / Math.pow(Math.max(frameState.viewState.zoom, 6), 2) * areaScale * this.quality);
      this.gl.drawArrays(this.gl.TRIANGLES, 0, streamCount * 60);
      // this.gl.drawArrays(this.gl.TRIANGLES, 0, 1 * 100000 * 60);
      this.gl.clearDepth(11.0);
      // this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    this.previousZoom = frameState.viewState.zoom;
    this.previousExtent = this.layerParams.extent;
    this.previousDataResolution = this.layerParams.dataResolution;
    this.previousUrl = this.layerParams.url;

    return this.div;
  }
}