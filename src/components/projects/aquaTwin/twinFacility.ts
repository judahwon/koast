import {
  BoxGeometry, type BufferGeometry, Color, CylinderGeometry, Group, type Material, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry,
  SphereGeometry, type Texture, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  type SurfaceSet, brushedRoughness, concreteSurface, floorSurface, gratingSurface, radialFade, yardSurface,
} from './twinTextures';

/**
 * 첨단양식실증센터(진해) 실내 양식동을 본뜬 배경.
 * 검정에 가까운 차콜 에폭시 바닥(젖은 광택), 줄마다 배수로,
 * 줄마다 진회색 해수 공급 배관과 수조로 내려가는 지관, 먼 쪽 가장자리를 따라 지나는 주배관,
 * 줄마다 스테인리스 배관 문틀(현장 사진의 머리 위 프레임)과 수조마다 내려다보는 어체·먹이활동 측정 카메라,
 * 수조마다 통로 쪽에 선 제어반(화면은 장면이 수조 상태로 채운다).
 * 벽과 지붕은 짓지 않는다 (어느 쪽에서 봐도 수조를 가리지 않게 바닥판만 둔다).
 * 수조 좌표(x, y=바닥의 z)로 크기를 정하며 수조 배치는 바꾸지 않는다.
 */

export interface FacilityTank {
  x: number;
  y: number;
  /** 바닥에서 차지하는 반지름 (배율 반영) */
  radius: number;
  /** 몸통 높이 (배율 반영) */
  height: number;
  /** 몸통 반지름 (배율 반영) */
  body: number;
}

/** 앞쪽 여백 */
const MARGIN = 2.2;
/** 양옆 여백. 현장 양식동에는 수조·배관·제어반만 있고 여과·산소 설비는 기계실에 따로 있어 넓히지 않는다 */
const SIDE_MARGIN = 2.2;
/** 먼 쪽(-z, 기본 시점 반대쪽) 여백. 주배관이 지나갈 만큼 */
const BACK_MARGIN = 2.6;
const RAIL_HEIGHT = 2.5;
const ROW_TOLERANCE = 1.6;
const COLUMN_STEP = 6;
/** 건물 밖 포장 마당: 건물 크기의 이 배만큼 넓힌다 (안개로 흐려져 끝이 보이지 않는다) */
const SITE_SCALE = 3.2;
/** 해수 배관(진회색 PVC) 굵기 */
const PIPE_R = 0.07;

/** 같은 x 로 늘어선 수조를 줄로 묶는다 (줄은 x 방향으로 뻗는다) */
const rowsOf = (tanks: FacilityTank[]) => {
  const rows: FacilityTank[][] = [];
  [...tanks].sort((a, b) => a.y - b.y).forEach((tank) => {
    const row = rows[rows.length - 1];
    const z = row ? row.reduce((sum, t) => sum + t.y, 0) / row.length : 0;
    if (row && Math.abs(tank.y - z) <= ROW_TOLERANCE) row.push(tank);
    else rows.push([tank]);
  });
  return rows.map((row) => {
    const tanksInRow = row.sort((a, b) => a.x - b.x);
    return {
      tanks: tanksInRow,
      z: tanksInRow.reduce((sum, t) => sum + t.y, 0) / tanksInRow.length,
      // 줄 폭은 보통 수조 기준 (끝의 큰 수조 하나가 줄 전체를 넓혀 통로가 사라지지 않게)
      radius: [...tanksInRow.map((t) => t.radius)].sort((a, b) => a - b)[Math.floor(tanksInRow.length / 2)],
      height: Math.max(...tanksInRow.map((t) => t.height)),
    };
  });
};

type Row = ReturnType<typeof rowsOf>[number];

/** 색·법선·거칠기 맵은 UV 반복을 따로 가지므로 함께 맞춘다 */
const tile = (material: Material, x: number, y: number) => {
  const { map, normalMap, roughnessMap } = material as MeshStandardMaterial;
  [map, normalMap, roughnessMap].forEach((texture) => texture?.repeat.set(x, y));
};

