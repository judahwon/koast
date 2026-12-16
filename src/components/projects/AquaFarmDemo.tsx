import { useEffect, useMemo, useState } from 'react';
import AquaTwin3D from './AquaTwin3D';
import type { TwinTankInput, TwinTone } from './AquaTwin3D';

type SensorKey = 'temp' | 'dox' | 'ph' | 'orp' | 'waterrate' | 'waterlevel';
type Severity = 'critical' | 'major' | 'minor' | 'normal' | 'empty';

interface SensorDef {
  key: SensorKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  decimals: number;
  safe: [number, number];
  issue: string;
  severity: Exclude<Severity, 'normal' | 'empty'>;
}

interface Tank {
  id: string;
  group: 'A' | 'B';
  empty: boolean;
  values: Record<SensorKey, number>;
  history: Record<'temp' | 'dox', number[]>;
  stale: SensorKey[];
}

const SENSORS: SensorDef[] = [
  { key: 'temp', label: '수온', unit: '°C', min: 0, max: 35, decimals: 1, safe: [22, 30], issue: '수온 높음', severity: 'critical' },
  { key: 'dox', label: '용존산소', unit: 'ppm', min: 0, max: 13, decimals: 1, safe: [5, 13], issue: '용존산소 낮음', severity: 'major' },
  { key: 'ph', label: 'pH', unit: '', min: 0, max: 14, decimals: 2, safe: [6.5, 8.5], issue: 'pH 범위 밖', severity: 'minor' },
  { key: 'orp', label: 'ORP', unit: 'mV', min: -1000, max: 1000, decimals: 0, safe: [100, 450], issue: 'ORP 범위 밖', severity: 'minor' },
  { key: 'waterrate', label: '유량', unit: 'L/min', min: 0, max: 50, decimals: 1, safe: [12, 45], issue: '유량 부족', severity: 'major' },
  { key: 'waterlevel', label: '수위', unit: 'm', min: 0, max: 1, decimals: 2, safe: [0.55, 0.95], issue: '수위 낮음', severity: 'major' },
];

const SEVERITY: Record<Severity, { label: string; rank: number; dot: string; ring: string }> = {
  critical: { label: '위험', rank: 4, dot: 'bg-surface-danger-bold', ring: 'ring-line-danger' },
  major: { label: '주요', rank: 3, dot: 'bg-risk-2', ring: 'ring-risk-2' },
  minor: { label: '경미', rank: 2, dot: 'bg-surface-warning-bold', ring: 'ring-line-warning' },
  normal: { label: '정상', rank: 1, dot: 'bg-surface-success-bold', ring: 'ring-line-success' },
  empty: { label: '빈 수조', rank: 0, dot: 'bg-surface-disabled', ring: 'ring-line-on-inverse' },
};

// 빈 수조는 원본 현장처럼 물만 차 있고 뱀장어가 없다.
const EMPTY_WATER_LEVEL = 0.6;
const TWIN_TONE: Record<Severity, TwinTone> = { critical: 'CRITICAL', major: 'MAJOR', minor: 'MINOR', normal: 'NORMAL', empty: 'NORMAL' };

const HISTORY = 40;
const TICK_MS = 2000;
const EMPTY = new Set(['B1', 'B10']);

// 시연용 이상 상황: 수조마다 한 센서를 서서히 문제 방향으로 끌고 간다.
const DRIFTS: Record<string, { key: SensorKey; target: number } | { stale: SensorKey }> = {
  A4: { key: 'temp', target: 31.6 },
  B4: { key: 'dox', target: 4.3 },
  A9: { key: 'ph', target: 8.75 },
  B7: { stale: 'dox' },
};

const mulberry32 = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const jitter = (scale: number, rand: () => number = Math.random) => (rand() - 0.5) * 2 * scale;
const BASE: Record<SensorKey, [number, number]> = { temp: [25.6, 0.6], dox: [7.8, 0.6], ph: [7.3, 0.15], orp: [280, 30], waterrate: [26, 3], waterlevel: [0.78, 0.04] };
const STEP: Record<SensorKey, number> = { temp: 0.06, dox: 0.08, ph: 0.02, orp: 3, waterrate: 0.4, waterlevel: 0.004 };

