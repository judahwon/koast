import {
  AmbientLight, BoxGeometry, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, InstancedMesh, LineBasicMaterial, LineLoop,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Shape, ShapeGeometry, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CATCH_STEPS, STEP, stepOf, type Cell } from './catchModel';

export type ViewMode = '2D' | '3D';
export type CameraState = { position: [number, number, number]; target: [number, number, number] };
export type ScenePalette = { sea: string; land: string; coast: string; catchLow: string; catchHigh: string; selected: string };

const CENTER_LON = 128.25;
const CENTER_LAT = 35.75;
const UNIT = 10;
const LON_SCALE = Math.cos((CENTER_LAT * Math.PI) / 180);
// 원본은 1kg 당 40m(최대 30km)로 세운다. 한반도 전체를 한 화면에 담으므로 높이를 그보다 과장한다.
const HEIGHT_PER_KG = 0.02;
const MAX_HEIGHT = 14;
const FLAT_HEIGHT = 0.05;
const HOME: Record<ViewMode, CameraState> = {
  '3D': { position: [6, 62, 78], target: [0, 0, 4] },
  '2D': { position: [0, 112, 0.01], target: [0, 0, 0] },
};

export const toScene = (lon: number, lat: number): [number, number] => [(lon - CENTER_LON) * UNIT * LON_SCALE, -(lat - CENTER_LAT) * UNIT];

const srgb = (css: string) => new Color().setStyle(css, SRGBColorSpace);

export class CatchScene {
  onCameraChange: ((state: CameraState) => void) | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(34, 1, 0.5, 2000);
  private readonly controls: OrbitControls;
  private readonly columns: InstancedMesh;
  private readonly resize: ResizeObserver;
  private readonly matrix = new Matrix4();
  private readonly raycaster = new Raycaster();
  private readonly palette: { low: Color; high: Color; selected: Color };
  private readonly cells: Cell[];
  private readonly instant: boolean;
  private current: Float32Array;
  private target: Float32Array;
  private values: number[] = [];
  private selected = -1;
  private mode: ViewMode = '3D';
  private syncing = false;
  private frame = 0;
  private dirty = true;
  private settling = true;

  constructor(private readonly host: HTMLElement, cells: Cell[], land: [number, number][][], colors: ScenePalette, instant: boolean) {
    this.cells = cells;
    this.instant = instant;
    this.current = new Float32Array(cells.length).fill(FLAT_HEIGHT);
    this.target = new Float32Array(cells.length).fill(FLAT_HEIGHT);
    this.palette = { low: srgb(colors.catchLow), high: srgb(colors.catchHigh), selected: srgb(colors.selected) };

    this.renderer = new WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(srgb(colors.sea));
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.scene.add(new AmbientLight(0xffffff, 1.6));
    const sun = new DirectionalLight(0xffffff, 2.2);
    sun.position.set(-40, 80, 30);
    this.scene.add(sun);

    const sea = new Mesh(new PlaneGeometry(400, 400), new MeshBasicMaterial({ color: srgb(colors.sea) }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -0.05;
    this.scene.add(sea);

    const landMaterial = new MeshBasicMaterial({ color: srgb(colors.land) });
    const coastMaterial = new LineBasicMaterial({ color: srgb(colors.coast), transparent: true, opacity: 0.8 });
    land.forEach((ring) => {
      const points = ring.map(([lon, lat]) => toScene(lon, lat));
      const shape = new Shape();
      points.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
      const mesh = new Mesh(new ShapeGeometry(shape), landMaterial);
      mesh.rotation.x = -Math.PI / 2;
      this.scene.add(mesh);
      const line = new BufferGeometry();
      line.setAttribute('position', new Float32BufferAttribute(points.flatMap(([x, z]) => [x, 0.03, z]), 3));
      this.scene.add(new LineLoop(line, coastMaterial));
    });

    const box = new BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    this.columns = new InstancedMesh(box, new MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 }), cells.length);
    this.columns.frustumCulled = false;
    cells.forEach((_, i) => this.columns.setColorAt(i, this.palette.low));
    this.scene.add(this.columns);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableZoom = false;
    this.controls.enableDamping = !instant;
    this.controls.maxPolarAngle = 1.3;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 220;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
      if (!this.syncing) this.onCameraChange?.(this.cameraState());
    });
    this.applyCamera(HOME['3D']);

    this.resize = new ResizeObserver(() => this.syncSize());
    this.resize.observe(host);
    this.syncSize();
    this.loop();
  }

  setValues(values: number[], selected: number) {
    this.values = values;
    this.selected = selected;
    values.forEach((v, i) => {
      this.target[i] = this.mode === '2D' ? FLAT_HEIGHT : Math.max(FLAT_HEIGHT, Math.min(v * HEIGHT_PER_KG, MAX_HEIGHT));
      const color = i === selected ? this.palette.selected : this.palette.low.clone().lerp(this.palette.high, (stepOf(v) + (v > 0 ? 1 : 0)) / CATCH_STEPS.length);
      this.columns.setColorAt(i, color);
    });
    if (this.columns.instanceColor) this.columns.instanceColor.needsUpdate = true;
    if (this.instant) this.current.set(this.target);
    this.settling = true;
    this.dirty = true;
  }

  setMode(mode: ViewMode) {
    this.mode = mode;
    this.controls.maxPolarAngle = mode === '2D' ? 0.001 : 1.3;
    this.setValues(this.values, this.selected);
    this.reset();
  }

  applyCamera(state: CameraState) {
    this.syncing = true;
    this.camera.position.set(...state.position);
    this.controls.target.set(...state.target);
    this.controls.update();
    this.syncing = false;
    this.dirty = true;
  }

  reset() {
    this.applyCamera(HOME[this.mode]);
    this.onCameraChange?.(this.cameraState());
  }

  zoom(factor: number) {
    const offset = new Vector3().subVectors(this.camera.position, this.controls.target);
    const distance = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, offset.length() * factor));
    offset.setLength(distance);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  pick(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new Vector2((((clientX - rect.left) / rect.width) * 2) - 1, -(((clientY - rect.top) / rect.height) * 2) + 1);
    this.raycaster.setFromCamera(pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.columns)[0];
    return hit?.instanceId ?? -1;
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.scene.traverse((object) => {
      const mesh = object as Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private cameraState(): CameraState {
    const p = this.camera.position;
    const t = this.controls.target;
    return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z] };
  }

  private syncSize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    if (this.controls.enableDamping) this.controls.update();
    if (this.settling) {
      let moving = false;
      const footprint = STEP * UNIT * 0.86;
      this.cells.forEach((cell, i) => {
        const next = this.current[i] + ((this.target[i] - this.current[i]) * 0.16);
        this.current[i] = Math.abs(this.target[i] - next) < 0.002 ? this.target[i] : next;
        if (this.current[i] !== this.target[i]) moving = true;
        const [x, z] = toScene(cell.lon + (STEP / 2), cell.lat + (STEP / 2));
        this.matrix.makeScale(footprint * LON_SCALE, this.current[i], footprint);
        this.matrix.setPosition(x, 0, z);
        this.columns.setMatrixAt(i, this.matrix);
      });
      this.columns.instanceMatrix.needsUpdate = true;
      // 높이가 바뀌면 레이캐스트용 경계구를 다시 계산하게 한다.
      this.columns.boundingSphere = null;
      this.settling = moving;
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  };
}