export class Facility {
  readonly root = new Group();
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly textures: Texture[] = [];
  /** 바닥 범위 (그림자·화면 맞춤) */
  readonly center = new Vector3();
  readonly size = { x: 0, z: 0 };
  readonly bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  private m!: ReturnType<Facility['materialSet']>;
  /** 입력 수조 순서대로 제어반 화면. 장면이 수조 상태 화면 재질을 입힌다 */
  readonly screens: Mesh[] = [];
  /** 줄 사이 그레이팅 통로의 가운데 z (현장 시점이 걷는 길) */
  readonly walkways: number[] = [];
  /**
   * 수조 줄이 앞뒤(z)로 늘어선 배치면 건물을 90° 돌려 짓는다. 안의 좌표(bounds·walkways)는 '줄이 x 로 뻗는' 건물 좌표이고,
   * 장면 좌표와는 toWorld/toLocal 로 바꾼다
   */
  readonly turned: boolean = false;

  constructor(input: FacilityTank[]) {
    if (input.length === 0) return;
    // 줄 수가 적은 쪽(= 한 줄이 긴 쪽)을 줄 방향으로 본다. 건물 좌표 (lx, lz) = (-z, x) 이고 root 를 +90° 돌리면 원래 자리로 간다
    const swapped = input.map((t) => ({ ...t, x: -t.y, y: t.x }));
    this.turned = rowsOf(swapped).length < rowsOf(input).length;
    const tanks = this.turned ? swapped : input;
    this.root.rotation.y = this.turned ? Math.PI / 2 : 0;
    this.root.updateMatrixWorld(true);
    const minX = Math.min(...tanks.map((t) => t.x - t.radius)) - SIDE_MARGIN;
    const maxX = Math.max(...tanks.map((t) => t.x + t.radius)) + SIDE_MARGIN;
    const minZ = Math.min(...tanks.map((t) => t.y - t.radius)) - BACK_MARGIN;
    const maxZ = Math.max(...tanks.map((t) => t.y + t.radius)) + MARGIN;
    Object.assign(this.bounds, { minX, maxX, minZ, maxZ });
    const width = maxX - minX;
    const depth = maxZ - minZ;
    this.center.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
    this.size.x = width;
    this.size.z = depth;

    this.m = this.materialSet();
    this.buildFloor(minX, minZ, width, depth);
    const rows = rowsOf(tanks);
    this.buildWalkways(rows, minX, width);
    this.buildSite(minX, maxX, minZ, maxZ);
    const screens = new Map<FacilityTank, Mesh>();
    rows.forEach((row, i) => {
      this.buildDrain(row);
      this.buildGantry(row);
      this.buildSupply(row);
      // 제어반은 통로를 향한다: 첫 줄은 뒤(+z) 통로, 마지막 줄은 앞(-z) 통로
      const facing = rows.length > 1 && i === rows.length - 1 ? -1 : 1;
      this.buildPanels(row, facing, screens);
    });
    tanks.forEach((tank) => {
      const screen = screens.get(tank);
      if (screen) this.screens.push(screen);
    });
    this.buildHeader(rows, minZ);
  }

  /** 밤(다크 모드): 실내만 조명이 켜져 있고 바깥 마당은 어둡다 */
  setNight(night: boolean) {
    if (!this.m) return;
    (this.m.yard as MeshStandardMaterial).color.setScalar(night ? 0.22 : 1);
  }

  /** 배관·문틀·카메라·제어반을 흐리게 (순회에서 수조만 잘 보이게). 흐린 설비의 그림자와 제어반 화면은 숨긴다 */
  setFaded(on: boolean, opacity: number) {
    if (!this.m) return;
    const { steel, stainless, pvcPipe, motor, panel, camera, cameraShell, led } = this.m;
    const faded: Material[] = [steel, stainless, pvcPipe, motor, panel, camera, cameraShell, led];
    faded.forEach((material) => {
      Object.assign(material, { transparent: on, opacity: on ? opacity : 1, depthWrite: !on });
      material.needsUpdate = true;
    });
    this.root.traverse((object) => {
      if (!(object instanceof Mesh) || !faded.includes(object.material as Material)) return;
      object.userData.shadow ??= object.castShadow;
      object.castShadow = !on && object.userData.shadow;
    });
    this.screens.forEach((screen) => {
      screen.visible = !on;
    });
  }

  /** 건물 좌표 → 장면 좌표 */
  toWorld(x: number, z: number, y = 0) {
    return this.root.localToWorld(new Vector3(x, y, z));
  }

  /** 장면 좌표 → 건물 좌표 */
  toLocal(point: Vector3) {
    return this.root.worldToLocal(point.clone());
  }

