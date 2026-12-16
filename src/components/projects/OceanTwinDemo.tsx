import { useEffect, useMemo, useRef, useState } from 'react';
import { ViewControls } from './mapZoom';
import { CATCH_STEPS, DATES, SPECIES, STEP, catchAt, cellId, dateLabel, type Cell, type DateId, type SpeciesId } from './oceanTwin/catchModel';
import type { CatchScene, ViewMode } from './oceanTwin/catchScene';

interface Props {
  base: string;
}

type Side = 'a' | 'b';
type Condition = { species: SpeciesId; date: DateId };
type Hover = { side: Side; index: number; x: number; y: number } | null;

const SIDES: { id: Side; label: string; role: string }[] = [
  { id: 'a', label: 'A', role: '기준' },
  { id: 'b', label: 'B', role: '비교' },
];
const ZOOM_STEP = 1.2;

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Tailwind v4 토큰은 oklch 라 three 의 Color 가 못 읽어서 캔버스에 칠해 sRGB 값을 읽는다.
const rgbOf = (name: string): [number, number, number] => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ctx) return [128, 128, 128];
  ctx.fillStyle = cssVar(name);
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
};

const css = ([r, g, b]: number[]) => `rgb(${ r }, ${ g }, ${ b })`;
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + ((b[i] - v) * t)));
const signed = (v: number) => `${ v > 0 ? '+' : '' }${ v.toLocaleString() }`;