// 서버와 클라이언트가 같은 초기값을 그리도록 시드를 고정한다.
const createTanks = (): Tank[] => {
  const rand = mulberry32(20240319);
  return (['A', 'B'] as const).flatMap((group) => Array.from({ length: 11 }, (_, i) => {
    const id = `${ group }${ i + 1 }`;
    const values = Object.fromEntries(SENSORS.map((s) => [s.key, BASE[s.key][0] + jitter(BASE[s.key][1], rand)])) as Tank['values'];
    const drift = DRIFTS[id];
    if (drift && 'key' in drift) values[drift.key] = drift.target;
    const stale = drift && 'stale' in drift ? [drift.stale] : [];
    const history = { temp: Array.from({ length: HISTORY }, (_, k) => values.temp - ((drift && 'key' in drift && drift.key === 'temp' ? 3 : 0) * (1 - (k / HISTORY))) + jitter(0.15, rand)), dox: Array.from({ length: HISTORY }, (_, k) => values.dox + ((drift && 'key' in drift && drift.key === 'dox' ? 2.5 : 0) * (1 - (k / HISTORY))) + jitter(0.2, rand)) };
    return { id, group, empty: EMPTY.has(id), values, history, stale };
  }));
};

const advance = (tanks: Tank[]): Tank[] => tanks.map((tank) => {
  if (tank.empty) return tank;
  const drift = DRIFTS[tank.id];
  const values = { ...tank.values };
  for (const s of SENSORS) {
    if (tank.stale.includes(s.key)) continue;
    const pull = drift && 'key' in drift && drift.key === s.key ? (drift.target - values[s.key]) * 0.12 : (BASE[s.key][0] - values[s.key]) * 0.05;
    values[s.key] = Math.min(s.max, Math.max(s.min, values[s.key] + pull + jitter(STEP[s.key])));
  }
  return {
    ...tank,
    values,
    history: {
      temp: [...tank.history.temp.slice(1), values.temp],
      dox: tank.stale.includes('dox') ? tank.history.dox : [...tank.history.dox.slice(1), values.dox],
    },
  };
});

const issuesOf = (tank: Tank) => {
  if (tank.empty) return [];
  const stale = tank.stale.map((key) => ({ text: `${ SENSORS.find((s) => s.key === key)?.label } 신호 없음`, severity: 'major' as Severity }));
  const ranged = SENSORS.filter((s) => !tank.stale.includes(s.key) && (tank.values[s.key] < s.safe[0] || tank.values[s.key] > s.safe[1])).map((s) => ({ text: `${ s.issue } ${ tank.values[s.key].toFixed(s.decimals) }${ s.unit }`, severity: s.severity as Severity }));
  return [...stale, ...ranged].sort((x, y) => SEVERITY[y.severity].rank - SEVERITY[x.severity].rank);
};

const severityOf = (tank: Tank): Severity => (tank.empty ? 'empty' : issuesOf(tank)[0]?.severity ?? 'normal');

function Sparkline({ values, safe, label }: { values: number[]; safe: [number, number]; label: string }) {
  const lo = Math.min(...values, safe[0]) - 0.3;
  const hi = Math.max(...values, safe[1]) + 0.3;
  const y = (v: number) => 56 - (((v - lo) / (hi - lo)) * 52);
  const points = values.map((v, i) => `${ ((i / (values.length - 1)) * 240).toFixed(1) },${ y(v).toFixed(1) }`).join(' ');
  return (
    <svg viewBox={'0 0 240 60'} className={'h-15 w-full'} role={'img'} aria-label={`${ label } 최근 변화`}>
      <rect x={0} y={y(safe[1])} width={240} height={Math.max(0, y(safe[0]) - y(safe[1]))} className={'fill-surface-success-bold/15'} />
      <polyline points={points} fill={'none'} strokeWidth={1.8} className={'stroke-brand-primary-light'} />
    </svg>
  );
}

