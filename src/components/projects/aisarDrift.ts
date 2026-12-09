export type LonLat = [number, number];

export interface TargetClass {
  id: 'vest' | 'novest';
  label: string;
  leeway: number;
  leewaySd: number;
}

export interface DriftScenario {
  lkp: LonLat;
  steps: number;
  particlesPerClass: number;
  windSpeed: number;
  windToward: number;
  windVeerPerStep: number;
  current: [number, number];
  seed: number;
  classes: TargetClass[];
}

export interface DriftResult {
  positions: Record<TargetClass['id'], LonLat[][]>;
  centroids: Record<TargetClass['id'], LonLat[]>;
  buoy: LonLat[];
}

export interface Box {
  min: LonLat;
  max: LonLat;
}

const M_PER_DEG_LAT = 110540;
const mPerDegLon = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);
export const KM_PER_NM = 1.852;

const mulberry32 = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const gaussian = (rand: () => number) => {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
};

export const offsetKm = (p: LonLat, eastKm: number, northKm: number): LonLat => [p[0] + ((eastKm * 1000) / mPerDegLon(p[1])), p[1] + ((northKm * 1000) / M_PER_DEG_LAT)];

export const distanceKm = (a: LonLat, b: LonLat) => {
  const midLat = (a[1] + b[1]) / 2;
  return Math.hypot((b[0] - a[0]) * mPerDegLon(midLat), (b[1] - a[1]) * M_PER_DEG_LAT) / 1000;
};

export const bearingDeg = (a: LonLat, b: LonLat) => {
  const midLat = (a[1] + b[1]) / 2;
  const dx = (b[0] - a[0]) * mPerDegLon(midLat);
  const dy = (b[1] - a[1]) * M_PER_DEG_LAT;
  return (((Math.atan2(dx, dy) * 180) / Math.PI) + 360) % 360;
};

const DIRECTIONS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
export const bearingLabel = (deg: number) => DIRECTIONS[Math.round(deg / 22.5) % 16];

const centroidOf = (points: LonLat[]): LonLat => {
  const sum = points.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
};

// 해류 + 바람 압류(leeway) + 확산을 한 시간 단위로 더하는 단순화한 표류 모델이다.
export const simulateDrift = (s: DriftScenario): DriftResult => {
  const rand = mulberry32(s.seed);
  const currentAt = (t: number): [number, number] => {
    const phase = (2 * Math.PI * t) / 17;
    return [s.current[0] + (0.07 * Math.cos(phase)), s.current[1] + (0.07 * Math.sin(phase))];
  };
  const windAt = (t: number) => (s.windToward + (s.windVeerPerStep * t)) * (Math.PI / 180);

  const positions = {} as DriftResult['positions'];
  const centroids = {} as DriftResult['centroids'];

  for (const cls of s.classes) {
    const agents = Array.from({ length: s.particlesPerClass }, () => {
      const start = offsetKm(s.lkp, gaussian(rand) * 0.4, gaussian(rand) * 0.4);
      return { lon: start[0], lat: start[1], leeway: Math.max(0.003, cls.leeway + (gaussian(rand) * cls.leewaySd)), angle: gaussian(rand) * 14 * (Math.PI / 180) };
    });
    const steps: LonLat[][] = [agents.map((a) => [a.lon, a.lat])];

    for (let t = 1; t <= s.steps; t++) {
      const [cu, cv] = currentAt(t);
      const wind = windAt(t);
      for (const a of agents) {
        const u = cu + (a.leeway * s.windSpeed * Math.sin(wind + a.angle));
        const v = cv + (a.leeway * s.windSpeed * Math.cos(wind + a.angle));
        a.lon += ((u * 3600) + (gaussian(rand) * 380)) / mPerDegLon(a.lat);
        a.lat += ((v * 3600) + (gaussian(rand) * 380)) / M_PER_DEG_LAT;
      }
      steps.push(agents.map((a) => [a.lon, a.lat]));
    }
    positions[cls.id] = steps;
    centroids[cls.id] = steps.map(centroidOf);
  }

  // 위성 뜰개부이는 바람을 거의 받지 않고 해류를 따라간다. 신고 2시간 뒤 투하한다고 가정한다.
  const buoy: LonLat[] = [];
  let b = offsetKm(s.lkp, 0.6, -0.4);
  for (let t = 2; t <= s.steps; t++) {
    const [cu, cv] = currentAt(t);
    const wind = windAt(t);
    const u = cu + (0.006 * s.windSpeed * Math.sin(wind));
    const v = cv + (0.006 * s.windSpeed * Math.cos(wind));
    b = [b[0] + (((u * 3600) + (gaussian(rand) * 150)) / mPerDegLon(b[1])), b[1] + (((v * 3600) + (gaussian(rand) * 150)) / M_PER_DEG_LAT)];
    buoy.push(b);
  }

  return { positions, centroids, buoy };
};

