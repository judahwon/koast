import {
  AmbientLight, BoxGeometry, BufferAttribute, CanvasTexture, CatmullRomCurve3, CircleGeometry, Color, CustomBlending, CylinderGeometry, DirectionalLight, DoubleSide, BufferGeometry,
  DynamicDrawUsage, Fog, Group, HalfFloatType, HemisphereLight, InstancedBufferAttribute, InstancedMesh, type Material, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, NeutralToneMapping, NoColorSpace, OneFactor, OneMinusSrcAlphaFactor, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator, Quaternion, Raycaster,
  RepeatWrapping, RingGeometry, Scene, SphereGeometry, Spherical, Sprite, SpriteMaterial, SRGBColorSpace, type Texture, TorusGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Facility } from './twinFacility';
import { brushedRoughness, seeded, tankWallSurface } from './twinTextures';

export type TwinShape = 'cylinder' | 'hexagon' | 'box' | 'frp-round';

export interface TwinTank {
  id: number;
  name: string;
  /** 그룹 키. 순회에서 같은 그룹끼리 차례로 멈춘다 */
  group: string;
  shape: TwinShape;
  /** 몸통 높이 = 이 비율 × 지름 */
  heightRatio: number;
  status: string;
  severity: string | null;
  /** 바닥 고리 색: 수조 상태(중요도 넷 또는 NORMAL) */
  tone: string;
  /** 0~1. 값이 없으면 null(물을 그리지 않음) */
  waterLevel: number | null;
  /** 그릴 뱀장어 수 (입식 마릿수에서 정한다. 0 = 빈 수조) */
  eels: number;
  /** 수조 위 표지판 */
  sign: TwinSign;
  x: number;
  y: number;
  rot: number;
  scale: number;
}

/** 표지판 내용: 짧은 이름, 색 키(수조 상태), 알림 보기의 팝업에 적을 문제(비면 이름만. 전체 보기의 이름판이면 null), 색을 채워 강조할지 */
export interface TwinSign {
  title: string;
  key: string;
  popup: string[] | null;
  loud: boolean;
}

export interface TwinAnchor {
  x: number;
  y: number;
  visible: boolean;
}

export interface TwinHandlers {
  onSelect: (id: number | null) => void;
  onHover: (id: number | null) => void;
  onFrame: (anchors: Map<number, TwinAnchor>, width: number, height: number) => void;
  /** 사용자가 끌거나 휠로 시점을 바꾸기 시작함 (투어를 멈출 때 쓴다) */
  onInteract?: () => void;
}

const RADIUS = 0.9;
/** 배율 1 기준 수조 하나가 바닥에서 차지하는 반지름 (그룹 고리 바깥까지) */
const TANK_FOOTPRINT = RADIUS * 1.32;
const DIAMETER = RADIUS * 2;
/** 수조 위 테두리의 노란 링(현장 수조와 같은 색). 벽 두께를 덮는 둥근 입술 */
const RIM_TUBE = RADIUS * 0.045;
const RIM_COLOR = 0xe8d630;
/** 수조 벽 두께(몸통 반지름에 대한 비율)와 바닥판 두께 */
const WALL = 0.035;
const TANK_BASE = 0.05;
/**
 * 물: 맑고 옅은 청록. 수면은 거의 투명하고 비스듬히 볼수록 조명·천장이 비친다(프레넬).
 * 물빛은 물속에 일정 간격으로 겹친 얇은 흡수층이 낸다: 깊은 곳일수록 층을 더 지나 짙어지므로 얕은 물은 맑고, 바닥·깊이 있는 뱀장어는 물빛에 잠긴다.
 * 상태에 따라 바뀌지 않는다 (상태는 표지판·바닥 고리가 맡는다)
 */
const WATER = { tint: 0x23706c, layerGap: 0.08, layerOpacity: 0.12, maxLayers: 8, night: 0.45 };
/** 수조 안쪽 면(밝은 회청색 라이너). 물이 맑아 보이도록 바깥 면보다 밝다 */
const TANK_LINER_COLOR = 0xa9b6b3;
/** 수면 높이(수조 좌표). 바닥판보다는 늘 위 */
const waterTop = (waterLevel: number, height: number) => Math.max(TANK_BASE + 0.02, waterLevel * height * 0.96);
/**
 * 빛 번짐: 렌더 타깃에는 톤매핑 전 HDR 값이 담겨 조명 받은 흰 면도 1 을 넘는다.
 * 그래서 임계값을 높이고 경광등·LED·화면만 그보다 훨씬 밝게(발광 HDR) 줘서 이것들만 번지게 한다.
 */
const BLOOM = { strength: 0.5, radius: 0.32, threshold: 2.4 };
/** 화면 가장자리를 살짝 눌러 시선을 가운데 수조로 모은다 (톤매핑 전, 장면 색에 곱한다) */
const VIGNETTE = { light: 0.12, dark: 0.3 };
const vignetteShader = {
  uniforms: { tDiffuse: { value: null }, strength: { value: VIGNETTE.light } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float strength; varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float edge = smoothstep(0.35, 1.0, length(vUv - 0.5) * 1.414);
      gl_FragColor = vec4(color.rgb * (1.0 - (strength * edge)), color.a);
    }`,
};
/**
 * 뱀장어 헤엄: 몸 굵기(길이 1 기준 반지름), 꼬리 끝 흔들림 폭(몸길이 비율), 몸에 실리는 파동(라디안, 머리→꼬리 ≈ 1.2 파장),
 * 파동이 몸을 타고 가는 속도 ÷ 나아가는 속도, 출발·정지에 걸리는 시간(초)
 */
const EEL = { girth: 0.036, amplitude: 0.085, wave: 7.5, slip: 1.4, start: 4, stop: 6 };
/** 뱀장어 한 마리의 헤엄 상태. 위 넷은 30초 갱신으로 수조를 다시 지어도 key 로 이어받아 자리가 튀지 않는다 */
interface Eel {
  key: string;
  id: number;
  /** 수조 둘레 위 자리(라디안, 위에서 보아 시계 방향으로 늘어난다)와 몸 파동 위상 */
  angle: number;
  phase: number;
  /** 0 = 바닥에서 쉼 ~ 1 = 헤엄. swimming 쪽으로 서서히 바뀐다 */
  active: number;
  swimming: boolean;
  /** 다음에 쉬거나 헤엄치기 시작할 때까지 남은 시간(초) */
  timer: number;
  rand: () => number;
  seed: number;
  cx: number;
  cz: number;
  /** 도는 반지름과 그 흔들림 폭, 헤엄칠 때 높이와 그 흔들림 폭, 바닥에 누운 높이 */
  radius: number;
  sway: number;
  swimY: number;
  bob: number;
  restY: number;
  length: number;
  thick: number;
  /** 나아가는 속도 (장면 단위/초) */
  speed: number;
  /** 쉴 때 몸이 굽은 정도 (헤엄칠 때는 도는 원을 따라 굽는다) */
  restBend: number;
}
/**
 * 뱀장어 몸통 (길이 1, 머리 = +z). 둥근 머리에서 굵은 몸통을 지나 꼬리로 갈수록 가늘고 세로로 납작해진다(등·뒷지느러미).
 * 굽힘·파동은 정점 셰이더가 인스턴스마다 주므로 여기서는 곧게 만든다
 */
const eelGeometry = () => {
  const rings = 30;
  const sides = 8;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rings; i += 1) {
    const s = i / rings;
    // 머리는 둥글게 부풀고, 몸 가운데부터 꼬리 끝까지 가늘어진다
    const head = Math.sqrt(Math.max(0, 1 - ((1 - Math.min(1, s / 0.07)) ** 2)));
    const taper = 1 - (0.82 * ((Math.max(0, s - 0.35) / 0.65) ** 1.6));
    const tail = Math.max(0, s - 0.45) / 0.55;
    const tip = s > 0.97 ? (1 - s) / 0.03 : 1;
    const width = EEL.girth * head * taper * (1 - (0.55 * tail)) * tip;
    const height = EEL.girth * head * taper * (1 + (0.9 * tail)) * tip;
    for (let j = 0; j < sides; j += 1) {
      const a = (j / sides) * Math.PI * 2;
      positions.push(Math.cos(a) * width, Math.sin(a) * height, 0.5 - s);
    }
  }
  for (let i = 0; i < rings; i += 1) {
    for (let j = 0; j < sides; j += 1) {
      const a = (i * sides) + j;
      const b = (i * sides) + ((j + 1) % sides);
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
};
/**
 * 뱀장어 재질: 인스턴스 속성 aPose(진폭, 위상, 굽음, 굵기)로 정점 셰이더가 몸을 움직인다.
 * 파동은 머리에서 꼬리로 흘러가고(sin(위상 - 몸 위치)) 꼬리로 갈수록 커진다. 굽음은 몸을 도는 원(또는 쉬는 자세)에 맞춰 휜다.
 * 배 쪽은 밝게(등은 짙은 올리브, 배는 누르스름한 흰빛) 칠하고 색조는 인스턴스 색으로 한 마리씩 다르게 준다
 */
const eelMaterial = () => {
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aPose;
        varying float vEelSide;
        float eelOffset(float z, out float slope) {
          float s = 0.5 - z;
          float envelope = 0.12 + (0.88 * s * s);
          float wave = aPose.y - (s * ${ EEL.wave.toFixed(2) });
          slope = (aPose.x * ((-1.76 * s * sin(wave)) + (envelope * cos(wave) * ${ EEL.wave.toFixed(2) }))) + (aPose.z * z);
          return (aPose.x * envelope * sin(wave)) + (aPose.z * z * z * 0.5);
        }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float eelSlope;
        float eelShift = eelOffset(position.z, eelSlope);
        float eelCos = inversesqrt(1.0 + (eelSlope * eelSlope));
        float eelSin = eelSlope * eelCos;
        vEelSide = objectNormal.y;
        objectNormal = vec3((objectNormal.x * eelCos) + (objectNormal.z * eelSin), objectNormal.y, (objectNormal.z * eelCos) - (objectNormal.x * eelSin));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.xy *= aPose.w;
        transformed.x += eelShift;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vEelSide;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(2.1, 1.0, smoothstep(-0.8, 0.0, vEelSide));`);
  };
  return material;
};
/**
 * 수면 재질: 물 자체는 거의 투명하고 반사만 얹는다. 정면으로 내려다보면 속이 비치고 비스듬히 볼수록 반사가 커진다(프레넬).
 * 잔물결은 법선맵 두 장(바탕·맑은 코팅)을 서로 다른 방향으로 흘려 같은 무늬가 되풀이되어 보이지 않게 한다.
 * 반사광은 알파에 눌리지 않게 그대로 더하고(src = 1), 뒤 배경만 알파만큼 가린다. 그대로 더하는 탓에 안개색까지 더해지지 않게 안개는 끈다
 */
const waterSurfaceMaterial = (ripple: Texture, ripple2: Texture, dark: boolean) => {
  const material = new MeshPhysicalMaterial({
    color: 0x9fd6cc, roughness: 0.2, metalness: 0, ior: 1.33, clearcoat: 1, clearcoatRoughness: 0.18, envMapIntensity: dark ? 0.9 : 1.5,
    normalMap: ripple, normalScale: new Vector2(0.09, 0.09), clearcoatNormalMap: ripple2, clearcoatNormalScale: new Vector2(0.12, 0.12),
    transparent: true, opacity: 0.06, depthWrite: false, fog: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float waterFresnel = 0.02 + (0.98 * pow(1.0 - saturate(dot(geometryViewDir, geometryNormal)), 5.0));
      vec3 waterReflection = max(outgoingLight - totalDiffuse, vec3(0.0));
      outgoingLight = (totalDiffuse * diffuseColor.a) + waterReflection;
      diffuseColor.a = saturate(max(diffuseColor.a, waterFresnel));
      #include <opaque_fragment>`);
  };
  return material;
};

/** 물결 법선맵: 여러 사인파를 겹친 높이장을 법선으로 바꾼다 (이음매 없이 반복) */
const rippleNormalMap = () => {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const image = ctx.createImageData(size, size);
    const tau = Math.PI * 2;
    const heightAt = (x: number, y: number) => (Math.sin(tau * ((x * 3) + (y * 1)) / size) * 0.5)
      + (Math.sin(tau * ((x * -2) + (y * 4)) / size) * 0.35) + (Math.sin(tau * ((x * 5) - (y * 3)) / size) * 0.2);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = heightAt(x + 1, y) - heightAt(x - 1, y);
        const dy = heightAt(x, y + 1) - heightAt(x, y - 1);
        const normal = new Vector3(-dx * 2.2, -dy * 2.2, 1).normalize();
        const i = ((y * size) + x) * 4;
        image.data[i] = ((normal.x * 0.5) + 0.5) * 255;
        image.data[i + 1] = ((normal.y * 0.5) + 0.5) * 255;
        image.data[i + 2] = ((normal.z * 0.5) + 0.5) * 255;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
};
/**
 * 물속 빛무늬(커스틱): 잔물결이 모은 빛이 수조 바닥에 그리는 밝은 그물 무늬. 휜 사인 줄무늬 두 겹을 가늘게 세워 만든다 (이음매 없이 반복).
 * 수조 바닥 재질의 발광맵으로 얹어 천천히 흘린다
 */
const causticTexture = () => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const image = ctx.createImageData(size, size);
    const tau = Math.PI * 2;
    const line = (v: number) => (1 - Math.abs(Math.sin(v))) ** 5;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const u = (x / size) * tau;
        const v = (y / size) * tau;
        const light = line((u * 2) + v + (1.4 * Math.sin((u - (v * 2)) + 0.6))) + line((v * 3) - u + (1.2 * Math.sin((u * 2) + v + 2.1)));
        const i = ((y * size) + x) * 4;
        const value = Math.min(255, light * 200);
        image.data[i] = value;
        image.data[i + 1] = value;
        image.data[i + 2] = value;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(1.6, 1.6);
  return texture;
};
/**
 * 수면 거품: 넙치 수조처럼 물이 들어오는 가장자리와 가운데 배수관 둘레에 흰 거품이 몰린다.
 * 알파만 쓰는 투명 텍스처라 물 색 위에 얹는다
 */