export default function AquaFarmDemo() {
  const [tanks, setTanks] = useState(createTanks);
  const [selectedId, setSelectedId] = useState('A4');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setTanks((prev) => advance(prev));
      setTick((t) => t + 1);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const summary = useMemo(() => {
    const counts: Record<Severity, number> = { critical: 0, major: 0, minor: 0, normal: 0, empty: 0 };
    tanks.forEach((t) => counts[severityOf(t)]++);
    return counts;
  }, [tanks]);

  const selected = tanks.find((t) => t.id === selectedId) ?? tanks[0];
  const selectedIssues = issuesOf(selected);
  const selectedSeverity = severityOf(selected);

  const twinTanks = useMemo<TwinTankInput[]>(() => tanks.map((t, i) => ({
    name: t.id,
    group: t.group,
    tone: TWIN_TONE[severityOf(t)],
    issues: issuesOf(t).map((issue) => issue.text),
    waterLevel: t.empty ? EMPTY_WATER_LEVEL : t.values.waterlevel,
    eels: t.empty ? 0 : 8 + (i % 5),
  })), [tanks]);

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex flex-wrap items-center gap-3 border-b border-line-on-inverse px-4 py-3'}>
        <p className={'text-sm font-semibold'}>{'실증동 순환여과 수조 22개 (가상)'}</p>
        <ul className={'flex flex-wrap gap-3 text-xs text-content-on-inverse-secondary'}>
          {(['critical', 'major', 'minor', 'normal'] as Severity[]).map((s) => (
            <li key={s} className={'flex items-center gap-1.5'}>
              <span className={`size-2 rounded-full ${ SEVERITY[s].dot }`} aria-hidden={true} />
              {`${ SEVERITY[s].label } ${ summary[s] }`}
            </li>
          ))}
        </ul>
        <div className={'ml-auto flex items-center gap-3'}>
          <span className={'text-xs text-content-on-inverse-tertiary tabular-nums'}>{`센서 갱신 ${ tick }회 · 데모는 2초 주기`}</span>
          <div className={'flex rounded-lg border border-line-on-inverse p-0.5 text-xs font-medium'} role={'group'} aria-label={'수조 표시 범위'}>
            {[false, true].map((value) => (
              <button key={String(value)} type={'button'} aria-pressed={onlyAlerts === value} onClick={() => setOnlyAlerts(value)} className={`h-8 rounded-md px-3 transition-colors ${ onlyAlerts === value ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`}>
                {value ? '알림만' : '전체'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={'grid lg:grid-cols-[1fr_20rem]'}>
        <div className={'space-y-6 p-5 sm:p-6'}>
          {(['A', 'B'] as const).map((group) => (
            <section key={group} aria-label={`${ group } 그룹 수조`}>
              <h4 className={'text-xs font-semibold text-content-on-inverse-tertiary'}>{`${ group } 그룹`}</h4>
              <ul className={'mt-3 grid grid-cols-4 gap-3 sm:grid-cols-6 xl:grid-cols-11'}>
                {tanks.filter((t) => t.group === group).map((tank) => {
                  const severity = severityOf(tank);
                  const issue = issuesOf(tank)[0];
                  const dimmed = onlyAlerts && (severity === 'normal' || severity === 'empty');
                  return (
                    <li key={tank.id} className={`transition-opacity ${ dimmed ? 'opacity-25' : '' }`}>
                      <button
                        type={'button'}
                        onClick={() => setSelectedId(tank.id)}
                        aria-pressed={selectedId === tank.id}
                        aria-label={`${ tank.id } 수조, ${ SEVERITY[severity].label }${ issue ? `, ${ issue.text }` : '' }`}
                        className={`group relative flex aspect-square w-full flex-col items-center justify-end overflow-hidden rounded-full bg-surface-inverse-bold ring-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-line-focus-ring ${ SEVERITY[severity].ring } ${ selectedId === tank.id ? 'scale-105 outline-2 outline-offset-4 outline-content-on-inverse' : '' }`}
                      >
                        {!tank.empty && <span className={'absolute inset-x-0 bottom-0 bg-brand-primary-medium/45 transition-[height] duration-700'} style={{ height: `${ tank.values.waterlevel * 100 }%` }} aria-hidden={true} />}
                        <span className={'relative mb-[30%] text-xs font-bold'}>{tank.id}</span>
                        {severity !== 'normal' && severity !== 'empty' && <span className={`absolute top-[18%] size-2 animate-pulse rounded-full ${ SEVERITY[severity].dot }`} aria-hidden={true} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <ul className={'space-y-1.5 border-t border-line-on-inverse pt-4 text-sm'} aria-live={'polite'}>
            {tanks.flatMap((t) => issuesOf(t).slice(0, 1).map((issue) => ({ id: t.id, ...issue }))).sort((x, y) => SEVERITY[y.severity].rank - SEVERITY[x.severity].rank).map((issue) => (
              <li key={issue.id} className={'flex items-center gap-2'}>
                <span className={`size-2 shrink-0 rounded-full ${ SEVERITY[issue.severity].dot }`} aria-hidden={true} />
                <button type={'button'} onClick={() => setSelectedId(issue.id)} className={'font-semibold underline-offset-2 hover:underline'}>{issue.id}</button>
                <span className={'text-content-on-inverse-secondary tabular-nums'}>{issue.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <aside className={'border-t border-line-on-inverse p-5 lg:border-t-0 lg:border-l'} aria-label={'선택한 수조 정보'}>
          <div className={'flex items-baseline justify-between'}>
            <h4 className={'text-lg font-bold'}>{`${ selected.id } 수조`}</h4>
            <span className={'flex items-center gap-1.5 text-xs text-content-on-inverse-secondary'}>
              <span className={`size-2 rounded-full ${ SEVERITY[selectedSeverity].dot }`} aria-hidden={true} />
              {SEVERITY[selectedSeverity].label}
            </span>
          </div>
          {selected.empty
            ? <p className={'mt-4 text-sm text-content-on-inverse-tertiary'}>{'입식 전 빈 수조라서 센서값을 수집하지 않습니다.'}</p>
            : (
              <>
                {selectedIssues.length > 0 && (
                  <ul className={'mt-3 space-y-1 text-sm'}>
                    {selectedIssues.map((issue) => <li key={issue.text} className={'font-medium text-content-danger tabular-nums'}>{issue.text}</li>)}
                  </ul>
                )}
                <dl className={'mt-4 space-y-3'}>
                  {SENSORS.map((s) => {
                    const stale = selected.stale.includes(s.key);
                    const value = selected.values[s.key];
                    const out = !stale && (value < s.safe[0] || value > s.safe[1]);
                    return (
                      <div key={s.key}>
                        <div className={'flex items-baseline justify-between text-sm'}>
                          <dt className={'text-content-on-inverse-secondary'}>{s.label}</dt>
                          <dd className={`font-semibold tabular-nums ${ out ? 'text-content-danger' : '' }`}>{stale ? '신호 없음' : `${ value.toFixed(s.decimals) } ${ s.unit }`}</dd>
                        </div>
                        <div className={'relative mt-1.5 h-1.5 rounded-full bg-surface-inverse-bold'} aria-hidden={true}>
                          <span className={'absolute inset-y-0 rounded-full bg-surface-success-bold/30'} style={{ left: `${ ((s.safe[0] - s.min) / (s.max - s.min)) * 100 }%`, right: `${ 100 - (((s.safe[1] - s.min) / (s.max - s.min)) * 100) }%` }} />
                          {!stale && <span className={`absolute top-1/2 size-2.5 -translate-1/2 rounded-full transition-[left] duration-700 ${ out ? 'bg-surface-danger-bold' : 'bg-content-on-inverse' }`} style={{ left: `${ ((value - s.min) / (s.max - s.min)) * 100 }%` }} />}
                        </div>
                      </div>
                    );
                  })}
                </dl>
                <div className={'mt-6 space-y-3'}>
                  <div>
                    <p className={'text-xs text-content-on-inverse-tertiary'}>{'수온 최근 변화'}</p>
                    <Sparkline values={selected.history.temp} safe={[22, 30]} label={'수온'} />
                  </div>
                  <div>
                    <p className={'text-xs text-content-on-inverse-tertiary'}>{selected.stale.includes('dox') ? '용존산소 최근 변화 (수신 중단)' : '용존산소 최근 변화'}</p>
                    <Sparkline values={selected.history.dox} safe={[5, 11]} label={'용존산소'} />
                  </div>
                </div>
              </>
            )}
        </aside>
      </div>

      <AquaTwin3D tanks={twinTanks} selectedName={selectedId} onSelect={setSelectedId} />
    </div>
  );
}