export const interpolate = (steps: LonLat[][], hour: number): LonLat[] => {
  const i = Math.min(steps.length - 1, Math.max(0, Math.floor(hour)));
  const j = Math.min(steps.length - 1, i + 1);
  const f = Math.min(1, Math.max(0, hour - i));
  return steps[i].map((p, k) => [p[0] + ((steps[j][k][0] - p[0]) * f), p[1] + ((steps[j][k][1] - p[1]) * f)]);
};

const percentile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

export const boxOf = (points: LonLat[], coverage = 0.9): Box => {
  const tail = (1 - coverage) / 2;
  const lons = points.map((p) => p[0]).sort((x, y) => x - y);
  const lats = points.map((p) => p[1]).sort((x, y) => x - y);
  return { min: [percentile(lons, tail), percentile(lats, tail)], max: [percentile(lons, 1 - tail), percentile(lats, 1 - tail)] };
};

export const boxSizeKm = (box: Box) => {
  const midLat = (box.min[1] + box.max[1]) / 2;
  return { width: ((box.max[0] - box.min[0]) * mPerDegLon(midLat)) / 1000, height: ((box.max[1] - box.min[1]) * M_PER_DEG_LAT) / 1000 };
};

export const boxRing = (box: Box): LonLat[] => [[box.min[0], box.min[1]], [box.max[0], box.min[1]], [box.max[0], box.max[1]], [box.min[0], box.max[1]], [box.min[0], box.min[1]]];

export const shareInside = (box: Box, points: LonLat[]) => points.filter((p) => p[0] >= box.min[0] && p[0] <= box.max[0] && p[1] >= box.min[1] && p[1] <= box.max[1]).length / points.length;

export const splitBox = (box: Box, fraction: number): [Box, Box] => {
  const { width, height } = boxSizeKm(box);
  if (width >= height) {
    const x = box.min[0] + ((box.max[0] - box.min[0]) * fraction);
    return [{ min: box.min, max: [x, box.max[1]] }, { min: [x, box.min[1]], max: box.max }];
  }
  const y = box.min[1] + ((box.max[1] - box.min[1]) * fraction);
  return [{ min: [box.min[0], y], max: box.max }, { min: box.min, max: [box.max[0], y] }];
};

export interface HeatCell {
  box: Box;
  ratio: number;
}

export const heatGrid = (points: LonLat[], cellDeg: number): HeatCell[] => {
  const counts = new Map<string, number>();
  for (const p of points) {
    const key = `${ Math.floor(p[0] / cellDeg) }:${ Math.floor(p[1] / cellDeg) }`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const max = Math.max(...counts.values());
  return [...counts.entries()].map(([key, count]) => {
    const [i, j] = key.split(':').map(Number);
    return { box: { min: [i * cellDeg, j * cellDeg], max: [(i + 1) * cellDeg, (j + 1) * cellDeg] }, ratio: count / max };
  });
};

// 구역의 긴 변을 따라 왕복하는 평행선 수색(PS) 항적이다. 출발 위치에서 가까운 모서리부터 시작한다.
export const parallelSweep = (box: Box, spacingKm: number, from: LonLat): LonLat[] => {
  const { width, height } = boxSizeKm(box);
  const alongLat = height >= width;
  const legs = Math.max(2, Math.round((alongLat ? width : height) / spacingKm));
  const path: LonLat[] = [];
  for (let i = 0; i < legs; i++) {
    const f = (i + 0.5) / legs;
    const ends: LonLat[] = alongLat
      ? [[box.min[0] + ((box.max[0] - box.min[0]) * f), box.min[1]], [box.min[0] + ((box.max[0] - box.min[0]) * f), box.max[1]]]
      : [[box.min[0], box.min[1] + ((box.max[1] - box.min[1]) * f)], [box.max[0], box.min[1] + ((box.max[1] - box.min[1]) * f)]];
    path.push(...(i % 2 === 0 ? ends : ends.reverse()));
  }
  const candidates = [path, [...path].reverse(), path.map((p): LonLat => [box.min[0] + box.max[0] - p[0], p[1]]), path.map((p): LonLat => [p[0], box.min[1] + box.max[1] - p[1]])];
  return candidates.reduce((best, c) => (distanceKm(from, c[0]) < distanceKm(from, best[0]) ? c : best));
};

export const pathLengthKm = (path: LonLat[]) => path.slice(1).reduce((sum, p, i) => sum + distanceKm(path[i], p), 0);

export const pathUntil = (path: LonLat[], km: number): LonLat[] => {
  const out: LonLat[] = [path[0]];
  let left = Math.max(0, km);
  for (let i = 1; i < path.length; i++) {
    const seg = distanceKm(path[i - 1], path[i]);
    if (left <= seg) {
      const f = seg === 0 ? 0 : left / seg;
      out.push([path[i - 1][0] + ((path[i][0] - path[i - 1][0]) * f), path[i - 1][1] + ((path[i][1] - path[i - 1][1]) * f)]);
      return out;
    }
    out.push(path[i]);
    left -= seg;
  }
  return out;
};
