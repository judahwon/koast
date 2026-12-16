import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three';

/**
 * 첨단양식실증센터 현장 사진(docs/nodetwin/real_image.png)을 보고 캔버스로 그린 재질 텍스처.
 * 색(map)과 함께 높이 그림에서 만든 법선맵(normalMap)·거칠기맵(roughnessMap)을 주어 조명에 따라 요철·광택이 살아나게 한다.
 * 외부 이미지 파일 없이 만들므로 번들·네트워크 비용이 없고, 결정적 난수라 매번 같은 무늬가 나온다.
 */

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number) => void;

/** 결정적인 난수 (매번 같은 얼룩 무늬) */
export const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const paint = (w: number, h: number, seed: number, draw: Draw) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, w, h, seeded(seed));
  return canvas;
};

const toTexture = (canvas: HTMLCanvasElement, color: boolean) => {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
};

/** 회색 높이 그림 → 접선 공간 법선맵 (가장자리는 감아서 이어 붙인다) */
const normalFrom = (height: HTMLCanvasElement, strength: number) => {
  const { width: w, height: h } = height;
  const src = height.getContext('2d')?.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!src || !ctx) return out;
  const image = ctx.createImageData(w, h);
  const at = (x: number, y: number) => src[((((y + h) % h) * w) + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = ((y * w) + x) * 4;
      image.data[i] = (((-dx / len) * 0.5) + 0.5) * 255;
      image.data[i + 1] = (((dy / len) * 0.5) + 0.5) * 255;
      image.data[i + 2] = (((1 / len) * 0.5) + 0.5) * 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return out;
};

const blotches = (ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number, count: number, size: number, color: () => string) => {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = color();
    ctx.beginPath();
    ctx.ellipse(rand() * w, rand() * h, size * (0.3 + rand()), size * (0.15 + (rand() * 0.6)), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
};

const speckle = (ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number, count: number, light: string, dark: string, px = 1.5) => {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = rand() > 0.5 ? light : dark;
    ctx.fillRect(rand() * w, rand() * h, px, px);
  }
};

export interface SurfaceSet {
  map: CanvasTexture;
  normalMap?: CanvasTexture;
  roughnessMap?: CanvasTexture;
}

/**
 * 검정에 가까운 차콜 에폭시 바닥 (한 장 = 8 단위 ≈ 16 m): 짙은 도막, 걸어 다닌 자리의 옅은 마모, 물기 고인 자국,
 * 옅은 소금기 점, 시공 이음 줄. 물기 자리는 거칠기가 낮아 조명이 번들거리게 비친다
 */
export const floorSurface = (): SurfaceSet => {
  const S = 1024;
  const spots: [number, number, number, number, number][] = [];
  const color = paint(S, S, 7, (ctx, w, h, rand) => {
    ctx.fillStyle = '#17191c';
    ctx.fillRect(0, 0, w, h);
    // 롤러 자국: 아주 옅은 넓은 띠
    for (let i = 0; i < 40; i += 1) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.012)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(0, rand() * h, w, 6 + (rand() * 30));
    }
    // 마모: 회색으로 바랜 자리
    blotches(ctx, w, h, rand, 60, 90, () => `rgba(150,160,170,${ 0.01 + (rand() * 0.018) })`);
    // 물 고인 자리 (색은 조금 짙게, 거칠기 맵에도 같은 자리를 쓴다)
    for (let i = 0; i < 22; i += 1) {
      const spot: [number, number, number, number, number] = [rand() * w, rand() * h, 40 + (rand() * 110), 20 + (rand() * 50), rand() * Math.PI];
      spots.push(spot);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(...spot, 0, Math.PI * 2);
      ctx.fill();
    }
    // 옅은 소금기·물때 점
    blotches(ctx, w, h, rand, 120, 6, () => `rgba(225,232,236,${ 0.03 + (rand() * 0.06) })`);
    speckle(ctx, w, h, rand, 9000, 'rgba(255,255,255,0.025)', 'rgba(0,0,0,0.12)');
    // 시공 이음 (타일 가장자리 = 8 단위마다 한 줄)
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, 0, 2, h);
  });
  const rough = paint(S, S, 7, (ctx, w, h, rand) => {
    ctx.fillStyle = '#6a6a6a';
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, rand, 70, 80, () => `rgba(140,140,140,${ 0.15 + (rand() * 0.2) })`);
    ctx.filter = 'blur(10px)';
    spots.forEach((spot) => {
      ctx.fillStyle = 'rgba(30,30,30,0.6)';
      ctx.beginPath();
      ctx.ellipse(...spot, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.filter = 'none';
    speckle(ctx, w, h, rand, 6000, 'rgba(200,200,200,0.2)', 'rgba(0,0,0,0.2)', 2);
  });
  const height = paint(S, S, 9, (ctx, w, h, rand) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, rand, 20000, 'rgba(255,255,255,0.12)', 'rgba(0,0,0,0.12)', 2);
    ctx.fillStyle = '#303030';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillRect(0, 0, 3, h);
  });
  return { map: toTexture(color, true), roughnessMap: toTexture(rough, false), normalMap: toTexture(normalFrom(height, 1.2), false) };
};