  dispose() {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    this.root.clear();
  }

  private track<T extends BufferGeometry>(geometry: T) {
    this.geometries.push(geometry);
    return geometry;
  }

  private add(mesh: Mesh, shadow = true) {
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  private materialSet() {
    const keep = <T extends Material>(material: T) => {
      this.materials.push(material);
      return material;
    };
    const surface = (set: SurfaceSet) => {
      [set.map, set.normalMap, set.roughnessMap].forEach((t) => t && this.textures.push(t));
      return set;
    };
    const brushed = brushedRoughness();
    this.textures.push(brushed);
    const floor = surface(floorSurface());
    const grating = surface(gratingSurface());
    const drain = surface(gratingSurface(true));
    const concrete = surface(concreteSurface());
    const yard = surface(yardSurface());
    const fade = radialFade();
    this.textures.push(fade);
    return {
      concrete: keep(new MeshStandardMaterial({ ...concrete, roughness: 0.95 })),
      // 가장자리로 갈수록 투명 → 배경 안개색에 녹아 '허공에 뜬 모형' 대신 넓은 마당 위 건물로 보인다
      yard: keep(new MeshStandardMaterial({ ...yard, roughness: 0.95, alphaMap: fade, transparent: true, depthWrite: false })),
      // 젖은 차콜 에폭시: 물기 자리는 거칠기맵이 낮아 조명이 번들거리고, 맑은 코팅이 수조·배관을 은은하게 되비춘다
      floor: keep(new MeshPhysicalMaterial({
        ...floor, roughness: 1, metalness: 0.02, normalScale: new Vector2(0.3, 0.3), clearcoat: 0.2, clearcoatRoughness: 0.4,
      })),
      grating: keep(new MeshStandardMaterial({ ...grating, roughness: 1, metalness: 0.6 })),
      drain: keep(new MeshStandardMaterial({ ...drain, roughness: 1, metalness: 0.55 })),
      steel: keep(new MeshStandardMaterial({ color: 0x5d646c, roughness: 0.5, metalness: 0.55 })),
      stainless: keep(new MeshStandardMaterial({ color: 0xd9dde1, roughness: 0.55, roughnessMap: brushed, metalness: 0.9 })),
      // 진회색 PVC 관: 사출 수지의 매끈한 겉면 (맑은 코팅 반사)
      pvcPipe: keep(new MeshPhysicalMaterial({ color: 0x4a5057, roughness: 0.4, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.2 })),
      motor: keep(new MeshStandardMaterial({ color: 0x2c6e8f, roughness: 0.45, metalness: 0.3 })),
      // 제어반 함: 현장 사진의 밝은 헤어라인 스테인리스 (거울 같은 stainless 는 환경 반사로 어둡게 보였다)
      panel: keep(new MeshStandardMaterial({ color: 0xc3c8cc, roughness: 0.8, roughnessMap: brushed, metalness: 0.55 })),
      camera: keep(new MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.35, metalness: 0.4 })),
      cameraShell: keep(new MeshStandardMaterial({ color: 0xf1f2f2, roughness: 0.3, metalness: 0.1 })),
      led: keep(new MeshBasicMaterial({ color: new Color(0x34ff7a).multiplyScalar(3) })),
      screen: keep(new MeshStandardMaterial({ color: 0x0d2f6e, emissive: 0x2c7bff, emissiveIntensity: 7, roughness: 0.2 })),
    };
  }

  private buildFloor(minX: number, minZ: number, width: number, depth: number) {
    tile(this.m.floor, width / 8, depth / 8);
    const floor = new Mesh(this.track(new PlaneGeometry(width, depth).rotateX(-Math.PI / 2)), this.m.floor);
    floor.position.set(minX + (width / 2), 0, minZ + (depth / 2));
    floor.receiveShadow = true;
    this.root.add(floor);
  }

  /** 줄 사이 빈 폭이 넉넉하면 가운데에 그레이팅 통로를 깐다 */
  private buildWalkways(rows: Row[], minX: number, width: number) {
    for (let i = 0; i < rows.length - 1; i += 1) {
      const clear = (rows[i + 1].z - rows[i + 1].radius) - (rows[i].z + rows[i].radius);
      if (clear < 1.4) continue;
      const walkWidth = Math.min(1.3, clear * 0.45);
      const length = width - (SIDE_MARGIN * 2) + 1.2;
      const walkway = new Mesh(this.track(new PlaneGeometry(length, walkWidth).rotateX(-Math.PI / 2)), this.m.grating);
      walkway.position.set(minX + (width / 2), 0.006, (rows[i].z + rows[i].radius + rows[i + 1].z - rows[i + 1].radius) / 2);
      walkway.receiveShadow = true;
      this.root.add(walkway);
      this.walkways.push(walkway.position.z);
      tile(this.m.grating, length / 0.6, walkWidth / 0.6);
    }
  }

  /** 줄 앞쪽 바닥의 좁은 배수로 (수조 배수가 모이는 그레이팅 덮개) */
  private buildDrain(row: Row) {
    const first = row.tanks[0];
    const last = row.tanks[row.tanks.length - 1];
    const length = (last.x + last.radius) - (first.x - first.radius) + 0.8;
    const drain = new Mesh(this.track(new PlaneGeometry(length, 0.34).rotateX(-Math.PI / 2)), this.m.drain);
    drain.position.set((first.x + last.x) / 2, 0.008, row.z + row.radius + 0.32);
    drain.receiveShadow = true;
    tile(this.m.drain, length / 0.5, 1);
    this.root.add(drain);
  }

  /** 건물 밖: 넓은 콘크리트 포장 마당 + 건물 둘레 밝은 보도 (멀리는 장면 안개로 흐려진다) */
  private buildSite(minX: number, maxX: number, minZ: number, maxZ: number) {
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const size = Math.max(width, depth) * SITE_SCALE;
    tile(this.m.yard, size / 6, size / 6);
    const yard = new Mesh(this.track(new PlaneGeometry(size, size).rotateX(-Math.PI / 2)), this.m.yard);
    yard.position.set(minX + (width / 2), -0.03, minZ + (depth / 2));
    yard.receiveShadow = true;
    this.root.add(yard);
    tile(this.m.concrete, 1, 1);
    const apron = new Mesh(this.track(new BoxGeometry(width + 2.4, 0.04, depth + 2.4)), this.m.concrete);
    apron.position.set(minX + (width / 2), -0.025, minZ + (depth / 2));
    apron.receiveShadow = true;
    this.root.add(apron);
  }

  /**
   * 현장 머리 위 스테인리스 배관 문틀: 수조 사이마다 줄 양쪽으로 기둥을 세우고 가로보로 잇는다.
   * 문틀 위로 줄을 따라 배관 세 가닥이 지나고, 수조마다 가운데 배관에 어체·먹이활동 측정 카메라가 매달려 수면을 내려다본다.
   */
  private buildGantry(row: Row) {
    const first = row.tanks[0];
    const last = row.tanks[row.tanks.length - 1];
    const from = first.x - first.radius - 0.4;
    const to = last.x + last.radius + 0.4;
    const length = to - from;
    const span = row.radius * 0.92;
    const tube = this.track(new CylinderGeometry(0.035, 0.035, length, 10).rotateZ(Math.PI / 2));
    // 줄을 따라 가운데 한 가닥 (카메라·배관을 거는 관). 세 가닥은 위에서 보면 격자처럼 어지러웠다
    [0].forEach((dz) => {
      const pipe = new Mesh(tube, this.m.stainless);
      pipe.position.set((from + to) / 2, RAIL_HEIGHT + 0.06, row.z + dz);
      pipe.castShadow = true;
      this.root.add(pipe);
    });
    const postGeometry = this.track(new CylinderGeometry(0.045, 0.05, RAIL_HEIGHT, 10));
    const footGeometry = this.track(new BoxGeometry(0.16, 0.03, 0.16));
    const crossGeometry = this.track(new CylinderGeometry(0.035, 0.035, span * 2, 10).rotateX(Math.PI / 2));
    const posts = [from, ...row.tanks.slice(1).map((t, i) => (t.x + row.tanks[i].x) / 2), to];
    posts.forEach((x) => {
      [-span, span].forEach((dz) => {
        const post = new Mesh(postGeometry, this.m.stainless);
        post.position.set(x, RAIL_HEIGHT / 2, row.z + dz);
        post.castShadow = true;
        const foot = new Mesh(footGeometry, this.m.steel);
        foot.position.set(x, 0.015, row.z + dz);
        this.root.add(post, foot);
      });
      const cross = new Mesh(crossGeometry, this.m.stainless);
      cross.position.set(x, RAIL_HEIGHT, row.z);
      cross.castShadow = true;
      this.root.add(cross);
    });
    // 수조마다 카메라: 짧은 지지대 + 흰 함체 + 아래를 보는 검은 렌즈 + 초록 동작등
    const stemGeometry = this.track(new CylinderGeometry(0.02, 0.02, 0.22, 8));
    const shellGeometry = this.track(new RoundedBoxGeometry(0.16, 0.12, 0.24, 2, 0.025));
    const lensGeometry = this.track(new CylinderGeometry(0.05, 0.06, 0.05, 16));
    const ledGeometry = this.track(new SphereGeometry(0.014, 8, 6));
    row.tanks.forEach((tank) => {
      const y = RAIL_HEIGHT + 0.06;
      const stem = new Mesh(stemGeometry, this.m.stainless);
      stem.position.set(tank.x, y - 0.11, row.z);
      const shell = new Mesh(shellGeometry, this.m.cameraShell);
      shell.position.set(tank.x, y - 0.27, row.z);
      shell.castShadow = true;
      const lens = new Mesh(lensGeometry, this.m.camera);
      lens.position.set(tank.x, y - 0.355, row.z);
      const led = new Mesh(ledGeometry, this.m.led);
      led.position.set(tank.x + 0.06, y - 0.27, row.z + 0.121);
      this.root.add(stem, shell, lens, led);
    });
  }

  /** 줄 뒤쪽 위를 지나는 진회색 해수 공급관과 수조마다 내려가는 지관·밸브 */
  private buildSupply(row: Row) {
    const first = row.tanks[0];
    const last = row.tanks[row.tanks.length - 1];
    const y = row.height + 0.75;
    const z = row.z - row.radius - 0.28;
    const from = first.x - first.radius - 0.4;
    const to = last.x + last.radius + 0.4;
    const main = new Mesh(this.track(new CylinderGeometry(PIPE_R, PIPE_R, to - from, 12).rotateZ(Math.PI / 2)), this.m.pvcPipe);
    main.position.set((from + to) / 2, y, z);
    this.add(main);
    const dropGeometry = this.track(new CylinderGeometry(PIPE_R * 0.6, PIPE_R * 0.6, 1, 12));
    // 지관이 갈라지는 자리의 이음 고리, 꺾이는 자리의 엘보, 모서리를 굴린 밸브 구동기
    const teeGeometry = this.track(new CylinderGeometry(PIPE_R * 1.25, PIPE_R * 1.25, 0.16, 14).rotateZ(Math.PI / 2));
    const elbowGeometry = this.track(new SphereGeometry(PIPE_R * 0.72, 12, 8));
    const valveGeometry = this.track(new RoundedBoxGeometry(0.14, 0.14, 0.14, 2, 0.025));
    row.tanks.forEach((tank) => {
      // 수조 테두리 안쪽으로 꺾여 들어가는 지관
      const drop = new Mesh(dropGeometry, this.m.pvcPipe);
      const top = tank.height + 0.2;
      drop.scale.y = y - top;
      drop.position.set(tank.x - (tank.radius * 0.35), (y + top) / 2, z);
      this.add(drop, false);
      const elbow = new Mesh(dropGeometry, this.m.pvcPipe);
      elbow.scale.y = (tank.y - (tank.radius * 0.45)) - z;
      elbow.rotation.x = Math.PI / 2;
      elbow.position.set(tank.x - (tank.radius * 0.35), top, z + (elbow.scale.y / 2));
      this.add(elbow, false);
      const valve = new Mesh(valveGeometry, this.m.motor);
      valve.position.set(tank.x - (tank.radius * 0.35), y - 0.22, z);
      this.add(valve, false);
      const tee = new Mesh(teeGeometry, this.m.pvcPipe);
      tee.position.set(tank.x - (tank.radius * 0.35), y, z);
      this.add(tee, false);
      const knee = new Mesh(elbowGeometry, this.m.pvcPipe);
      knee.position.set(tank.x - (tank.radius * 0.35), top, z);
      this.add(knee, false);
    });
  }

  /** 먼 쪽 가장자리를 따라 지나며 줄 공급관으로 갈라지는 굵은 해수 주배관 (벽이 없으므로 스테인리스 받침 기둥 위에 얹는다) */
  private buildHeader(rows: Row[], minZ: number) {
    if (rows.length === 0) return;
    const first = Math.min(...rows.map((r) => r.tanks[0].x - r.tanks[0].radius)) - 0.4;
    const last = Math.max(...rows.map((r) => r.tanks[r.tanks.length - 1].x + r.tanks[r.tanks.length - 1].radius)) + 0.4;
    const y = Math.max(...rows.map((r) => r.height)) + 1.6;
    const z = minZ + 0.5;
    const header = new Mesh(this.track(new CylinderGeometry(PIPE_R * 1.8, PIPE_R * 1.8, last - first + 1.2, 14).rotateZ(Math.PI / 2)), this.m.pvcPipe);
    header.position.set((first + last) / 2, y, z);
    this.add(header);
    const standHeight = y - (PIPE_R * 1.8);
    const standGeometry = this.track(new CylinderGeometry(0.045, 0.05, standHeight, 10));
    const saddleGeometry = this.track(new BoxGeometry(0.2, 0.05, 0.3));
    const stands = Math.max(1, Math.round((last - first) / COLUMN_STEP));
    for (let i = 0; i <= stands; i += 1) {
      const x = first + (((last - first) * i) / stands);
      const stand = new Mesh(standGeometry, this.m.stainless);
      stand.position.set(x, standHeight / 2, z);
      this.add(stand);
      const saddle = new Mesh(saddleGeometry, this.m.steel);
      saddle.position.set(x, standHeight - 0.025, z);
      this.add(saddle, false);
    }
    // 주배관에서 각 줄 공급관 끝(왼쪽)까지 내려가 이어지는 가지
    const branchGeometry = this.track(new CylinderGeometry(PIPE_R, PIPE_R, 1, 12));
    rows.forEach((row) => {
      const x = row.tanks[0].x - row.tanks[0].radius - 0.4;
      const rowY = row.height + 0.75;
      const rowZ = row.z - row.radius - 0.28;
      const run = new Mesh(branchGeometry, this.m.pvcPipe);
      run.scale.y = rowZ - z;
      run.rotation.x = Math.PI / 2;
      run.position.set(x, y, z + (run.scale.y / 2));
      this.add(run, false);
      const down = new Mesh(branchGeometry, this.m.pvcPipe);
      down.scale.y = Math.max(0.01, y - rowY);
      down.position.set(x, (y + rowY) / 2, rowZ);
      this.add(down, false);
    });
  }

  /**
   * 수조마다 통로 쪽 앞에 선 스테인리스 제어반(현장 사진: 사람 키 높이 함 + 화면, 다리 둘).
   * 화면 재질은 장면이 수조 이름·상태로 채우므로 여기서는 빈 화면만 둔다.
   */
  private buildPanels(row: Row, facing: number, screens: Map<FacilityTank, Mesh>) {
    const boxGeometry = this.track(new RoundedBoxGeometry(0.6, 0.66, 0.16, 2, 0.02));
    const legGeometry = this.track(new BoxGeometry(0.05, 0.5, 0.05));
    const baseGeometry = this.track(new BoxGeometry(0.5, 0.05, 0.3));
    const screenGeometry = this.track(new PlaneGeometry(0.54, 0.2));
    row.tanks.forEach((tank) => {
      // 수조 오른쪽 앞 비스듬한 자리 (몸통 바깥, 통로 쪽)
      const x = tank.x + (tank.body * 0.7);
      const z = row.z + (facing * ((tank.body * 0.72) + 0.24));
      const base = new Mesh(baseGeometry, this.m.steel);
      base.position.set(x, 0.025, z);
      this.root.add(base);
      [-0.18, 0.18].forEach((dx) => {
        const leg = new Mesh(legGeometry, this.m.stainless);
        leg.position.set(x + dx, 0.3, z);
        this.root.add(leg);
      });
      const box = new Mesh(boxGeometry, this.m.panel);
      box.position.set(x, 0.86, z);
      box.castShadow = true;
      box.receiveShadow = true;
      const screen = new Mesh(screenGeometry, this.m.screen);
      screen.position.set(x, 0.95, z + (facing * 0.081));
      if (facing < 0) screen.rotation.y = Math.PI;
      this.root.add(box, screen);
      screens.set(tank, screen);
    });
  }
}