const foamTexture = () => {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    let seed = 11;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const blob = (cx: number, cy: number, spread: number, count: number, alpha: number) => {
      for (let i = 0; i < count; i += 1) {
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * spread;
        const r = 3 + (rand() * 14);
        ctx.fillStyle = `rgba(236,240,232,${ alpha * (0.4 + (rand() * 0.6)) })`;
        ctx.beginPath();
        ctx.ellipse(cx + (Math.cos(a) * d), cy + (Math.sin(a) * d), r, r * (0.5 + rand()), rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const c = size / 2;
    // 가운데 배수관 둘레
    blob(c, c, 34, 40, 0.22);
    // 물이 떨어지는 곳(오른쪽 위)에서 원을 따라 흘러가는 거품 띠
    for (let k = 0; k < 14; k += 1) {
      const a = (-Math.PI / 4) + (k * 0.16);
      blob(c + (Math.cos(a) * c * 0.72), c + (Math.sin(a) * c * 0.72), 26 - (k * 1.4), 14 - (k * 0.8), 0.22 - (k * 0.014));
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
};

const FOV = 50;
const MIN_DISTANCE = 4;
const MAX_DISTANCE = 260;
const MAX_POLAR = (Math.PI / 2) - 0.03;
const CLICK_SLOP_PX = 4;
/** 카드 폭을 모를 때 수조를 맞출 가로 비율 */
const FIT_WIDTH_RATIO = 0.7;
/** 기본 시점이 바닥에서 올려 본 각도 (30°) */
const VIEW_ELEVATION = (30 * Math.PI) / 180;
/** 기본 시점을 줄 끝에서 화면 오른쪽(B 줄)으로 비튼 각도. 오른쪽 앞(B6)이 더 가깝고 왼쪽 앞(A1)은 조금 위로 물러난다 */
const VIEW_YAW = (5 * Math.PI) / 180;
/** 화면 맞춤에서 수조 묶음을 둘 가로 위치 (NDC, -1 왼쪽 ~ 1 오른쪽). 0 = 가운데 */
const FIT_CENTER_X = 0;
/** 화면 맞춤 뒤 카메라를 이만큼 더 물린다 (수조 둘레에 여백을 두어 양식동 전체가 한눈에 들어오게) */
const FIT_PULL_BACK = 1;
/** 이름 속 번호 (A6 → 6). 번호가 없으면 null */
const tankNumber = (name: string) => {
  const match = name.match(/(\d+)(?!.*\d)/);
  return match ? Number(match[1]) : null;
};
/** 줄 방향 중 카메라 쪽(번호가 작은 수조 쪽)의 수평 단위 벡터 */
const rowBack = (tanks: TwinTank[], turned: boolean) => {
  const axis = turned ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  // 줄 방향 좌표와 번호가 같이 커지면(양의 상관) 작은 번호가 - 쪽 끝이므로 카메라를 - 쪽에 둔다
  const numbered = tanks.map((t) => ({ at: turned ? t.y : t.x, n: tankNumber(t.name) })).filter((t): t is { at: number; n: number } => t.n !== null);
  const meanAt = numbered.reduce((sum, t) => sum + t.at, 0) / (numbered.length || 1);
  const meanN = numbered.reduce((sum, t) => sum + t.n, 0) / (numbered.length || 1);
  const trend = numbered.reduce((sum, t) => sum + ((t.at - meanAt) * (t.n - meanN)), 0);
  return axis.multiplyScalar(trend > 0 ? -1 : 1);
};
/**
 * 기본 시점 방향(목표점 → 카메라): 수조 줄이 뻗은 방향의 끝, 번호가 작은 수조(A1·A6·B1·B6 …) 쪽에서 40° 로 내려다본다.
 * 줄은 화면 안쪽으로 뻗고 작은 번호가 맨 앞에 온다. 줄 방향은 건물(Facility)이 정한 것을 따르고 수조 좌표는 바꾸지 않는다.
 */
const viewDirection = (tanks: TwinTank[], turned: boolean) => {
  const back = rowBack(tanks, turned);
  // 줄 끝에서 화면 오른쪽으로 비켜 선다 (화면 오른쪽 = 위 × 카메라 쪽)
  const right = new Vector3(0, 1, 0).cross(back);
  const ground = back.multiplyScalar(Math.cos(VIEW_YAW)).addScaledVector(right, Math.sin(VIEW_YAW));
  return ground.multiplyScalar(Math.cos(VIEW_ELEVATION)).setY(Math.sin(VIEW_ELEVATION)).normalize();
};
/** 화면 세로에서 양식동·전광판이 들어갈 범위 (-1 아래 ~ 1 위). 위쪽은 범례·보기 막대 자리를 조금 남긴다 */
const FIT_TOP = 0.8;
const FIT_BOTTOM = -0.92;
/** 건물 밖 마당이 멀리서 흐려지는 안개 색 (배경색과 같게 해 지평선이 보이지 않게 한다): 낮 = 흐린 하늘빛, 밤 = 짙은 남색 */
const HAZE = { light: 0xdde2e6, dark: 0x0b0f14 };

/**
 * 집중 보기: 내려다보는 각도(라디안, 수직에서 0.001 만 기울임 = 수조 테두리와 평행. 정확히 수직이면 화면 위쪽 방향을 정할 수 없다)와
 * 고른 수조 둘레를 담는 여유 배율 (수조 반지름의 배수)
 */
const INSPECT = { pitch: (Math.PI / 2) - 0.001, frame: 1.25 };
/** 카메라 비행 시간 */
const FLIGHT_MS = 1400;
const FIT_ITERATIONS = 16;
/** 화면 맞춤 반복에서 한 번에 고치는 비율 (거리는 배율의 제곱근만큼) */
const FIT_DAMPING = 0.5;
/** 현장 시점: 통로 위 사람 눈높이(장면 1 ≈ 2 m 이라 0.82 ≈ 1.65 m), 한 걸음, 표지판 축소 비율 */
const WALK = { eye: 0.82, overRim: 0.35, step: 0.6, wheel: 0.004, look: 0.1 };
/**
 * 순회: 눈높이(수조 테두리 위로), 화면 폭에서 멈춘 수조들이 차지하는 비율, 수조 반지름의 몇 배 뒤에 서는지, 내려다보는 기울기,
 * 곧장 걷는 시간, 다른 줄로 되돌아 걸어갈 때의 빠르기(장면 단위/초)와 가장 짧은 시간, 통로 밖으로 나가 도는 여유,
 * 배관·문틀·제어반을 흐리게 하는 정도
 */
const TOUR = { overRim: 0.95, frame: 0.8, back: 2.4, pitch: 0.14, walkMs: 1600, speed: 7, minMs: 3300, turnOut: 1.4, fade: 0.08 };
const MAX_PIXEL_RATIO = 1.8;
/** 수조 옆면 명판: 둘레 그림 폭(px, 높이는 띠의 실제 비율대로), 수조 높이에 대한 띠 높이와 가운데 자리 */
const LABEL = { width: 4096, band: 0.46, center: 0.4 };
const labelKey = (tank: TwinTank) => `${ tank.name }|${ tank.tone }`;
/**
 * 수조 표지판(3D 안의 이름판). 늘 카메라를 보는 스프라이트이고, 화면 위 이름표처럼 겹침을 피해 움직이지 않고 수조 위 기둥 끝에 붙어 있으므로
 * 시점이 바뀌어도 자리가 튀지 않는다. 크기가 월드 단위라 가까운 수조는 크게, 먼 수조는 작게 보인다.
 * overheadFrom = 카메라가 이보다 가파르게(시선 y 성분) 내려다보면 판을 수조 테두리 밖 화면 위쪽으로 비켜 세우기 시작한다 (수직이면 완전히)
 */
const SIGN = { width: 2.3, statusHeight: 0.86, gap: 0.6, canvasWidth: 420, pole: 0.022, selected: 1.25, hovered: 1.1, near: 16, minScale: 0.28, overheadFrom: 0.8 };
/**
 * 알림 보기의 팝업: 그림 1px 의 장면 크기, 글자(이름·내용 모두 같은 크기)·이름 칸 폭·줄 높이·여백.
 * 정상이 아닌 수조의 팝업은 폭(가장 긴 줄 기준)과 세우는 높이를 모두 같게 한다. loudName = 그 팝업의 이름 칸 폭.
 * 거리에 비례해 키우고 줄여(far 거리에서 1배) 앞줄과 뒷줄의 글자가 화면에서 거의 같은 크기로 보인다
 */
const POPUP = { unit: 4.1 / 760, px: 60, name: 150, loudName: 124, line: 78, pad: 10, side: 16, far: 22, farMax: 1.6 };
const SIGN_FONT = 'Pretendard, "Noto Sans KR", sans-serif';

/** 정상이 아닌 수조 팝업의 공통 그림 폭: 모든 팝업의 가장 긴 줄만큼 */
const popupCanvasWidth = (lines: string[]) => {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx || lines.length === 0) return POPUP.loudName;
  ctx.font = `800 ${ POPUP.px }px ${ SIGN_FONT }`;
  return Math.ceil(POPUP.loudName + (POPUP.side * 2) + Math.max(...lines.map((line) => ctx.measureText(line).width)));
};

/** 알림 팝업: 왼쪽 = 상태 색 칸(이름), 오른쪽 = 문제마다 한 줄. 머리 줄을 두지 않아 낮게 유지한다 (뒷줄 팝업을 덜 가리게) */
const drawPopup = (ctx: CanvasRenderingContext2D, title: string, lines: string[], color: string, ink: string, dark: boolean) => {
  const { width, height } = ctx.canvas;
  // 문제가 없으면(정상) 이름 칸이 그림 전체다
  const name = lines.length > 0 ? POPUP.loudName : width;
  ctx.beginPath();
  ctx.roundRect(5, 5, width - 10, height - 10, 18);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = dark ? '#151b22' : '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, name, height);
  ctx.restore();
  ctx.lineWidth = 8;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${ POPUP.px }px ${ SIGN_FONT }`;
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.fillText(title, name / 2, (height / 2) + 3, name - 24);
  ctx.fillStyle = dark ? '#f2f5f7' : '#1d2530';
  ctx.textAlign = 'left';
  lines.forEach((line, i) => ctx.fillText(line, name + POPUP.side, POPUP.pad + (POPUP.line * (i + 0.5)) + 3));
};

const drawSign = (ctx: CanvasRenderingContext2D, sign: TwinSign, color: string, dark: boolean) => {
  const { width, height } = ctx.canvas;
  // 글자: 바탕이 밝은 색(노랑·연두 등)이면 검정, 아니면 흰색
  const c = new Color(color);
  const ink = (0.2126 * c.r) + (0.7152 * c.g) + (0.0722 * c.b) > 0.3 ? '#1d2530' : '#ffffff';
  if (sign.popup) {
    drawPopup(ctx, sign.title, sign.popup, color, ink, dark);
    return;
  }
  const inset = 8;
  // 알약 대신 모서리가 작은 꼬리표 (설비 표찰처럼)
  const radius = height * 0.2;
  // 모든 판을 상태 색으로 채운다.
  // 흰 판 + 작은 점은 '값 없음' 처럼 보이고, 오히려 색이 찬 판이 정상처럼 읽혔다.
  // 확인할 판(정상이 아님)은 굵은 흰(어두운 모드는 검정) 테두리로 한 번 더 띄운다
  ctx.beginPath();
  ctx.roundRect(inset, inset, width - (inset * 2), height - (inset * 2), radius - inset);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = sign.loud ? 10 : 4;
  ctx.strokeStyle = sign.loud ? (dark ? '#05080b' : '#ffffff') : `#${ new Color(color).multiplyScalar(0.6).getHexString() }`;
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const fit = (text: string, weight: number, size: number, max: number) => {
    let px = size;
    ctx.font = `${ weight } ${ px }px ${ SIGN_FONT }`;
    while (px > 28 && ctx.measureText(text).width > max) {
      px -= 4;
      ctx.font = `${ weight } ${ px }px ${ SIGN_FONT }`;
    }
  };
  fit(sign.title, 800, 96, width - 70);
  ctx.fillText(sign.title, width / 2, (height / 2) + 4);
};

/** 범례로 고르지 않은 수조의 불투명도 */
const FOCUS_FADE = 0.15;

const PULSE_HZ: Record<string, number> = { CRITICAL: 1.2, MAJOR: 0.8, MINOR: 0.5, WARNING: 0.3 };

/** 모양별 몸통: 원기둥 분할 수와 회전으로 네 모양을 한 코드로 만든다 */
const SHAPE: Record<TwinShape, { radius: number; segments: number; rotation: number }> = {
  cylinder: { radius: RADIUS, segments: 48, rotation: 0 },
  hexagon: { radius: RADIUS, segments: 6, rotation: 0 },
  box: { radius: RADIUS * Math.SQRT2 * 0.85, segments: 4, rotation: Math.PI / 4 },
  'frp-round': { radius: RADIUS * 0.94, segments: 48, rotation: 0 },
};

// Tailwind v4 토큰은 oklch 라 three 의 Color 가 못 읽어서 캔버스에 칠해 sRGB 로 바꾼다.
const cssColor = (name: string): Color => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!value || !ctx) return new Color('#808080');
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
};

const flatRing = (inner: number, outer: number) => {
  const geometry = new RingGeometry(inner, outer, 64);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
};

/** 다각형 수조(육각·사각)는 면마다 법선을 끊어 모서리가 또렷하게 선다 (원기둥은 매끈하게 둔다) */
const crease = <T extends BufferGeometry>(geometry: T, segments: number) => (segments > 8 ? geometry : toCreasedNormals(geometry, Math.PI / 4));

const prismGeometry = (shape: TwinShape, inset: number, openEnded = false) => {
  const { radius, segments, rotation } = SHAPE[shape];
  const geometry = new CylinderGeometry(radius * inset, radius * inset, 1, segments, 1, openEnded);
  geometry.rotateY(rotation);
  return crease(geometry, segments);
};

/** 수조를 두르는 둥근 고리(노란 테두리·보강 띠). 다각형 수조는 같은 수의 마디로 꺾는다 (토러스 0° 꼭짓점이 +x 라 90° 돌려 원기둥 꼭짓점과 맞춘다) */
const hoopGeometry = (shape: TwinShape, inset: number, tube: number) => {
  const { radius, segments, rotation } = SHAPE[shape];
  return crease(new TorusGeometry(radius * inset, tube, 12, segments).rotateX(Math.PI / 2).rotateY(rotation + (Math.PI / 2)), segments);
};

const perShape = <T>(make: (shape: TwinShape) => T): Record<TwinShape, T> => ({
  cylinder: make('cylinder'), hexagon: make('hexagon'), box: make('box'), 'frp-round': make('frp-round'),
});

export const bodyHeight = (heightRatio: number) => Math.min(2, Math.max(0.1, heightRatio)) * DIAMETER;

/** 수조 3D 장면. React 밖에서 three.js 객체의 수명을 맡고, 화면 좌표는 onFrame 으로 넘긴다. WebGL 을 못 쓰면 생성자가 던진다. */
export class TwinScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly resize: ResizeObserver;
  private readonly tankRoot = new Group();
  private readonly signRoot = new Group();
  /** 내용별 표지판 텍스처 (30초 갱신 때 내용이 같으면 다시 그리지 않는다) */
  private signTextures = new Map<string, { texture: CanvasTexture; material: SpriteMaterial; screen: MeshBasicMaterial }>();
  /** 수조 id → 표지판 텍스처 키 (제어반 화면이 같은 그림을 쓴다) */
  private signKeys = new Map<number, string>();
  /** home = 기둥 끝 자리, reach = 위에서 볼 때 비켜 세울 거리 */
  private signs = new Map<number, { sprite: Sprite; width: number; height: number; popup: boolean; home: Vector3; reach: number }>();
  private facility: Facility | null = null;
  private facilityKey = '';
  private readonly sun: DirectionalLight;
  /** 주광 반대쪽에서 그늘을 푸르스름하게 채우는 보조광 (그림자 없음) */
  private readonly fill = new DirectionalLight(0xc4d6ff, 0.4);
  private readonly ambient = new AmbientLight(0xffffff, 0.35);
  private readonly sky = new HemisphereLight(0xf2f6fc, 0x2b2f35, 0.7);
  private readonly environment: Texture;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly vignette = new ShaderPass(vignetteShader);
  private readonly ripple = rippleNormalMap();
  /** 수면 맑은 코팅용 두 번째 잔물결 (같은 그림을 다른 배율·방향으로 흘린다) */
  private readonly ripple2 = this.ripple.clone();
  private readonly caustic = causticTexture();
  private readonly foam = foamTexture();
  /** 수조 옆면(PVC 타포린·이음·물때)과 스테인리스 기둥의 헤어라인 */
  private readonly tankWall = tankWallSurface();
  private readonly brushed = brushedRoughness();
  private fish: InstancedMesh | null = null;
  private highlighted: number | null = null;
  /** 테마와 상태 색(앱 CSS 토큰을 풀어 낸 값). 표지판이 쓴다 */
  private palette: { dark: boolean; tone: Record<string, string> } = { dark: false, tone: {} };
  private eels: Eel[] = [];
  /** 뱀장어 헤엄에 쓰는 누적 시간과 직전 프레임 시각(초) */
  private swimTime = 0;
  private lastTick = performance.now() / 1000;
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private readonly anchors = new Map<number, TwinAnchor>();
  private readonly geometry = {
    // 몸통은 위가 열린 바깥 벽(body)과 안쪽 벽(liner)을 따로 그려 벽 두께를 주고, 그 사이는 테두리(rim)가 덮는다. 클릭 판정은 보이지 않는 닫힌 기둥(hit)으로 한다
    body: perShape((shape) => prismGeometry(shape, 1, true)),
    liner: perShape((shape) => prismGeometry(shape, 1 - WALL, true)),
    hit: perShape((shape) => prismGeometry(shape, 1)),
    // 안쪽을 채우는 기둥: 높이를 눌러 바닥판·수면·물속 흡수층으로 쓴다
    water: perShape((shape) => prismGeometry(shape, 1 - WALL - 0.006)),
    band: perShape((shape) => prismGeometry(shape, 1.006, true)),
    rim: perShape((shape) => hoopGeometry(shape, 1 - (WALL / 2), RIM_TUBE)),
    // 테두리 아래 보강 띠와 바닥 받침
    hoop: perShape((shape) => hoopGeometry(shape, 1, RADIUS * 0.016)),
    skirt: perShape((shape) => prismGeometry(shape, 1.015)),
    pipe: new CylinderGeometry(0.045, 0.045, 1, 16),
    elbow: new SphereGeometry(0.052, 14, 10),
    collar: new CylinderGeometry(0.058, 0.058, 0.07, 16),
    signPole: new CylinderGeometry(SIGN.pole, SIGN.pole, 1, 8),
    standpipe: new CylinderGeometry(0.1, 0.1, 1, 24),
    cap: new CylinderGeometry(0.118, 0.118, 0.05, 24),
    foam: new CircleGeometry(RADIUS * 0.9, 48).rotateX(-Math.PI / 2),
    bucket: new CylinderGeometry(0.15, 0.12, 0.3, 16),
    // 정량 펌프: 눕힌 파란 모터 + 흰 펌프 머리
    pumpMotor: new CylinderGeometry(0.06, 0.06, 0.18, 16).rotateZ(Math.PI / 2),
    pumpHead: new BoxGeometry(0.09, 0.11, 0.1),
    // 볼 밸브: 흰 몸통 + 빨간 손잡이
    ballValve: new CylinderGeometry(0.065, 0.065, 0.12, 14),
    handle: new BoxGeometry(0.16, 0.025, 0.04),
    // 수질 센서 케이블: 테두리에서 위로 살짝 휘었다가 물속으로 늘어진다 (높이 1 기준, 수조 높이로 늘린다)
    cable: new TubeGeometry(new CatmullRomCurve3([
      new Vector3(0, 0, 0), new Vector3(-0.08, 0.12, 0), new Vector3(-0.22, 0.05, 0.04), new Vector3(-0.3, -0.35, 0.08), new Vector3(-0.34, -0.7, 0.02),
    ]), 24, 0.012, 6, false),
    beacon: new CylinderGeometry(0.055, 0.065, 0.13, 16),
    // 현장 축척으로 수조가 거의 붙어 있어 고리는 몸통에 바짝 두른다 (이웃 수조 바닥까지 번지지 않게)
    selection: flatRing(RADIUS * 1.2, RADIUS * 1.26),
    // 바닥 고리는 알림 상태 하나만 둔다 (연결 상태·그룹 색 고리는 없앴다). 맥동해 8% 커져도 선택 고리 안쪽
    halo: flatRing(RADIUS * 1.02, RADIUS * 1.1),
  };
  private materials = new Map<string, Material>();
  private readonly labels = new Map<string, { texture: CanvasTexture; material: MeshBasicMaterial }>();
  private groups = new Map<number, Group>();
  private halos: { mesh: Mesh; hz: number }[] = [];
  private waters: { surface: Mesh; foam: Mesh; height: number; phase: number }[] = [];
  private beacons: { material: MeshStandardMaterial; hz: number }[] = [];
  private tanks: TwinTank[] = [];
  private selected: number | null = null;
  private hovered: number | null = null;
  private down: { x: number; y: number } | null = null;
  /** 카메라 비행: 시작·끝 위치와 목표점, 시작 시각 */
  private flight: { from: Vector3; fromTarget: Vector3; to: Vector3; toTarget: Vector3; start: number; ms: number; move?: (k: number) => void; done?: () => void } | null = null;
  private frame = 0;
  private walking = false;
  /** 집중 보기 중인 수조와, 끝나면 돌아갈 시점 */
  private inspected: number | null = null;
  private returnPose: { position: Vector3; target: Vector3; walking: boolean; autoRotate: boolean } | null = null;
  /** 사용자가 H 로 표지판을 숨겼는지 (집중 보기와 따로 기억한다) */
  private signsOn = true;
  /** 범례로 고른 수조. null 이면 모두 또렷하게, 아니면 나머지 수조를 흐리게 그린다 */
  private focus: Set<number> | null = null;
  /** 흐리게 그릴 때 쓰는 재질 사본 (원래 재질 → 반투명 사본). 다시 그릴 때마다 비운다 */
  private readonly faded = new Map<Material, Material>();
  private tourLook = false;
  /** 배경(안개색) */
  private haze = new Color(HAZE.light);
  /** 건물 긴 변 (안개 거리 기준) */
  private hallSpan = 40;

  constructor(private readonly host: HTMLElement, private readonly handlers: TwinHandlers, private readonly reducedMotion: boolean) {
    this.renderer = new WebGLRenderer({ antialias: true });
    this.camera = new PerspectiveCamera(FOV, 1, 0.1, 3000);
    this.camera.position.set(0, 22, 30);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    // 실내 조명 느낌: 색을 틀지 않는 중립 톤매핑(상태 색이 토큰 색 그대로 보인다) + 부드러운 그림자 + 실내 환경맵 반사(스테인리스·물·에폭시 바닥)
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    const pmrem = new PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = 0.7;
    // 후처리: 장면 → 빛 번짐 → 가장자리 어둡게 → 톤매핑·색공간 출력. 렌더 타깃에 MSAA(samples 4)를 줘 계단 현상을 막는다
    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.vignette);
    this.composer.addPass(new OutputPass());
    this.ripple2.repeat.set(3.4, 3.4);
    this.ripple2.rotation = 1.1;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = MIN_DISTANCE;
    this.controls.maxDistance = MAX_DISTANCE;
    this.controls.maxPolarAngle = MAX_POLAR;
    // 휠은 페이지 스크롤에 두고 확대·축소는 Shift+휠(컴포넌트)로만 한다.
    this.controls.enableZoom = false;
    this.controls.addEventListener('start', () => {
      this.flight = null;
      this.handlers.onInteract?.();
    });

    // 천장 LED 를 흉내 낸 위쪽 빛: 거의 수직으로 내리쬐는 따뜻한 주광 + 반대쪽 푸른 보조광 + 짙은 바닥이 되비치는 반구광
    this.sun = new DirectionalLight(0xfff6ea, 1.7);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.ambient, this.sky, this.sun, this.sun.target, this.fill, this.fill.target, this.tankRoot, this.signRoot);
    this.applyTheme();

    this.resize = new ResizeObserver(() => this.syncSize());
    this.resize.observe(host);
    this.syncSize();

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.frame = requestAnimationFrame(this.tick);
  }

  /** 앱 테마 색으로 재질을 다시 만든다. 다크 모드 전환 때도 부른다 */
  applyTheme() {
    this.disposeMaterials();
    const dark = document.documentElement.classList.contains('dark');
    const haze = new Color(dark ? HAZE.dark : HAZE.light);
    this.haze = haze;
    this.scene.background = haze;
    this.scene.fog = new Fog(haze, 40, 160);
    this.facility?.setNight(dark);
    // 다크 모드 = 야간 실내: 조명을 낮춰 경광등·제어반 화면·표지판이 더 또렷하게 빛나게 한다
    this.sun.intensity = dark ? 0.75 : 1.7;
    this.fill.intensity = dark ? 0.18 : 0.4;
    this.vignette.uniforms.strength.value = dark ? VIGNETTE.dark : VIGNETTE.light;
    this.ambient.intensity = dark ? 0.15 : 0.35;
    this.sky.intensity = dark ? 0.35 : 0.7;
    this.scene.environmentIntensity = dark ? 0.35 : 0.7;
    const add = (key: string, material: Material) => this.materials.set(key, material);
    // 알림 고리: 중요도별 색, 알림이 없으면 '정상' 초록
    const severityColor: Record<string, string> = { CRITICAL: '--bg-danger-bold', MAJOR: '--chart-risk-2', MINOR: '--bg-warning-bold', WARNING: '--bg-info-bold', NORMAL: '--bg-success-bold' };
    // 표지판도 3D·화면 칩과 같은 토큰 색을 쓴다 (상태 색이 곳마다 달라 보이지 않게)
    this.palette = { dark, tone: Object.fromEntries(Object.entries(severityColor).map(([tone, token]) => [tone, `#${ cssColor(token).getHexString() }`])) };
    Object.entries(severityColor).forEach(([severity, token]) => {
      add(`halo:${ severity }`, new MeshBasicMaterial({ color: cssColor(token), side: DoubleSide, transparent: true, opacity: 0.5, depthWrite: false }));
    });
    add('signPole', new MeshStandardMaterial({ color: 0xa7b0b8, roughness: 0.6, roughnessMap: this.brushed, metalness: 0.7 }));
    // 수조 바깥 면: 옅은 진회색 PVC 타포린에 얇은 코팅 광택
    add('tankBody', new MeshPhysicalMaterial({
      map: this.tankWall.map, normalMap: this.tankWall.normalMap, normalScale: new Vector2(0.3, 0.3), roughness: 0.7, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.45,
    }));
    // 안쪽 면(벽·물 없는 바닥)과 바닥 받침·보강 띠
    add('tankLiner', new MeshStandardMaterial({ color: TANK_LINER_COLOR, roughness: 0.7, side: DoubleSide }));
    add('tankTrim', new MeshStandardMaterial({ color: 0x4b5158, roughness: 0.5, metalness: 0.35 }));
    // 노란 테두리: 고무 코팅된 둥근 관 (반들거리되 금속감 없이)
    add('tankRim', new MeshPhysicalMaterial({ color: RIM_COLOR, roughness: 0.34, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.2 }));
    // 물: 반사만 얹는 수면 + 깊이만큼 겹치는 흡수층 + 바닥에 어른거리는 빛무늬. 상태 색은 입히지 않는다
    add('water', waterSurfaceMaterial(this.ripple, this.ripple2, dark));
    add('waterLayer', new MeshBasicMaterial({
      color: new Color(WATER.tint).multiplyScalar(dark ? WATER.night : 1), transparent: true, opacity: WATER.layerOpacity, depthWrite: false,
    }));
    add('tankFloor', new MeshStandardMaterial({
      color: TANK_LINER_COLOR, roughness: 0.8, emissive: 0xd4f2ea, emissiveMap: this.caustic, emissiveIntensity: dark ? 0.06 : 0.14,
    }));
    add('foam', new MeshStandardMaterial({ map: this.foam, transparent: true, roughness: 0.9, depthWrite: false }));
    add('fish', eelMaterial());
    add('bucket', new MeshStandardMaterial({ color: 0x1f5fc4, roughness: 0.45 }));
    add('pvc', new MeshPhysicalMaterial({ color: 0xf2f3f1, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.2 }));
    add('valve', new MeshStandardMaterial({ color: 0x1f56c8, roughness: 0.35, metalness: 0.1 }));
    add('handle', new MeshStandardMaterial({ color: 0xd7261e, roughness: 0.35 }));
    add('cable', new MeshStandardMaterial({ color: 0x1b6fd8, roughness: 0.4 }));
    add('beacon', new MeshStandardMaterial({ color: 0xd8262d, emissive: 0xff2a2a, emissiveIntensity: 0.15, roughness: 0.3, transparent: true, opacity: 0.92 }));
    add('hit', new MeshBasicMaterial({ visible: false }));
    add('selection', new MeshBasicMaterial({ color: cssColor('--border-focus-ring'), side: DoubleSide, transparent: true, opacity: 0.95, depthWrite: false }));
    // 가리킨 수조: 선택 고리와 같은 자리에 옅게 (클릭할 수 있다는 단서)
    add('hover', new MeshBasicMaterial({ color: cssColor('--border-focus-ring'), side: DoubleSide, transparent: true, opacity: 0.4, depthWrite: false }));
    this.disposeLabels();
    this.setTanks(this.tanks);
    this.applyTourLook();
  }

  setTanks(tanks: TwinTank[]) {
    this.tanks = tanks;
    this.tankRoot.clear();
    this.groups.clear();
    this.halos = [];
    this.waters = [];
    this.beacons = [];
    tanks.forEach((tank) => this.tankRoot.add(this.buildTank(tank)));
    this.buildSigns();
    this.buildFacility();
    this.paintScreens();
    this.buildFish();
    if (this.inspected !== null && !tanks.some((t) => t.id === this.inspected)) this.endInspect(true);
    this.applyIsolation();
    const labels = new Set(tanks.map(labelKey));
    [...this.labels.keys()].filter((key) => !labels.has(key)).forEach((key) => this.disposeLabel(key));
    for (const id of this.anchors.keys()) if (!this.groups.has(id)) this.anchors.delete(id);
    this.setSelected(this.selected);
  }

  setSelected(id: number | null) {
    this.selected = id;
    this.syncRings();
  }

  /** 가리킨 수조(3D·표지판)를 수조 바닥 고리와 표지판 크기로 표시한다 */
  setHighlighted(id: number | null) {
    this.highlighted = id;
    this.syncRings();
  }

  private syncRings() {
    this.groups.forEach((group, groupId) => {
      const selection = group.getObjectByName('selection');
      // 집중 보기는 그 수조를 바로 위에서 가운데에 두므로 선택 고리를 따로 그리지 않는다
      if (selection) selection.visible = groupId === this.selected && this.inspected === null;
      const hover = group.getObjectByName('hover');
      if (hover) hover.visible = groupId === this.highlighted && groupId !== this.selected;
    });
    this.scaleSigns();
  }

  /**
   * 표지판 크기: 고른·가리킨 수조는 조금 키우고, 카메라에 가까운 판은 줄인다.
   * 표지판은 장면 크기가 고정이라 가까이 다가가면(확대·현장 시점) 화면을 덮었다. 거리 SIGN.near 안쪽부터 비례해 줄인다
   */
  private scaleSigns() {
    const at = new Vector3();
    // 위에서 내려다볼수록(집중 보기 등) 판을 화면 위쪽 테두리 바깥으로 비켜 세운다. 기둥 끝 그대로면 판이 자기 수조를 덮는다
    const look = this.camera.getWorldDirection(new Vector3());
    const overhead = Math.min(1, Math.max(0, (-look.y - SIGN.overheadFrom) / (1 - SIGN.overheadFrom)));
    const screenUp = new Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).setY(0);
    if (screenUp.lengthSq() > 1e-6) screenUp.normalize();
    this.signs.forEach(({ sprite, width, height, popup, home, reach }, id) => {
      sprite.position.copy(home).addScaledVector(screenUp, reach * overhead);
      let k = 1;
      if (id === this.highlighted) k = SIGN.hovered;
      if (id === this.selected) k = SIGN.selected;
      sprite.renderOrder = k > 1 ? 8 : 6;
      const distance = sprite.getWorldPosition(at).distanceTo(this.camera.position);
      const [full, max] = popup ? [POPUP.far, POPUP.farMax] : [SIGN.near, 1];
      const near = Math.min(max, Math.max(SIGN.minScale, distance / full));
      sprite.scale.set(width * k * near, height * k * near, 1);
    });
  }

  /** 수조마다 테두리 위로 세운 가는 기둥 + 이름판(늘 카메라를 보는 스프라이트) */
  private buildSigns() {
    this.signRoot.clear();
    this.signs.clear();
    this.signKeys.clear();
    const used = new Set<string>();
    const bodyTop = (tank: TwinTank) => bodyHeight(tank.heightRatio) * tank.scale;
    const loud = this.tanks.filter((tank) => tank.sign.loud);
    const loudWidth = popupCanvasWidth(loud.flatMap((tank) => tank.sign.popup ?? []));
    const loudTop = Math.max(0, ...loud.map(bodyTop));
    this.tanks.forEach((tank) => {
      const { sign } = tank;
      const color = this.palette.tone[sign.key];
      // 알림 팝업은 문제 줄 수만큼 높다
      const popup = sign.popup !== null;
      const popupWidth = sign.loud ? loudWidth : POPUP.name;
      const canvasWidth = popup ? popupWidth : SIGN.canvasWidth;
      const canvasHeight = sign.popup ? (POPUP.pad * 2) + (POPUP.line * Math.max(1, sign.popup.length)) : Math.round((SIGN.canvasWidth * SIGN.statusHeight) / SIGN.width);
      const unit = popup ? POPUP.unit : SIGN.width / SIGN.canvasWidth;
      const width = canvasWidth * unit;
      const height = canvasHeight * unit;
      const key = `${ sign.title }|${ sign.popup?.join(',') }|${ sign.loud }|${ canvasWidth }|${ color }|${ this.palette.dark }`;
      used.add(key);
      let entry = this.signTextures.get(key);
      if (!entry) {
        const canvas = document.createElement('canvas');
        canvas.width = canvasWidth;
        canvas.height = canvasHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) drawSign(ctx, sign, color, this.palette.dark);
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        // 레일·배관에 가려 글자가 잘리지 않게 깊이 검사 없이 맨 위에 그린다 (자리는 여전히 3D 에 고정. 겹치면 가까운 판이 위)
        entry = {
          texture,
          material: new SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false, fog: false }),
          // 현장 제어반 화면: 같은 그림을 스스로 빛나는 화면처럼 (톤매핑에 눌리지 않게 조금 밝힌다)
          screen: new MeshBasicMaterial({ map: texture, color: new Color(1.5, 1.5, 1.5) }),
        };
        this.signTextures.set(key, entry);
      }
      // 정상이 아닌 수조의 팝업은 같은 높이에 나란히 세운다
      const top = bodyTop(tank);
      const stand = popup && sign.loud ? (loudTop - top) + SIGN.gap : SIGN.gap;
      const pole = new Mesh(this.geometry.signPole, this.material('signPole'));
      pole.scale.y = stand;
      pole.position.set(tank.x, top + (stand / 2), tank.y);
      const sprite = new Sprite(entry.material);
      sprite.name = 'sign';
      sprite.userData = { id: tank.id };
      // 아래 가운데를 기둥 끝에 맞춘다
      sprite.center.set(0.5, 0);
      sprite.position.set(tank.x, top + stand, tank.y);
      sprite.scale.set(width, height, 1);
      sprite.renderOrder = 6;
      this.signRoot.add(pole, sprite);
      // 비켜 세울 거리: 수조 바깥 테두리 조금 너머
      this.signs.set(tank.id, { sprite, width, height, popup, home: sprite.position.clone(), reach: SHAPE[tank.shape].radius * tank.scale * 1.08 });
      this.signKeys.set(tank.id, key);
    });
    [...this.signTextures.keys()].filter((key) => !used.has(key)).forEach((key) => this.disposeSignTexture(key));
  }

  private disposeSignTexture(key: string) {
    const entry = this.signTextures.get(key);
    entry?.texture.dispose();
    entry?.material.dispose();
    entry?.screen.dispose();
    this.signTextures.delete(key);
  }

  /** 범례로 고른 수조만 또렷하게 (ids = null 이면 모두) */
  setFocus(ids: number[] | null) {
    this.focus = ids === null ? null : new Set(ids);
    // 바닥 상태 고리를 다시 맞춘 뒤 흐리게 한다 (applyIsolation 이 applyFocus 를 부른다)
    this.applyIsolation();
  }

  /** 고르지 않은 수조(몸통·장비·표지판)는 반투명 사본 재질로 바꿔 흐리게, 그 안의 뱀장어와 바닥 고리는 숨긴다 */
  private applyFocus() {
    this.disposeFaded();
    const fade = (material: Material) => {
      let copy = this.faded.get(material);
      if (!copy) {
        copy = material.clone();
        // 물·뱀장어처럼 셰이더를 고친 재질은 clone 이 고친 부분을 옮기지 않는다
        copy.onBeforeCompile = material.onBeforeCompile;
        copy.customProgramCacheKey = material.customProgramCacheKey;
        Object.assign(copy, { transparent: true, opacity: Math.min(copy.opacity, FOCUS_FADE), depthWrite: false });
        this.faded.set(material, copy);
      }
      return copy;
    };
    const swap = (object: Mesh | Sprite, dim: boolean) => {
      const base = (object.userData.baseMaterial ?? object.material) as Material;
      object.userData.baseMaterial = base;
      object.material = dim && base.visible ? fade(base) : base;
    };
    const dimmed = (id: number) => this.isDimmed(id);
    this.groups.forEach((group, id) => {
      group.traverse((object) => {
        if (object instanceof Mesh) swap(object, dimmed(id));
      });
      // 흐린 수조의 맥동하는 상태 고리는 숨긴다 (흐려도 빨간 고리가 눈을 끈다)
      const halo = group.getObjectByName('halo');
      if (halo && dimmed(id)) halo.visible = false;
    });
    this.signs.forEach(({ sprite }, id) => swap(sprite, dimmed(id)));
    this.poseFish();
  }

  private isDimmed(id: number) {
    return this.focus !== null && !this.focus.has(id) && id !== this.inspected;
  }

  private disposeFaded() {
    this.faded.forEach((material) => material.dispose());
    this.faded.clear();
  }

  /** 수조 표지판 보이기 (H 로 화면 글자를 숨길 때 함께 숨긴다) */
  setSignsVisible(on: boolean) {
    this.signsOn = on;
    this.signRoot.visible = on;
  }

  /**
   * 보이는 수조가 모두 화면 안에 들어오도록 카메라를 옮긴다. widthRatio = 가로 여유 비율, inset = 왼쪽 패널이 가린 비율.
   * 비스듬한 시점에서는 앞줄이 크고 아래로 내려가므로, 수조 모서리를 실제로 화면에 투영해 거리와 중심을 맞춘다.
   */
  fitAll(widthRatio = FIT_WIDTH_RATIO, inset = 0, animate = false) {
    this.endInspect(false);
    this.setWalk(false);
    this.syncSize();
    this.applyPose(this.fitPose(this.tanks, this.hallPoints(), widthRatio, inset, FIT_PULL_BACK), animate);
  }

  /**
   * 순회에서 차례로 멈출 곳: 그룹마다(A → B) 번호가 작은 쪽부터, 통로를 사이에 두고 나란한 수조를 한 곳으로 묶는다.
   * 묶음 안은 걷는 사람이 볼 때 왼쪽부터 (A1 왼쪽, A6 오른쪽)
   */
  tourStops(): number[][] {
    const { back, right } = this.tourAxes();
    const along = (t: TwinTank) => -((t.x * back.x) + (t.y * back.z));
    const side = (t: TwinTank) => (t.x * right.x) + (t.y * right.z);
    const byName = (a: TwinTank, b: TwinTank) => a.name.localeCompare(b.name, 'ko', { numeric: true });
    const groups = new Map<string, TwinTank[]>();
    [...this.tanks].sort(byName).forEach((t) => groups.set(t.group, [...(groups.get(t.group) ?? []), t]));
    return [...groups.values()].flatMap((members) => {
      const stops: TwinTank[][] = [];
      [...members].sort((a, b) => along(a) - along(b)).forEach((t) => {
        const stop = stops[stops.length - 1];
        if (stop && along(t) - along(stop[0]) < SHAPE[t.shape].radius * t.scale) stop.push(t);
        else stops.push([t]);
      });
      return stops.map((stop) => stop.sort((a, b) => side(a) - side(b)).map((t) => t.id));
    });
  }

  /** 걷는 사람 기준: 뒤(번호가 작은 수조 쪽)와 오른쪽 */
  private tourAxes() {
    const back = rowBack(this.tanks, this.facility?.turned ?? false);
    return { back, right: new Vector3(0, 1, 0).cross(back) };
  }

  /** 순회: 사람 눈높이로 그 수조들 앞까지 걸어가 좌우에 함께 담는다. 도착하면 onArrive */
  tourTo(ids: number[], onArrive: () => void) {
    const stop = this.tanks.filter((t) => ids.includes(t.id));
    if (stop.length === 0) return;
    this.endInspect(false);
    this.syncSize();
    const { back, right } = this.tourAxes();
    const reach = (t: TwinTank) => SHAPE[t.shape].radius * t.scale;
    const side = (t: TwinTank) => (t.x * right.x) + (t.y * right.z);
    const left = Math.min(...stop.map((t) => side(t) - reach(t)));
    const far = Math.max(...stop.map((t) => side(t) + reach(t)));
    const depth = stop.reduce((sum, t) => sum + (t.x * back.x) + (t.y * back.z), 0) / stop.length;
    const eye = Math.max(WALK.eye, Math.max(...stop.map((t) => bodyHeight(t.heightRatio) * t.scale)) + TOUR.overRim);
    // 수조들의 바깥 테두리가 화면 폭의 TOUR.frame 안에 들어오는 거리
    const tan = Math.tan((FOV * Math.PI) / 360);
    const distance = Math.max((far - left) / 2 / (tan * this.camera.aspect * TOUR.frame), Math.max(...stop.map(reach)) * TOUR.back, MIN_DISTANCE + 0.5);
    const toTarget = right.clone().multiplyScalar((left + far) / 2).addScaledVector(back, depth).setY(eye - (distance * TOUR.pitch));
    const to = toTarget.clone().addScaledVector(back, distance).setY(eye);
    // 같은 통로면 곧장 걷고, 다른 줄이면(A11 → B1 등) 온 길을 되돌아 나가 그 줄 앞으로 돌아 들어간다. 위에서 내려올 때는 곧장 온다
    const from = this.camera.position.clone();
    const aside = Math.abs(to.clone().sub(from).dot(right));
    if (from.y > eye * 2 || aside < (far - left) / 2) {
      this.flyTo(to, toTarget, { ms: TOUR.walkMs, done: onArrive });
      return;
    }
    const front = Math.max(to.dot(back), from.dot(back)) + TOUR.turnOut;
    const corner = (p: Vector3) => p.clone().addScaledVector(back, front - p.dot(back));
    const { move, length } = this.walkAround([from, corner(from), corner(to), to], this.controls.target.clone(), toTarget);
    this.flyTo(to, toTarget, { ms: Math.max(TOUR.minMs, (length / TOUR.speed) * 1000), move, done: onArrive });
  }

  /**
   * 꺾인 길을 사람처럼 걷는다: 멈춰 선 채 돌아서기 시작해 걸으면서 앞을 보다가, 길 중반부터 다음에 볼 수조를 바라본다.
   * 방향(yaw)을 미리 촘촘히 구해 이어 붙이고(180° 에서 튀지 않게) 이웃끼리 평균 내 부드럽게 돈다
   */
  private walkAround(points: Vector3[], fromTarget: Vector3, toTarget: Vector3) {
    const path = new CatmullRomCurve3(points, false, 'centripetal');
    const yawOf = (v: Vector3) => Math.atan2(v.x, v.z);
    const smooth = (x: number) => {
      const t = Math.min(1, Math.max(0, x));
      return t * t * (3 - (2 * t));
    };
    const [start, end] = [points[0], points[points.length - 1]];
    const progress = (k: number) => smooth((k - 0.08) / 0.92);
    const samples = 120;
    const yaws: number[] = [];
    for (let i = 0; i <= samples; i += 1) {
      const k = i / samples;
      let yaw = yawOf(path.getTangentAt(progress(k)));
      if (i === 0) yaw = yawOf(fromTarget.clone().sub(start));
      // 길 중반부터는 빈 마당 대신 다음에 볼 수조 쪽을 바라보며 걷는다
      if (progress(k) > 0.45) yaw = yawOf(toTarget.clone().sub(path.getPointAt(progress(k))));
      const before = yaws[i - 1] ?? yaw;
      yaws.push(yaw + (Math.round((before - yaw) / (Math.PI * 2)) * Math.PI * 2));
    }
    const at = (i: number) => yaws[Math.min(samples, Math.max(0, i))];
    for (let pass = 0; pass < 3; pass += 1) {
      const soft = yaws.map((yaw, i) => {
        // 양 끝으로 갈수록 폭을 줄여 처음과 마지막 시선은 그대로 둔다
        const half = Math.min(9, i, samples - i);
        let sum = 0;
        for (let d = -half; d <= half; d += 1) sum += at(i + d);
        return half === 0 ? yaw : sum / ((half * 2) + 1);
      });
      soft.forEach((yaw, i) => {
        yaws[i] = yaw;
      });
    }
    const lookFrom = { flat: Math.hypot(fromTarget.x - start.x, fromTarget.z - start.z), drop: fromTarget.y - start.y };
    const lookTo = { flat: Math.hypot(toTarget.x - end.x, toTarget.z - end.z), drop: toTarget.y - end.y };
    const move = (k: number) => {
      const p = path.getPointAt(progress(k));
      const s = k * samples;
      const i = Math.floor(s);
      const yaw = at(i) + ((at(i + 1) - at(i)) * (s - i));
      const flat = lookFrom.flat + ((lookTo.flat - lookFrom.flat) * k);
      const drop = lookFrom.drop + ((lookTo.drop - lookFrom.drop) * k);
      this.camera.position.copy(p);
      this.controls.target.set(p.x + (Math.sin(yaw) * flat), p.y + drop, p.z + (Math.cos(yaw) * flat));
    };
    return { move, length: path.getLength() };
  }

  /** 순회 모습: 배관·문틀·제어반(과 수조에 달린 흰 배관)을 흐리게 해 수조만 또렷하게 */
  setTourLook(on: boolean) {
    this.tourLook = on;
    this.applyTourLook();
  }

  private applyTourLook() {
    const on = this.tourLook;
    this.facility?.setFaded(on, TOUR.fade);
    ['pvc', 'valve', 'handle', 'cable'].forEach((key) => {
      const material = this.materials.get(key);
      if (!material) return;
      Object.assign(material, { transparent: on, opacity: on ? TOUR.fade : 1, depthWrite: !on });
      material.needsUpdate = true;
    });
    this.applyFocus();
  }

  private applyPose({ position, target }: { position: Vector3; target: Vector3 }, animate: boolean) {
    if (animate) {
      this.flyTo(position, target);
      return;
    }
    this.flight = null;
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    this.controls.update();
  }

  /**
   * tanks 와 extra 점들이 화면에 들어오는 카메라 자리를 구한다 (카메라는 원래 자리로 되돌려 둔다).
   * inset = 왼쪽 패널이 가린 화면 폭 비율, pullBack = 맞춘 뒤 더 물리는 배율
   */
  private fitPose(tanks: TwinTank[], extra: Vector3[], widthRatio: number, inset: number, pullBack: number) {
    const from = { position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone() };
    // inset = 왼쪽 수조 목록 패널이 가린 화면 폭 비율. 남은 폭에 맞추고 그 가운데(NDC x = inset)에 둔다.
    // 가운데를 FIT_CENTER_X 만큼 옆으로 옮기므로, 옮긴 쪽 끝이 화면 끝에 붙거나 넘지 않게 폭을 그만큼 줄인다 (끝에 4% 여유)
    const fitRatio = Math.min(widthRatio * (1 - inset), 0.96 - Math.abs(inset + FIT_CENTER_X));
    const reach = (t: TwinTank) => Math.max(2, TANK_FOOTPRINT * t.scale);
    const [minX, maxX] = tanks.length ? [Math.min(...tanks.map((t) => t.x - reach(t))), Math.max(...tanks.map((t) => t.x + reach(t)))] : [-3, 3];
    const [minY, maxY] = tanks.length ? [Math.min(...tanks.map((t) => t.y - reach(t))), Math.max(...tanks.map((t) => t.y + reach(t)))] : [-3, 3];
    const tan = Math.tan((FOV * Math.PI) / 360);
    let distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, Math.max((maxX - minX) / 2 / (tan * this.camera.aspect * fitRatio), (maxY - minY) / 2 / tan, 6)));
    const target = new Vector3((minX + maxX) / 2, 0, (minY + maxY) / 2);
    // 시점 방향은 늘 전체 배치로 정한다 (그룹만 볼 때도 같은 방향에서 다가가게)
    const view = viewDirection(this.tanks, this.facility?.turned ?? false);
    // 바닥 위에서 화면 오른쪽·화면 아래(카메라 쪽) 방향. 치우친 만큼 중심을 옮길 때 쓴다
    const screenBack = new Vector3(view.x, 0, view.z).normalize();
    const screenRight = new Vector3(0, 1, 0).cross(screenBack);
    const corners = [...tanks.flatMap((t) => {
      const r = reach(t);
      const top = bodyHeight(t.heightRatio) * t.scale;
      return [[-r, -r], [r, -r], [-r, r], [r, r]].flatMap(([dx, dz]) => [new Vector3(t.x + dx, 0, t.y + dz), new Vector3(t.x + dx, top, t.y + dz)]);
    }), ...extra];
    const place = () => {
      this.camera.position.copy(target).addScaledVector(view, distance);
      this.camera.lookAt(target);
      this.camera.updateMatrixWorld();
    };
    const point = new Vector3();
    for (let i = 0; i < FIT_ITERATIONS && corners.length > 0; i += 1) {
      place();
      let left = Infinity;
      let right = -Infinity;
      let bottom = Infinity;
      let up = -Infinity;
      corners.forEach((corner) => {
        point.copy(corner).project(this.camera);
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        bottom = Math.min(bottom, point.y);
        up = Math.max(up, point.y);
      });
      // 넘치거나 남는 만큼 거리를 바꾸고, 치우친 만큼 중심을 옮긴다.
      // 낮은 시점에서는 가까운 바닥 모서리가 원근으로 크게 늘어 한 번에 다 고치면 가까움 ↔ 멂을 오가며 수렴하지 않는다. 절반씩만 고친다
      const scale = Math.max((right - left) / (2 * fitRatio), (up - bottom) / (FIT_TOP - FIT_BOTTOM));
      const spanY = distance * tan;
      target.addScaledVector(screenRight, (((left + right) / 2) - inset - FIT_CENTER_X) * spanY * this.camera.aspect * FIT_DAMPING);
      target.addScaledVector(screenBack, -(((up + bottom) / 2) - ((FIT_TOP + FIT_BOTTOM) / 2)) * (spanY / view.y) * FIT_DAMPING);
      distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, distance * Math.sqrt(scale)));
    }
    distance = Math.min(MAX_DISTANCE, distance * pullBack);
    place();
    const pose = { position: this.camera.position.clone(), target };
    this.camera.position.copy(from.position);
    this.camera.quaternion.copy(from.quaternion);
    this.camera.updateMatrixWorld();
    return pose;
  }

  /**
   * 집중 보기: 양식동은 그대로 두고 카메라만 고른 수조 바로 위로 날아가 테두리와 평행하게 내려다본다
   * (자동 회전 없음, 끌어서 돌려 볼 수 있다. 다른 수조를 누르면 그 수조 위로 옮겨 간다).
   * left·right = 왼쪽 CCTV 와 오른쪽 상태 카드가 가리는 화면 폭 비율 (수조를 둘 사이 남은 자리 가운데에 둔다).
   * id = null('뒤로 가기'·Esc)이면 들어오기 전 시점(현장 시점 포함)으로 날아서 돌아간다
   */
  inspect(id: number | null, left = 0, right = 0) {
    const tank = id === null ? undefined : this.tanks.find((t) => t.id === id);
    if (!tank) {
      this.endInspect(true);
      return;
    }
    const c = this.controls;
    if (this.inspected === null) {
      // 돌아갈 자리와 조작 설정을 한 번만 기억한다 (투어로 수조를 바꿔 가며 볼 때는 처음 자리로 돌아간다)
      this.returnPose = {
        position: this.camera.position.clone(), target: c.target.clone(), walking: this.walking, autoRotate: c.autoRotate,
      };
      if (this.walking) this.leaveWalkControls();
    }
    this.inspected = tank.id;
    this.applyIsolation();
    // 전체 화면 전환 직후처럼 캔버스 크기가 아직 안 바뀌었을 수 있어 먼저 맞춘다 (화면 비율로 거리를 정한다)
    this.syncSize();
    const height = bodyHeight(tank.heightRatio) * tank.scale;
    const reach = SHAPE[tank.shape].radius * tank.scale;
    // 수조 테두리 높이에서, 수조 둘레(INSPECT.frame × 수조 반지름)가 화면 높이와 (양옆 패널을 뺀) 남은 폭에 모두 들어오는 거리
    const tan = Math.tan((FOV * Math.PI) / 360);
    const free = Math.max(0.25, 1 - left - right);
    const frame = reach * INSPECT.frame;
    const distance = Math.max(frame / tan, frame / (tan * this.camera.aspect * free * 0.92));
    const toTarget = new Vector3(tank.x, height, tank.y);
    // 지금 보는 방향(수평)은 유지하고 수조 테두리와 평행하게 바로 위에서 내려다본다 (수조 위 CCTV 와 같은 시점)
    const flat = this.camera.position.clone().sub(c.target).setY(0);
    if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1);
    flat.normalize();
    const direction = flat.multiplyScalar(Math.cos(INSPECT.pitch)).setY(Math.sin(INSPECT.pitch));
    // 양옆 패널이 가린 자리를 빼고 남은 자리 가운데(NDC x = left - right)에 오도록 목표점을 옆으로 민다
    const side = new Vector3(0, 1, 0).cross(direction).normalize();
    const halfWidth = distance * tan * this.camera.aspect;
    toTarget.addScaledVector(side, halfWidth * (right - left));
    const to = toTarget.clone().addScaledVector(direction, distance);
    Object.assign(c, {
      minDistance: distance * 0.45, maxDistance: distance * 2.5, enablePan: false, enableZoom: true, maxPolarAngle: MAX_POLAR,
      rotateSpeed: 1, autoRotate: false,
    });
    this.flyTo(to, toTarget);
  }

  get isInspecting() {
    return this.inspected !== null;
  }

  /** 집중 보기를 끝낸다. back = 들어오기 전 시점으로 날아갈지 (화면 맞춤·현장 시점 전환 때는 그쪽이 시점을 정한다) */
  private endInspect(back: boolean) {
    if (this.inspected === null) return;
    this.inspected = null;
    this.applyIsolation();
    const pose = this.returnPose;
    this.returnPose = null;
    Object.assign(this.controls, { minDistance: MIN_DISTANCE, maxDistance: MAX_DISTANCE, enablePan: true, enableZoom: true, autoRotate: pose?.autoRotate ?? false });
    if (!pose || !back) return;
    if (pose.walking) this.enterWalkControls();
    this.flyTo(pose.position, pose.target);
  }

  private flyTo(to: Vector3, toTarget: Vector3, { ms = FLIGHT_MS, move, done }: { ms?: number; move?: (k: number) => void; done?: () => void } = {}) {
    if (this.reducedMotion) {
      this.camera.position.copy(to);
      this.controls.target.copy(toTarget);
      this.controls.update();
      done?.();
      return;
    }
    this.flight = { from: this.camera.position.clone(), fromTarget: this.controls.target.clone(), to, toTarget, start: performance.now(), ms, move, done };
  }

  /**
   * 집중 보기에서도 양식동 전체와 표지판을 그대로 둔다 (카메라만 고른 수조 위로 간다. 표지판은 scaleSigns 가 수조 테두리 밖으로 비켜 세운다).
   * 30초 갱신으로 다시 지어도 다시 맞춘다
   */
  private applyIsolation() {
    this.signRoot.visible = this.signsOn;
    this.groups.forEach((group) => {
      const halo = group.getObjectByName('halo');
      if (halo) halo.visible = Boolean(halo.userData.on);
    });
    // 범례로 흐리게 했어도 집중 보기로 고른 수조는 또렷하게 보인다
    this.applyFocus();
    this.syncRings();
  }

  /**
   * 현장 시점: 현장 사진처럼 줄 사이 그레이팅 통로 끝에 서서 눈높이로 양식동을 본다.
   * 끌면 고개를 돌리고, 휠·방향키(위/아래)로 바라보는 쪽으로 걷는다.
   */
  setWalk(on: boolean) {
    if (on) this.endInspect(false);
    if (on === this.walking) return;
    this.flight = null;
    const c = this.controls;
    if (on) {
      const facility = this.facility;
      if (!facility) return;
      const { bounds } = facility;
      const z = facility.walkways[0] ?? (bounds.maxZ - 1);
      const start = facility.toWorld(bounds.minX + 1.2, z);
      const ahead = facility.toWorld(bounds.minX + 2.2, z).sub(start).normalize();
      // 현장 사진처럼 수조 테두리 너머로 물이 보이는 높이: 사람 눈높이와 보통 수조 높이 + 여유 중 높은 쪽
      const tops = this.tanks.map((t) => bodyHeight(t.heightRatio) * t.scale).sort((a, b) => a - b);
      const eye = Math.max(WALK.eye, (tops[Math.floor(tops.length / 2)] ?? 0) + WALK.overRim);
      this.camera.position.set(start.x, eye, start.z);
      c.target.set(start.x + (ahead.x * WALK.look), eye - 0.02, start.z + (ahead.z * WALK.look));
      this.enterWalkControls();
    } else {
      this.leaveWalkControls();
    }
    c.update();
  }

  /** 현장 시점 조작: 카메라 바로 앞을 축으로 고개만 돌리고(끌기 반대 방향), 확대·이동 대신 휠로 걷는다 */
  private enterWalkControls() {
    this.walking = true;
    Object.assign(this.controls, { minDistance: WALK.look * 0.5, maxDistance: WALK.look * 2, enableZoom: false, enablePan: false, maxPolarAngle: Math.PI - 0.25, rotateSpeed: -0.35, autoRotate: false });
  }

  private leaveWalkControls() {
    this.walking = false;
    Object.assign(this.controls, { minDistance: MIN_DISTANCE, maxDistance: MAX_DISTANCE, enableZoom: false, enablePan: true, maxPolarAngle: MAX_POLAR, rotateSpeed: 1 });
  }

  /** 현장 시점에서 바라보는 쪽(수평)으로 distance 만큼 걷는다. 건물 밖으로는 나가지 않는다 */
  walk(distance: number) {
    const facility = this.facility;
    if (!this.walking || !facility) return;
    const { bounds } = facility;
    const forward = this.controls.target.clone().sub(this.camera.position).setY(0).normalize();
    // 건물 좌표에서 바닥판 안쪽으로 막고 다시 장면 좌표로
    const local = facility.toLocal(this.camera.position.clone().addScaledVector(forward, distance));
    local.x = Math.min(bounds.maxX - 0.4, Math.max(bounds.minX + 0.4, local.x));
    local.z = Math.min(bounds.maxZ - 0.4, Math.max(bounds.minZ + 0.4, local.z));
    const delta = facility.toWorld(local.x, local.z, local.y).sub(this.camera.position);
    this.camera.position.add(delta);
    this.controls.target.add(delta);
    this.controls.update();
  }

  /** 키보드 시점 회전 (라디안) */
  orbit(theta: number, phi: number) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new Spherical().setFromVector3(offset);
    spherical.theta += theta;
    spherical.phi = Math.min(MAX_POLAR, Math.max(0.09, spherical.phi + phi));
    this.camera.position.copy(this.controls.target).add(offset.setFromSpherical(spherical));
    this.controls.update();
  }

  zoom(factor: number) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.setLength(Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, offset.length() * factor)));
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('wheel', this.onWheel);
    this.controls.dispose();
    this.disposeMaterials();
    this.disposeFaded();
    this.disposeLabels();
    [...this.signTextures.keys()].forEach((key) => this.disposeSignTexture(key));
    this.facility?.dispose();
    this.environment.dispose();
    this.ripple.dispose();
    this.ripple2.dispose();
    this.caustic.dispose();
    this.foam.dispose();
    [this.tankWall.map, this.tankWall.normalMap, this.brushed].forEach((texture) => texture?.dispose());
    this.fish?.geometry.dispose();
    this.fish?.dispose();
    this.bloom.dispose();
    this.vignette.dispose();
    this.composer.dispose();
    const { body, liner, hit, water, band, rim, hoop, skirt, ...rest } = this.geometry;
    [body, liner, hit, water, band, rim, hoop, skirt].forEach((set) => Object.values(set).forEach((g) => g.dispose()));
    Object.values(rest).forEach((g) => g.dispose());
    this.renderer.dispose();
    canvas.remove();
  }

  /**
   * 물이 있는 수조마다 뱀장어 떼 (인스턴스 하나로 그린다). 현장 수조처럼 모두 위에서 보아 시계 방향으로 느슨하게 무리 지어 돌고,
   * 일부는 한동안 바닥에 가만히 누워 쉬다가 다시 헤엄친다. 길이·굵기·색·속도·반지름·깊이는 한 마리씩 다르다
   */
  private buildFish() {
    if (this.fish) {
      this.scene.remove(this.fish);
      this.fish.geometry.dispose();
      this.fish.dispose();
      this.fish = null;
    }
    const previous = new Map(this.eels.map((eel) => [eel.key, eel]));
    // 입식한 수조(그릴 뱀장어 수 > 0)에 물이 차 있을 때만 그린다 (수위만으로 그리면 빈 수조에도 뱀장어가 보였다)
    this.eels = this.tanks.filter((t) => t.eels > 0 && t.waterLevel !== null && t.waterLevel > 0.15).flatMap((tank) => {
      const { radius, segments } = SHAPE[tank.shape];
      const surface = waterTop(tank.waterLevel as number, bodyHeight(tank.heightRatio)) * tank.scale;
      const floor = TANK_BASE * tank.scale;
      // 다각형 수조는 변까지의 거리(내접원)가 한계다. 가운데는 스탠드파이프 둘레를 비운다
      const limit = ((radius * Math.cos(Math.PI / segments) * (1 - WALL)) - 0.03) * tank.scale;
      const core = 0.22 * tank.scale;
      return Array.from({ length: tank.eels }, (_, i): Eel => {
        const key = `${ tank.id }:${ i }`;
        const rand = seeded((tank.id * 131) + (i * 17) + 1);
        // 작은 씨앗은 첫 값이 0 에 몰리므로 몇 개 버린다
        rand();
        rand();
        const length = Math.min(limit * 0.9, tank.scale * 0.5 * (0.75 + (rand() * 0.55)));
        const thick = 0.8 + (rand() * 0.5);
        // 몸을 곧게 펴도 머리·꼬리가 벽에 닿지 않는 반지름에서 꼬리 흔들림 폭을 뺀다
        const outer = Math.sqrt(Math.max(0, (limit ** 2) - ((length / 2) ** 2))) - (length * 0.1);
        const span = Math.max(0, outer - core);
        const sway = span * 0.07;
        // 벽 쪽에 더 많이 몰린다
        const orbit = core + sway + ((span - (sway * 2)) * Math.sqrt(rand()));
        const girth = EEL.girth * thick * length * 1.9;
        const depth = Math.max(0, surface - floor - (girth * 2));
        // 처음 상태: 열에 넷쯤은 쉬고 있다. 이미 헤엄치던 뱀장어는 하던 대로 잇는다
        const swimming = rand() > 0.42;
        const start = previous.get(key) ?? {
          angle: rand() * Math.PI * 2, phase: rand() * Math.PI * 2, active: swimming ? 1 : 0, swimming, timer: 3 + (rand() * 32), rand: seeded((tank.id * 977) + (i * 53) + 7),
        };
        return {
          key,
          id: tank.id,
          angle: start.angle,
          phase: start.phase,
          active: start.active,
          swimming: start.swimming,
          timer: start.timer,
          rand: start.rand,
          seed: rand() * 100,
          cx: tank.x,
          cz: tank.y,
          radius: orbit,
          sway,
          swimY: floor + girth + (depth * (0.12 + (rand() * 0.66))),
          bob: depth * 0.04,
          restY: floor + (girth / 1.9) + 0.004,
          length,
          thick,
          speed: tank.scale * (0.13 + (rand() * 0.13)),
          restBend: -Math.min(2.4, length / orbit) * (0.4 + (rand() * 1.2)),
        };
      });
    });
    if (this.eels.length === 0) return;
    const geometry = eelGeometry();
    geometry.setAttribute('aPose', new InstancedBufferAttribute(new Float32Array(this.eels.length * 4), 4).setUsage(DynamicDrawUsage));
    this.fish = new InstancedMesh(geometry, this.material('fish'), this.eels.length);
    this.fish.frustumCulled = false;
    // 등 색: 짙은 올리브에서 갈색 사이, 밝기도 조금씩 다르다
    const olive = new Color(0x333a2c);
    const brown = new Color(0x4a4130);
    const tone = new Color();
    this.eels.forEach((eel, i) => {
      const mix = (eel.seed * 7.3) % 1;
      this.fish?.setColorAt(i, tone.copy(olive).lerp(brown, mix).multiplyScalar(0.7 + (((eel.seed * 3.1) % 1) * 0.6)));
    });
    this.scene.add(this.fish);
    this.poseFish();
  }

  private readonly fishMatrix = new Matrix4();
  private readonly fishQuat = new Quaternion();
  private readonly fishPos = new Vector3();
  private readonly fishScale = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  /** 헤엄 상태를 dt 초만큼 나아가게 한다: 쉼 ↔ 헤엄을 서서히 바꾸고, 헤엄치는 만큼만 자리와 몸 파동이 나아간다 (멈추면 파동도 멎는다) */
  private stepFish(dt: number) {
    this.swimTime += dt;
    this.eels.forEach((eel) => {
      eel.timer -= dt;
      if (eel.timer <= 0) {
        eel.swimming = !eel.swimming;
        eel.timer = eel.swimming ? 14 + (eel.rand() * 40) : 8 + (eel.rand() * 34);
      }
      eel.active = Math.min(1, Math.max(0, eel.active + (eel.swimming ? dt / EEL.start : -dt / EEL.stop)));
      const ease = eel.active * eel.active * (3 - (2 * eel.active));
      // 속도가 느리게 오르내린다 (한 마리씩 박자가 다르다)
      const advance = eel.speed * ease * (0.82 + (0.18 * Math.sin((this.swimTime * 0.31) + eel.seed))) * dt;
      // 각도가 늘어나는 쪽 = 위에서 보아 시계 방향 (x → z)
      eel.angle += advance / eel.radius;
      eel.phase += (advance * EEL.slip * EEL.wave) / eel.length;
    });
    this.poseFish();
  }

  /** 헤엄 상태를 인스턴스 행렬(자리·방향·길이)과 aPose(진폭, 위상, 굽음, 굵기)에 쓴다 */
  private poseFish() {
    const fish = this.fish;
    if (!fish) return;
    const pose = fish.geometry.getAttribute('aPose') as InstancedBufferAttribute;
    const t = this.swimTime;
    this.eels.forEach((eel, i) => {
      const ease = eel.active * eel.active * (3 - (2 * eel.active));
      const radius = eel.radius + (Math.sin((t * 0.09) + (eel.seed * 1.7)) * eel.sway * ease);
      const y = eel.restY + ((eel.swimY + (Math.sin((t * 0.21) + (eel.seed * 2.3)) * eel.bob) - eel.restY) * ease);
      this.fishPos.set(eel.cx + (Math.cos(eel.angle) * radius), y, eel.cz + (Math.sin(eel.angle) * radius));
      // 머리(+z)가 나아가는 쪽(접선)을 향한다
      this.fishQuat.setFromAxisAngle(this.up, -eel.angle);
      // 집중 보기에서는 고른 수조의 뱀장어만, 범례로 고르면 고른 수조의 뱀장어만 보인다
      const hidden = this.isDimmed(eel.id);
      const size = hidden ? 0 : eel.length;
      this.fishScale.set(size, size, size);
      this.fishMatrix.compose(this.fishPos, this.fishQuat, this.fishScale);
      fish.setMatrixAt(i, this.fishMatrix);
      // 헤엄칠 때는 도는 원을 따라 안쪽(-x)으로 굽고, 쉴 때는 제 자세로 굽은 채 멈춘다
      const swimBend = -Math.min(2.4, eel.length / radius);
      pose.setXYZW(i, EEL.amplitude * ease, eel.phase, eel.restBend + ((swimBend - eel.restBend) * ease), eel.thick);
    });
    fish.instanceMatrix.needsUpdate = true;
    pose.needsUpdate = true;
  }

  /** 수조 좌표가 바뀔 때만 건물을 다시 짓는다 (30초 갱신마다 짓지 않게) */
  private buildFacility() {
    const key = this.tanks.map((t) => `${ t.x },${ t.y },${ t.scale },${ t.heightRatio }`).join('|');
    if (key === this.facilityKey) return;
    this.facilityKey = key;
    if (this.facility) {
      this.scene.remove(this.facility.root);
      this.facility.dispose();
    }
    this.facility = new Facility(this.tanks.map((t) => ({
      x: t.x, y: t.y, radius: TANK_FOOTPRINT * t.scale, height: bodyHeight(t.heightRatio) * t.scale, body: SHAPE[t.shape].radius * t.scale,
    })));
    this.scene.add(this.facility.root);
    this.facility.setNight(this.palette.dark);
    this.facility.setFaded(this.tourLook, TOUR.fade);
    // 그림자 범위를 건물에 맞춘다
    const { size } = this.facility;
    const center = this.facility.toWorld(this.facility.center.x, this.facility.center.z);
    const half = (Math.max(size.x, size.z) / 2) + 2;
    this.hallSpan = Math.max(size.x, size.z);
    this.sun.position.set(center.x - 6, 26, center.z + 9);
    this.sun.target.position.copy(center);
    this.fill.position.set(center.x + 12, 14, center.z - 16);
    this.fill.target.position.copy(center);
    Object.assign(this.sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 70 });
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  /** 수조마다 선 제어반 화면에 그 수조 표지판과 같은 이름·상태(알림 보기면 문제)를 띄운다 */
  private paintScreens() {
    this.facility?.screens.forEach((screen, i) => {
      const tank = this.tanks[i];
      const entry = tank ? this.signTextures.get(this.signKeys.get(tank.id) ?? '') : undefined;
      if (entry) screen.material = entry.screen;
    });
  }

  /** 화면 맞춤에 넣을 건물 바닥 네 모서리 */
  private hallPoints() {
    if (!this.facility || this.tanks.length === 0) return [];
    const { minX, maxX, minZ, maxZ } = this.facility.bounds;
    const facility = this.facility;
    return [[minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ]].map(([x, z]) => facility.toWorld(x, z));
  }

  private buildTank(tank: TwinTank) {
    const height = bodyHeight(tank.heightRatio);
    const group = new Group();
    group.position.set(tank.x, 0, tank.y);
    group.rotation.y = -(tank.rot * Math.PI) / 180;
    group.scale.setScalar(tank.scale);
    group.userData = { id: tank.id, anchorY: height + RIM_TUBE };

    const flat = (name: string, geometry: RingGeometry, material: Material, y: number, order: number) => {
      const mesh = new Mesh(geometry, material);
      mesh.name = name;
      mesh.position.y = y;
      mesh.renderOrder = order;
      group.add(mesh);
      return mesh;
    };
    // 정상이 아니면 상태 색으로 맥동, 정상이면 초록으로 가만히 둔다
    const halo = flat('halo', this.geometry.halo, this.material(`halo:${ tank.tone }`, 'halo:WARNING'), 0.02, 3);
    // 고리는 확인할 수조에만 둔다 (정상 수조까지 초록 고리가 있으면 문제 수조가 덜 튄다)
    halo.visible = tank.tone !== 'NORMAL' && tank.tone !== 'NONE';
    halo.userData.on = halo.visible;
    if (halo.visible) this.halos.push({ mesh: halo, hz: PULSE_HZ[tank.tone] ?? PULSE_HZ.WARNING });
    flat('selection', this.geometry.selection, this.material('selection'), 0.028, 4).visible = false;
    flat('hover', this.geometry.selection, this.material('hover'), 0.026, 4).visible = false;

    // 안쪽을 채우는 기둥을 눌러 바닥판·흡수층·수면으로 쓴다. 바닥판은 물이 없어도 보인다
    const inner = this.geometry.water[tank.shape];
    const wet = tank.waterLevel !== null && tank.waterLevel > 0;
    const floor = new Mesh(inner, this.material(wet ? 'tankFloor' : 'tankLiner'));
    floor.scale.y = TANK_BASE;
    floor.position.y = TANK_BASE / 2;
    floor.receiveShadow = true;
    group.add(floor);
    if (wet) {
      const level = waterTop(tank.waterLevel as number, height);
      // 흡수층: 수면 아래로 일정 간격. 깊은 수조일수록 층이 많아 물빛이 짙다 (다른 투명체보다 먼저 그려 수면 반사를 덮지 않게 한다)
      const count = Math.min(WATER.maxLayers, Math.max(1, Math.round((level - TANK_BASE) / WATER.layerGap)));
      for (let i = 0; i < count; i += 1) {
        const layer = new Mesh(inner, this.material('waterLayer'));
        layer.scale.y = 0.002;
        layer.position.y = level - 0.006 - (((level - TANK_BASE) * i) / count);
        layer.renderOrder = -1;
        group.add(layer);
      }
      const surface = new Mesh(inner, this.material('water'));
      surface.scale.y = 0.002;
      surface.position.y = level;
      surface.renderOrder = 1;
      group.add(surface);
      const foam = new Mesh(this.geometry.foam, this.material('foam'));
      foam.position.y = level + 0.006;
      foam.rotation.y = tank.id;
      foam.renderOrder = 2;
      group.add(foam);
      this.waters.push({ surface, foam, height: level, phase: tank.id * 0.7 });
    }

    const shell = new Mesh(this.geometry.body[tank.shape], this.material('tankBody'));
    shell.scale.set(1, height, 1);
    shell.position.y = height / 2;
    shell.castShadow = true;
    shell.receiveShadow = true;
    group.add(shell);
    const liner = new Mesh(this.geometry.liner[tank.shape], this.material('tankLiner'));
    liner.scale.set(1, height, 1);
    liner.position.y = height / 2;
    liner.receiveShadow = true;
    group.add(liner);
    // 바닥 받침(짙은 띠)과, 키가 넉넉한 수조는 테두리 아래 보강 띠
    const skirt = new Mesh(this.geometry.skirt[tank.shape], this.material('tankTrim'));
    skirt.scale.y = TANK_BASE * 0.9;
    skirt.position.y = (TANK_BASE * 0.9) / 2;
    skirt.receiveShadow = true;
    group.add(skirt);
    if (height > 0.5) {
      const hoop = new Mesh(this.geometry.hoop[tank.shape], this.material('tankTrim'));
      hoop.position.y = height - 0.11;
      group.add(hoop);
    }
    const hit = new Mesh(this.geometry.hit[tank.shape], this.material('hit'));
    hit.name = 'body';
    hit.scale.set(1, height, 1);
    hit.position.y = height / 2;
    group.add(hit);
    const rim = new Mesh(this.geometry.rim[tank.shape], this.material('tankRim'));
    rim.position.y = height;
    rim.castShadow = true;
    group.add(rim);
    this.buildEquipment(group, tank, height);

    const band = new Mesh(this.geometry.band[tank.shape], this.label(tank, (height * LABEL.band) / (SHAPE[tank.shape].radius * Math.PI * 2)));
    band.scale.set(1, height * LABEL.band, 1);
    band.position.y = height * LABEL.center;
    group.add(band);

    this.groups.set(tank.id, group);
    return group;
  }

  /**
   * 현장 수조 장비: 가운데 스탠드파이프, 테두리를 넘는 흰 PVC 배관(꺾이는 자리 엘보·이음 고리)과 파란 밸브 구동기, 빨간 경광등.
   * 경광등은 알림이 있으면 중요도 빠르기로 깜박인다.
   */
  private buildEquipment(group: Group, tank: TwinTank, height: number) {
    const { radius } = SHAPE[tank.shape];
    const rig = new Group();
    rig.rotation.y = -Math.PI / 4;
    const pipe = (length: number, x: number, y: number, horizontal: boolean) => {
      const mesh = new Mesh(this.geometry.pipe, this.material('pvc'));
      mesh.scale.set(1, length, 1);
      mesh.position.set(x, y, 0);
      if (horizontal) mesh.rotation.z = Math.PI / 2;
      mesh.castShadow = true;
      rig.add(mesh);
    };
    const top = height + 0.12;
    const out = radius + 0.18;
    pipe(out, out / 2, top, true);
    pipe(top - (height * 0.35), out, (top + (height * 0.35)) / 2, false);
    // 현장 영상: 흰 PVC 급수관에 빨간 손잡이 볼 밸브, 테두리 위 파란 정량 펌프, 물속으로 늘어진 파란 센서 케이블
    const part = (geometry: keyof TwinScene['geometry'], material: string, x: number, y: number, z = 0) => {
      const mesh = new Mesh(this.geometry[geometry] as BufferGeometry, this.material(material));
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      rig.add(mesh);
      return mesh;
    };
    part('elbow', 'pvc', out, top);
    part('collar', 'pvc', out, height * 0.35);
    part('collar', 'pvc', 0.14, top).rotation.z = Math.PI / 2;
    part('ballValve', 'pvc', radius * 0.62, top).rotation.z = Math.PI / 2;
    part('handle', 'handle', radius * 0.62, top + 0.08).rotation.y = 0.5;
    part('pumpMotor', 'valve', radius + 0.04, top + 0.1, 0.02);
    part('pumpHead', 'pvc', radius - 0.1, top + 0.1, 0.02);
    group.add(rig);
    const cable = new Mesh(this.geometry.cable, this.material('cable'));
    const cableAngle = Math.PI * 0.35;
    cable.position.set(Math.cos(cableAngle) * radius, height + RIM_TUBE, Math.sin(cableAngle) * radius);
    // 수조 안쪽(가운데)을 향하게 돌리고 높이에 맞춰 늘린다
    cable.rotation.y = -cableAngle;
    cable.scale.set(1, height, 1);
    group.add(cable);

    // 가운데 배수 스탠드파이프: 굵은 흰 관이 테두리보다 높이 솟는다 (현장 사진)
    const pipeTop = (height * 1.12) + 0.12;
    const standpipe = new Mesh(this.geometry.standpipe, this.material('pvc'));
    standpipe.scale.set(1, pipeTop, 1);
    standpipe.position.y = pipeTop / 2;
    standpipe.castShadow = true;
    group.add(standpipe);
    const cap = new Mesh(this.geometry.cap, this.material('pvc'));
    cap.position.y = pipeTop;
    group.add(cap);
    // 테두리에 걸어 둔 파란 바가지통
    const bucketAngle = Math.PI * 1.15;
    const bucket = new Mesh(this.geometry.bucket, this.material('bucket'));
    bucket.position.set(Math.cos(bucketAngle) * (radius - 0.2), height - 0.08, Math.sin(bucketAngle) * (radius - 0.2));
    bucket.castShadow = true;
    group.add(bucket);

    // 경광등은 '긴급'(CRITICAL) 알림이 있는 수조에만 둔다. 모든 수조에 꺼진 빨간 등이 있으면 현장 사진과 달리 빨간 통이 줄지어 보였다
    if (tank.severity !== 'CRITICAL') return;
    // 30초 갱신마다 setTanks 가 다시 불리므로 수조별 재질은 있으면 다시 쓴다 (덮어쓰면 옛 재질이 해제되지 않는다)
    const key = `beacon:${ tank.id }`;
    if (!this.materials.has(key)) this.materials.set(key, (this.material('beacon') as MeshStandardMaterial).clone());
    const beaconMaterial = this.material(key) as MeshStandardMaterial;
    beaconMaterial.emissiveIntensity = 0.15;
    const beacon = new Mesh(this.geometry.beacon, beaconMaterial);
    const angle = Math.PI * 0.6;
    beacon.position.set(Math.cos(angle) * radius, height + RIM_TUBE + 0.08, Math.sin(angle) * radius);
    group.add(beacon);
    this.beacons.push({ material: beaconMaterial, hz: PULSE_HZ.CRITICAL });
  }

  private material(key: string, fallback?: string) {
    return (this.materials.get(key) ?? this.materials.get(fallback ?? key)) as Material;
  }

  /** 수조 옆면의 이름 띠. 어느 쪽에서 봐도 읽히도록 이름을 두 번 그린다 */
  /** 머리띠 = 수조 상태 색. aspect = 띠의 높이 / 둘레. 그림 비율을 띠와 같게 해 글자가 눌리거나 늘어나지 않는다 */
  private label(tank: TwinTank, aspect: number) {
    const { name } = tank;
    const key = labelKey(tank);
    const cached = this.labels.get(key);
    if (cached) return cached.material;
    const canvas = document.createElement('canvas');
    canvas.width = LABEL.width;
    canvas.height = Math.max(64, Math.round(LABEL.width * aspect));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // 현장처럼 수조 옆면에 붙인 흰 수조 명판(상태 색 머리띠)
      const h = canvas.height;
      ctx.font = `800 ${ h * 0.5 }px ${ SIGN_FONT }`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = name.length > 16 ? `${ name.slice(0, 15) }…` : name;
      const plate = Math.min(LABEL.width * 0.3, ctx.measureText(text).width + (h * 0.6));
      [LABEL.width / 4, LABEL.width * 0.75].forEach((x) => {
        const left = x - (plate / 2);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(left, h * 0.04, plate, h * 0.92, h * 0.12);
        ctx.clip();
        ctx.fillStyle = '#f7f9fb';
        ctx.fillRect(left, 0, plate, h);
        ctx.fillStyle = this.palette.tone[tank.tone];
        ctx.fillRect(left, 0, plate, h * 0.16);
        ctx.restore();
        ctx.fillStyle = '#1d2530';
        ctx.fillText(text, x, h * 0.57, plate - (h * 0.2));
      });
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    this.labels.set(key, { texture, material });
    return material;
  }

  private disposeLabel(name: string) {
    const label = this.labels.get(name);
    label?.texture.dispose();
    label?.material.dispose();
    this.labels.delete(name);
  }

  private disposeLabels() {
    [...this.labels.keys()].forEach((name) => this.disposeLabel(name));
  }

  private disposeMaterials() {
    this.materials.forEach((material) => material.dispose());
    this.materials = new Map();
  }

  private syncSize() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
  }

  /** 커서 아래 가장 가까운 수조(몸통·표지판) id */
  private pick(event: PointerEvent | MouseEvent): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((((event.clientX - rect.left) / rect.width) * 2) - 1, (-((event.clientY - rect.top) / rect.height) * 2) + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    // 레이캐스트는 숨긴 물체도 맞히므로 보이는 것만 넣는다
    const bodies = [...this.groups.values()].filter((group) => group.visible).map((group) => group.getObjectByName('body') as Mesh);
    const signs = this.signRoot.visible ? [...this.signs.values()].map((s) => s.sprite) : [];
    const hit = this.raycaster.intersectObjects([...bodies, ...signs], false)[0];
    if (!hit) return null;
    if (hit.object.name === 'sign') return hit.object.userData.id as number;
    return hit.object.parent?.userData.id as number;
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    this.down = { x: event.clientX, y: event.clientY };
  };

  /** 끌기(시점 회전)와 클릭을 구분한다 */
  private readonly onPointerUp = (event: PointerEvent) => {
    const down = this.down;
    this.down = null;
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > CLICK_SLOP_PX) return;
    const id = this.pick(event);
    if (id === null && this.inspected !== null) return;
    this.handlers.onSelect(id);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.buttons !== 0) return;
    const id = this.pick(event);
    this.renderer.domElement.style.cursor = id === null ? 'grab' : 'pointer';
    if (id === this.hovered) return;
    this.hovered = id;
    this.handlers.onHover(id);
  };

  /** 현장 시점에서는 휠이 확대 대신 앞뒤 걷기 */
  private readonly onWheel = (event: WheelEvent) => {
    if (!this.walking) return;
    event.preventDefault();
    this.handlers.onInteract?.();
    this.walk(-event.deltaY * WALK.wheel);
  };

  private readonly onPointerLeave = () => {
    if (this.hovered === null) return;
    this.hovered = null;
    this.handlers.onHover(null);
  };

  private readonly tick = () => {
    this.frame = requestAnimationFrame(this.tick);
    if (this.flight) {
      const k = Math.min(1, (performance.now() - this.flight.start) / this.flight.ms);
      const ease = k < 0.5 ? 4 * k * k * k : 1 - ((((-2 * k) + 2) ** 3) / 2);
      if (this.flight.move && k < 1) {
        this.flight.move(k);
      } else {
        this.camera.position.lerpVectors(this.flight.from, this.flight.to, ease);
        this.controls.target.lerpVectors(this.flight.fromTarget, this.flight.toTarget, ease);
      }
      if (k >= 1) {
        const { done } = this.flight;
        this.flight = null;
        done?.();
      }
    }
    this.controls.update();
    const t = performance.now() / 1000;
    // 탭이 가려졌다 돌아오면 한꺼번에 건너뛰지 않게 한 프레임 진행을 묶는다
    const dt = Math.min(0.1, t - this.lastTick);
    this.lastTick = t;
    const fog = this.scene.fog as Fog | null;
    if (fog) {
      // 건물은 또렷하게, 건물 너머 마당은 금방 하늘빛 안개로 사라지게
      fog.near = this.camera.position.distanceTo(this.controls.target) + (this.hallSpan * 0.35);
      fog.far = fog.near + (this.hallSpan * 1.1);
    }
    if (!this.reducedMotion) {
      this.ripple.offset.set(t * 0.018, t * 0.011);
      this.ripple2.offset.set(t * -0.013, t * 0.021);
      this.caustic.offset.set(t * 0.012, t * -0.008);
      this.stepFish(dt);
      this.beacons.forEach(({ material, hz }) => {
        material.emissiveIntensity = Math.sin(t * Math.PI * 2 * hz) > 0 ? 14 : 0.15;
      });
      this.halos.forEach(({ mesh, hz }) => mesh.scale.setScalar(1 + (0.08 * (0.5 + (0.5 * Math.sin(t * Math.PI * 2 * hz))))));
      this.waters.forEach(({ surface, foam, height, phase }) => {
        const wave = 1 + (0.012 * Math.sin((t * 1.3) + phase));
        surface.position.y = height * wave;
        // 들어오는 물살에 거품이 천천히 돈다
        foam.position.y = (height * wave) + 0.006;
        foam.rotation.y = phase + (t * 0.05);
      });
    }
    this.scaleSigns();
    this.composer.render();
    this.emitAnchors();
  };

  /** 카드·이름표를 붙일 수조 윗면의 화면 좌표 */
  private emitAnchors() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    const point = new Vector3();
    this.groups.forEach((group, id) => {
      point.set(0, group.userData.anchorY as number, 0);
      group.localToWorld(point);
      point.project(this.camera);
      const x = ((point.x + 1) / 2) * width;
      const y = ((1 - point.y) / 2) * height;
      const inView = point.z < 1 && x >= 0 && x <= width && y >= 0 && y <= height;
      this.anchors.set(id, { x: Math.min(width - 2, Math.max(2, x)), y: Math.min(height - 2, Math.max(2, y)), visible: inView });
    });
    this.handlers.onFrame(this.anchors, width, height);
  }
}