/**
 * 스틸 그레이팅 (한 장 = 0.6 단위): 아연 도금된 세로 받침살 + 가는 가로살, 구멍 아래는 어두운 배수 공간.
 * 법선맵으로 살의 둥근 윗면을 살린다
 */
export const gratingSurface = (dark = false): SurfaceSet => {
  const S = 256;
  const bars = (ctx: CanvasRenderingContext2D, bar: string, cross: string, hole: string) => {
    ctx.fillStyle = hole;
    ctx.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 16) {
      ctx.fillStyle = bar;
      ctx.fillRect(x, 0, 5, S);
    }
    for (let y = 0; y < S; y += 48) {
      ctx.fillStyle = cross;
      ctx.fillRect(0, y, S, 4);
    }
  };
  const color = paint(S, S, 3, (ctx, w, h, rand) => {
    bars(ctx, dark ? '#7b8288' : '#a3aaaf', dark ? '#8b9298' : '#b6bcc0', dark ? '#0d1012' : '#16191b');
    // 도금 얼룩·녹물
    blotches(ctx, w, h, rand, 30, 20, () => (rand() > 0.7 ? 'rgba(120,90,50,0.08)' : 'rgba(0,0,0,0.08)'));
  });
  const height = paint(S, S, 3, (ctx) => bars(ctx, '#e0e0e0', '#ffffff', '#000000'));
  const rough = paint(S, S, 3, (ctx) => bars(ctx, '#707070', '#606060', '#d0d0d0'));
  return { map: toTexture(color, true), normalMap: toTexture(normalFrom(height, 2.5), false), roughnessMap: toTexture(rough, false) };
};

/**
 * 수조 옆면(둘레 한 바퀴 = 가로 전체): 옅은 진회색 PVC 타포린, 일정 간격 세로 용접 이음, 바닥 쪽 옅은 물때,
 * 테두리에서 흘러내린 흰 소금기 줄. 위(v=1)가 테두리 쪽이다
 */
export const tankWallSurface = (): SurfaceSet => {
  const W = 1024;
  const H = 256;
  const seams = 12;
  const color = paint(W, H, 21, (ctx, w, h, rand) => {
    ctx.fillStyle = '#767c83';
    ctx.fillRect(0, 0, w, h);
    // 판마다 아주 조금 다른 색
    for (let i = 0; i < seams; i += 1) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.03)';
      ctx.fillRect((w / seams) * i, 0, w / seams, h);
    }
    for (let i = 0; i < seams; i += 1) {
      ctx.fillStyle = 'rgba(40,45,50,0.12)';
      ctx.fillRect(((w / seams) * i) - 1, 0, 3, h);
    }
    // 바닥 쪽 물때 (아래로 갈수록 조금 짙은 회색)
    const grime = ctx.createLinearGradient(0, h, 0, h * 0.55);
    grime.addColorStop(0, 'rgba(60,62,58,0.2)');
    grime.addColorStop(1, 'rgba(60,62,50,0)');
    ctx.fillStyle = grime;
    ctx.fillRect(0, h * 0.55, w, h * 0.45);
    // 테두리에서 흘러내린 소금기
    for (let i = 0; i < 40; i += 1) {
      const x = rand() * w;
      const len = h * (0.1 + (rand() * 0.4));
      const grad = ctx.createLinearGradient(0, 0, 0, len);
      grad.addColorStop(0, `rgba(225,228,225,${ 0.05 + (rand() * 0.08) })`);
      grad.addColorStop(1, 'rgba(235,238,235,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 1 + (rand() * 3), len);
    }
    speckle(ctx, w, h, rand, 5000, 'rgba(255,255,255,0.05)', 'rgba(0,0,0,0.06)');
  });
  const height = paint(W, H, 21, (ctx, w, h, rand) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < seams; i += 1) {
      ctx.fillStyle = '#c8c8c8';
      ctx.fillRect(((w / seams) * i) - 3, 0, 7, h);
    }
    speckle(ctx, w, h, rand, 8000, 'rgba(255,255,255,0.1)', 'rgba(0,0,0,0.1)', 2);
  });
  return { map: toTexture(color, true), normalMap: toTexture(normalFrom(height, 1.6), false) };
};

