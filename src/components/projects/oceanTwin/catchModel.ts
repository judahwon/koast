export type SpeciesId = 'squid' | 'hairtail' | 'anchovy' | 'mackerel';
export type DateId = 'yesterday' | 'd0' | 'd1' | 'd2' | 'd3' | 'lastYear';
export type Cell = { lon: number; lat: number; id: string };

export const STEP = 0.25;
export const BASE_DATE = new Date(2026, 4, 12);

// 어장 중심·폭·규모와 하루 이동량은 시연용으로 정한 값이다.
export const SPECIES: { id: SpeciesId; label: string; spots: { lon: number; lat: number; spread: number; peak: number; drift: [number, number] }[] }[] = [
  { id: 'squid', label: '살오징어', spots: [{ lon: 130.4, lat: 37.6, spread: 0.7, peak: 620, drift: [0.12, 0.08] }, { lon: 129.6, lat: 35.6, spread: 0.5, peak: 340, drift: [0.05, 0.12] }] },
  { id: 'hairtail', label: '갈치', spots: [{ lon: 126.4, lat: 32.9, spread: 0.6, peak: 540, drift: [0.1, 0.05] }, { lon: 127.9, lat: 33.6, spread: 0.45, peak: 300, drift: [0.06, 0.04] }] },
  { id: 'anchovy', label: '멸치', spots: [{ lon: 128.2, lat: 34.6, spread: 0.45, peak: 480, drift: [0.08, -0.02] }, { lon: 126.3, lat: 34.4, spread: 0.4, peak: 260, drift: [0.05, 0.03] }] },
  { id: 'mackerel', label: '고등어', spots: [{ lon: 128.9, lat: 33.4, spread: 0.6, peak: 560, drift: [0.07, 0.1] }, { lon: 125.6, lat: 33.6, spread: 0.5, peak: 280, drift: [0.12, 0.05] }] },
];

export const DATES: { id: DateId; label: string; offset: number }[] = [
  { id: 'yesterday', label: '어제', offset: -1 },
  { id: 'd0', label: '기준일', offset: 0 },
  { id: 'd1', label: 'D+1', offset: 1 },
  { id: 'd2', label: 'D+2', offset: 2 },
  { id: 'd3', label: 'D+3', offset: 3 },
  { id: 'lastYear', label: '1년 전', offset: -365 },
];

export const CATCH_STEPS = [0, 50, 100, 200, 500];

const hash = (x: number, y: number) => {
  const s = Math.sin((x * 127.1) + (y * 311.7)) * 43758.5453;
  return s - Math.floor(s);
};

export const catchAt = (species: SpeciesId, date: DateId, lon: number, lat: number) => {
  const def = SPECIES.find((s) => s.id === species) ?? SPECIES[0];
  const lastYear = date === 'lastYear';
  const day = lastYear ? 0 : (DATES.find((d) => d.id === date)?.offset ?? 0);
  const sum = def.spots.reduce((acc, spot, i) => {
    // 1년 전은 같은 계절이라도 어장이 조금 남서쪽에 있고 규모가 작았다고 가정한다.
    const cx = spot.lon + (spot.drift[0] * day) - (lastYear ? 0.6 - (i * 0.3) : 0);
    const cy = spot.lat + (spot.drift[1] * day) - (lastYear ? 0.4 : 0);
    const d2 = (((lon - cx) ** 2) + ((lat - cy) ** 2)) / (spot.spread ** 2);
    return acc + (spot.peak * (lastYear ? 0.7 : 1) * Math.exp(-d2) * (0.9 + (0.25 * Math.sin(day + spot.lon))));
  }, 0);
  return Math.max(0, Math.round(sum * (0.75 + (0.5 * hash(lon + day + (lastYear ? 7 : 0), lat)))));
};

export const stepOf = (value: number) => CATCH_STEPS.filter((s) => value >= s).length - 1;

export const cellId = (lon: number, lat: number) => `GR2_${ String.fromCharCode(65 + Math.round((lon - 124) / STEP)) }${ Math.round((lat - 32) / STEP) + 1 }`;

export const dateLabel = (date: DateId) => {
  const def = DATES.find((d) => d.id === date) ?? DATES[1];
  const d = new Date(BASE_DATE.getTime() + (def.offset * 86400000));
  return `${ d.getFullYear() }.${ String(d.getMonth() + 1).padStart(2, '0') }.${ String(d.getDate()).padStart(2, '0') }`;
};