export default function OceanTwinDemo({ base }: Props) {
  const hostA = useRef<HTMLDivElement>(null);
  const hostB = useRef<HTMLDivElement>(null);
  const scenesRef = useRef<Partial<Record<Side, CatchScene>>>({});
  const [data, setData] = useState<{ cells: Cell[]; land: [number, number][][] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<ViewMode>('3D');
  const [conditions, setConditions] = useState<Record<Side, Condition>>({ a: { species: 'squid', date: 'd0' }, b: { species: 'squid', date: 'lastYear' } });
  const [selected, setSelected] = useState(-1);
  const [hover, setHover] = useState<Hover>(null);
  const downRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`${ base }/demo/odt/sea-cells.json`).then((r) => r.json() as Promise<[number, number][]>),
      fetch(`${ base }/demo/odt/land.json`).then((r) => r.json() as Promise<[number, number][][]>),
    ])
      .then(([cells, land]) => {
        if (!cancelled) setData({ cells: cells.map(([lon, lat]) => ({ lon, lat, id: cellId(lon, lat) })), land });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [base]);

  const values = useMemo(() => {
    const cells = data?.cells ?? [];
    const of = (c: Condition) => cells.map((cell) => catchAt(c.species, c.date, cell.lon + (STEP / 2), cell.lat + (STEP / 2)));
    return { a: of(conditions.a), b: of(conditions.b) };
  }, [data, conditions]);

  useEffect(() => {
    const a = hostA.current;
    const b = hostB.current;
    if (!data || !a || !b) return;
    let disposed = false;
    import('./oceanTwin/catchScene').then(({ CatchScene: Scene }) => {
      if (disposed) return;
      const sea = rgbOf('--bg-inverse-bolder');
      const high = rgbOf('--chart-catch');
      const palette = {
        sea: css(sea),
        land: css(rgbOf('--bg-inverse-bold')),
        coast: css(rgbOf('--content-on-inverse-tertiary')),
        catchLow: css(mix(sea, high, 0.22)),
        catchHigh: css(high),
        selected: css(rgbOf('--content-on-inverse')),
      };
      const instant = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const sceneA = new Scene(a, data.cells, data.land, palette, instant);
      const sceneB = new Scene(b, data.cells, data.land, palette, instant);
      sceneA.onCameraChange = (state) => sceneB.applyCamera(state);
      sceneB.onCameraChange = (state) => sceneA.applyCamera(state);
      scenesRef.current = { a: sceneA, b: sceneB };
      setReady(true);
    }).catch(() => {
      if (!disposed) setFailed(true);
    });
    return () => {
      disposed = true;
      scenesRef.current.a?.dispose();
      scenesRef.current.b?.dispose();
      scenesRef.current = {};
      setReady(false);
    };
  }, [data]);

  useEffect(() => {
    if (!ready) return;
    scenesRef.current.a?.setValues(values.a, selected);
    scenesRef.current.b?.setValues(values.b, selected);
  }, [ready, values, selected]);

  useEffect(() => {
    if (!ready) return;
    scenesRef.current.a?.setMode(mode);
    scenesRef.current.b?.setMode(mode);
  }, [ready, mode]);

  useEffect(() => {
    const hosts = [hostA.current, hostB.current].filter((h): h is HTMLDivElement => Boolean(h));
    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey) return;
      e.preventDefault();
      // 브라우저에 따라 Shift+휠이 가로 스크롤(deltaX)로 바뀌어 들어온다.
      const delta = e.deltaY || e.deltaX;
      if (delta) scenesRef.current.a?.zoom(delta > 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    };
    hosts.forEach((h) => h.addEventListener('wheel', onWheel, { passive: false }));
    return () => hosts.forEach((h) => h.removeEventListener('wheel', onWheel));
  }, []);

  const pointerHandlers = (side: Side) => ({
    onPointerDown: (e: React.PointerEvent) => {
      downRef.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: React.PointerEvent) => {
      const down = downRef.current;
      // 끌어서 시점을 돌린 경우는 선택으로 치지 않는다.
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const index = scenesRef.current[side]?.pick(e.clientX, e.clientY) ?? -1;
      if (index >= 0) setSelected(index);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.buttons) {
        setHover(null);
        return;
      }
      const index = scenesRef.current[side]?.pick(e.clientX, e.clientY) ?? -1;
      const rect = e.currentTarget.getBoundingClientRect();
      setHover(index >= 0 ? { side, index, x: e.clientX - rect.left, y: e.clientY - rect.top } : null);
    },
    onPointerLeave: () => setHover(null),
  });

  const cells = data?.cells ?? [];
  const total = (side: Side) => values[side].reduce((sum, v) => sum + v, 0);
  const totalA = total('a');
  const totalB = total('b');
  const diffs = cells
    .map((cell, i) => ({ cell, i, a: values.a[i], b: values.b[i], d: values.a[i] - values.b[i] }))
    .sort((x, y) => Math.abs(y.d) - Math.abs(x.d))
    .slice(0, 5);
  const pick = selected >= 0 && cells[selected] ? { cell: cells[selected], a: values.a[selected], b: values.b[selected] } : null;
  const update = (side: Side, patch: Partial<Condition>) => setConditions((c) => ({ ...c, [side]: { ...c[side], ...patch } }));
  const describe = (side: Side) => `${ SPECIES.find((s) => s.id === conditions[side].species)?.label } · ${ DATES.find((d) => d.id === conditions[side].date)?.label } (${ dateLabel(conditions[side].date) })`;

  const segment = (active: boolean) => `h-8 cursor-pointer rounded-md px-3 transition-colors ${ active ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`;
  const glass = 'rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 backdrop-blur-sm';
  const select = 'h-8 cursor-pointer rounded-md border border-line-on-inverse bg-surface-inverse-bolder px-2 text-xs text-content-on-inverse';

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line-on-inverse px-4 py-3 text-xs'}>
        <div className={'flex rounded-lg border border-line-on-inverse p-0.5 font-medium'} role={'group'} aria-label={'보기 방식'}>
          {(['3D', '2D'] as const).map((m) => (
            <button key={m} type={'button'} aria-pressed={mode === m} onClick={() => setMode(m)} className={segment(mode === m)}>{m === '3D' ? '3D 기둥' : '2D 격자'}</button>
          ))}
        </div>
        <div className={'flex items-center gap-2'}>
          <span className={'text-content-on-inverse-tertiary'}>{'예측 어획량(kg)'}</span>
          <ol className={'flex gap-0.5'}>
            {CATCH_STEPS.map((step, i) => (
              <li key={step} className={'flex w-9 flex-col gap-1'}>
                <span className={'h-2 rounded-sm'} style={{ backgroundColor: `color-mix(in srgb, var(--chart-catch) ${ Math.round(22 + (((i + 1) / CATCH_STEPS.length) * 78)) }%, var(--bg-inverse-bolder))` }} aria-hidden={true} />
                <span className={'text-content-on-inverse-secondary tabular-nums'}>{i === CATCH_STEPS.length - 1 ? `${ step }+` : step}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className={'text-content-on-inverse-tertiary lg:ml-auto'}>{mode === '3D' ? '기둥 높이가 예측 어획량입니다. 두 지도의 시점이 함께 움직입니다.' : '격자 색이 예측 어획량입니다. 두 지도의 시점이 함께 움직입니다.'}</p>
      </div>

      <div className={'grid lg:grid-cols-2'}>
        {SIDES.map(({ id, label, role }) => (
          <div key={id} className={`relative h-96 lg:h-136 ${ id === 'b' ? 'border-t border-line-on-inverse lg:border-t-0 lg:border-l' : '' }`}>
            <div ref={id === 'a' ? hostA : hostB} className={'absolute inset-0'} role={'application'} aria-label={`${ role } 지도 ${ label }: ${ describe(id) } 격자별 예측 어획량. 끌어서 시점을 돌리고, 격자를 누르면 두 지도에서 함께 선택됩니다.`} {...pointerHandlers(id)} />

            <div className={`absolute top-3 left-3 flex flex-wrap items-center gap-2 p-2 text-xs ${ glass }`}>
              <span className={'flex size-6 items-center justify-center rounded-md bg-surface-inverse-bolder font-bold'}>{label}</span>
              <label className={'sr-only'} htmlFor={`odt-species-${ id }`}>{`${ role } 어종`}</label>
              <select id={`odt-species-${ id }`} value={conditions[id].species} onChange={(e) => update(id, { species: e.target.value as SpeciesId })} className={select}>
                {SPECIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
              <label className={'sr-only'} htmlFor={`odt-date-${ id }`}>{`${ role } 날짜`}</label>
              <select id={`odt-date-${ id }`} value={conditions[id].date} onChange={(e) => update(id, { date: e.target.value as DateId })} className={select}>
                {DATES.map((d) => <option key={d.id} value={d.id}>{`${ d.label } · ${ dateLabel(d.id) }`}</option>)}
              </select>
              <span className={'px-1 font-semibold tabular-nums'}>{`${ (total(id) / 1000).toFixed(1) }t`}</span>
            </div>

            {hover?.side === id && cells[hover.index] && (
              <div className={`pointer-events-none absolute z-10 px-2.5 py-1.5 text-xs ${ glass }`} style={{ left: hover.x + 12, top: hover.y + 12 }}>
                <p className={'font-semibold'}>{cells[hover.index].id}</p>
                <p className={'text-content-on-inverse-secondary tabular-nums'}>{`A ${ values.a[hover.index] }kg · B ${ values.b[hover.index] }kg`}</p>
              </div>
            )}

            {failed && <p className={'absolute inset-0 flex items-center justify-center text-sm text-content-on-inverse-tertiary'}>{'3D 지도를 불러오지 못했습니다.'}</p>}
            {id === 'b' && !failed && (
              <ViewControls onReset={() => scenesRef.current.a?.reset()} onZoom={(dir) => scenesRef.current.a?.zoom(dir > 0 ? 1 / ZOOM_STEP : ZOOM_STEP)} resetLabel={'시점 초기화'} className={'absolute right-4 bottom-4'} />
            )}
          </div>
        ))}
      </div>

      <div className={'grid gap-6 border-t border-line-on-inverse p-5 text-sm lg:grid-cols-[1fr_1.4fr_1fr]'}>
        <dl className={'grid gap-3 self-start sm:grid-cols-3 lg:grid-cols-1'}>
          {[
            { label: `A 합계 · ${ describe('a') }`, value: `${ (totalA / 1000).toFixed(1) }t` },
            { label: `B 합계 · ${ describe('b') }`, value: `${ (totalB / 1000).toFixed(1) }t` },
            { label: 'A − B', value: `${ signed(Math.round((totalA - totalB) / 100) / 10) }t (${ totalB ? `${ signed(Math.round(((totalA - totalB) / totalB) * 100)) }%` : '-' })` },
          ].map((item) => (
            <div key={item.label} className={'rounded-lg border border-line-on-inverse p-3'}>
              <dt className={'text-xs text-content-on-inverse-tertiary'}>{item.label}</dt>
              <dd className={'mt-1 font-semibold tabular-nums'}>{item.value}</dd>
            </div>
          ))}
        </dl>

        <div>
          <p className={'text-xs text-content-on-inverse-tertiary'}>{'차이가 큰 격자'}</p>
          <table className={'mt-2 w-full text-xs'}>
            <thead className={'text-content-on-inverse-tertiary'}>
              <tr>
                <th scope={'col'} className={'py-1.5 text-left font-medium'}>{'격자'}</th>
                <th scope={'col'} className={'py-1.5 text-right font-medium'}>{'A'}</th>
                <th scope={'col'} className={'py-1.5 text-right font-medium'}>{'B'}</th>
                <th scope={'col'} className={'py-1.5 text-right font-medium'}>{'A − B'}</th>
              </tr>
            </thead>
            <tbody>
              {diffs.map((row) => (
                <tr key={row.cell.id} className={`border-t border-line-on-inverse ${ row.i === selected ? 'bg-surface-inverse-bold' : '' }`}>
                  <td className={'py-1.5'}>
                    <button type={'button'} onClick={() => setSelected(row.i)} className={'cursor-pointer font-medium underline-offset-2 hover:underline'}>{row.cell.id}</button>
                  </td>
                  <td className={'py-1.5 text-right tabular-nums'}>{`${ row.a }kg`}</td>
                  <td className={'py-1.5 text-right tabular-nums'}>{`${ row.b }kg`}</td>
                  <td className={'py-1.5 text-right font-semibold tabular-nums'}>{signed(row.d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={'rounded-lg border border-line-on-inverse p-4'} aria-live={'polite'}>
          {pick ? (
            <>
              <div className={'flex items-baseline justify-between'}>
                <p className={'font-semibold'}>{pick.cell.id}</p>
                <p className={'text-xs text-content-on-inverse-tertiary tabular-nums'}>{`${ (pick.cell.lat + (STEP / 2)).toFixed(2) }°N ${ (pick.cell.lon + (STEP / 2)).toFixed(2) }°E`}</p>
              </div>
              <ul className={'mt-4 space-y-3'}>
                {SIDES.map(({ id, label }) => (
                  <li key={id} className={'text-xs'}>
                    <div className={'flex justify-between gap-3'}>
                      <span className={'text-content-on-inverse-tertiary'}>{`${ label } · ${ describe(id) }`}</span>
                      <span className={'font-semibold tabular-nums'}>{`${ pick[id] }kg`}</span>
                    </div>
                    <span className={'mt-1.5 block h-1.5 rounded-full bg-surface-inverse-bold'}>
                      <span className={'block h-full rounded-full'} style={{ width: `${ Math.min(100, (pick[id] / Math.max(1, pick.a, pick.b)) * 100) }%`, backgroundColor: id === 'a' ? 'var(--chart-catch)' : 'var(--content-on-inverse-tertiary)' }} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className={'mt-4 text-xs text-content-on-inverse-secondary'}>{`A 가 B 보다 ${ signed(pick.a - pick.b) }kg`}</p>
            </>
          ) : (
            <p className={'text-xs text-content-on-inverse-tertiary'}>{'지도에서 격자를 누르거나 표에서 격자를 고르면 두 조건의 예측을 나란히 비교합니다.'}</p>
          )}
        </div>
      </div>
    </div>
  );
}