/** 헤어라인 스테인리스 거칠기: 한 방향으로 길게 긁힌 잔 줄 (배관·제어반·기둥) */
export const brushedRoughness = () => {
  const canvas = paint(256, 256, 31, (ctx, w, h, rand) => {
    ctx.fillStyle = '#5a5a5a';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i += 1) {
      const v = Math.round(60 + (rand() * 90));
      ctx.fillStyle = `rgba(${ v },${ v },${ v },0.5)`;
      ctx.fillRect(0, rand() * h, w, 1);
    }
    // 물 튄 자국
    blotches(ctx, w, h, rand, 14, 10, () => 'rgba(160,160,160,0.35)');
  });
  return toTexture(canvas, false);
};

/** 콘크리트(벽 윗면·턱·건물 둘레 보도): 연회색 바탕, 거푸집 자국 같은 옅은 얼룩, 잔 기공 */
export const concreteSurface = (): SurfaceSet => {
  const S = 256;
  const color = paint(S, S, 41, (ctx, w, h, rand) => {
    ctx.fillStyle = '#a9adaf';
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, rand, 40, 40, () => (rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'));
    speckle(ctx, w, h, rand, 4000, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.12)');
  });
  const height = paint(S, S, 41, (ctx, w, h, rand) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, rand, 6000, 'rgba(255,255,255,0.15)', 'rgba(0,0,0,0.2)', 2);
  });
  return { map: toTexture(color, true), normalMap: toTexture(normalFrom(height, 1), false) };
};

/** 건물 밖 마당 (한 장 = 6 단위 ≈ 12 m): 회색 콘크리트 포장, 신축 이음 줄, 빗물 얼룩·타이어 자국 */
export const yardSurface = (): SurfaceSet => {
  const S = 512;
  const color = paint(S, S, 43, (ctx, w, h, rand) => {
    ctx.fillStyle = '#7d8284';
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, rand, 50, 70, () => (rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(40,40,35,0.06)'));
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = 'rgba(30,30,30,0.05)';
      ctx.fillRect(0, (rand() * h), w, 10 + (rand() * 14));
    }
    speckle(ctx, w, h, rand, 8000, 'rgba(255,255,255,0.07)', 'rgba(0,0,0,0.09)');
    // 신축 이음: 한 장을 4 x 4 판으로 나눈다
    ctx.fillStyle = 'rgba(40,40,40,0.08)';
    for (let k = 0; k < 4; k += 1) {
      ctx.fillRect(0, (h / 4) * k, w, 2);
      ctx.fillRect((w / 4) * k, 0, 2, h);
    }
  });
  const height = paint(S, S, 43, (ctx, w, h, rand) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, rand, 12000, 'rgba(255,255,255,0.12)', 'rgba(0,0,0,0.15)', 2);
    ctx.fillStyle = '#5a5a5a';
    for (let k = 0; k < 4; k += 1) {
      ctx.fillRect(0, (h / 4) * k, w, 3);
      ctx.fillRect((w / 4) * k, 0, 3, h);
    }
  });
  return { map: toTexture(color, true), normalMap: toTexture(normalFrom(height, 1.2), false) };
};

/** 마당 가장자리 흐림: 가운데는 불투명, 바깥으로 갈수록 투명해져 배경(안개 색)에 녹아든다 */
export const radialFade = () => {
  const canvas = paint(256, 256, 1, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.18, w / 2, h / 2, w * 0.5);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#000000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });
  return toTexture(canvas, false);
};
