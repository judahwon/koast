import { useEffect, useRef } from 'react';
import { RotateCw } from 'lucide-react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import OSM from 'ol/source/OSM';
import VectorSource from 'ol/source/Vector';
import { Circle, Fill, Stroke, Style } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { fromLonLat } from 'ol/proj';

import { bindShiftWheelZoom, MapControls } from '@/components/projects/mapZoom';

interface Props {
  lng: number;
  lat: number;
  label: string;
  route: { from: string; note: string; path: number[][] };
}

const DRAW_MS = 3200;
const FIT_PADDING = [72, 56, 72, 56];

export default function LocationMap({ lng, lat, label, route }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const playRef = useRef<() => void>(() => {});
  const fitRef = useRef<(duration?: number) => void>(() => {});

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;

    const css = getComputedStyle(document.documentElement);
    const token = (name: string) => css.getPropertyValue(name).trim();
    const routeColor = token('--content-danger');
    const surface = token('--bg-primary');
    const path = route.path.map((p) => fromLonLat(p));
    const full = new LineString(path);
    const length = full.getLength();
    const dot = (color: string, radius: number) => new Style({ image: new Circle({ radius, fill: new Fill({ color }), stroke: new Stroke({ color: surface, width: 3 }) }) });

    const line = new Feature(new LineString([path[0], path[0]]));
    const walker = new Feature(new Point(path[0]));
    const routeLayer = new VectorLayer({
      source: new VectorSource({ features: [line] }),
      style: [
        new Style({ stroke: new Stroke({ color: surface, width: 8 }) }),
        new Style({ stroke: new Stroke({ color: routeColor, width: 4 }) }),
      ],
    });
    const start = new Feature(new Point(path[0]));
    start.setStyle(dot(routeColor, 6));
    walker.setStyle(dot(routeColor, 5));
    const office = new Feature(new Point(fromLonLat([lng, lat])));
    office.setStyle(dot(token('--color-brand-primary'), 9));
    const pointLayer = new VectorLayer({ source: new VectorSource({ features: [start, walker, office] }) });

    const map = new OlMap({
      target,
      layers: [new TileLayer({ source: new OSM({ attributions: [] }) }), routeLayer, pointLayer],
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: fromLonLat([lng, lat]), zoom: 16, minZoom: 11, maxZoom: 19 }),
    });

    const fit = (duration = 0) => map.getView().fit(full.getExtent(), { padding: FIT_PADDING, duration });
    fit();

    let rafId = 0;
    const draw = (ratio: number) => {
      const coords: number[][] = [path[0]];
      let remaining = length * ratio;
      for (let i = 1; i < path.length && remaining > 0; i++) {
        const segment = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
        const t = Math.min(1, remaining / segment);
        coords.push([path[i - 1][0] + ((path[i][0] - path[i - 1][0]) * t), path[i - 1][1] + ((path[i][1] - path[i - 1][1]) * t)]);
        remaining -= segment;
      }
      if (coords.length === 1) coords.push(path[0]);
      line.setGeometry(new LineString(coords));
      walker.setGeometry(new Point(coords[coords.length - 1]));
    };
    const play = () => {
      cancelAnimationFrame(rafId);
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        draw(1);
        return;
      }
      const startedAt = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startedAt) / DRAW_MS);
        draw(t * t * (3 - (2 * t)));
        if (t < 1) rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    };

    // 지도가 화면에 들어올 때마다 경로를 처음부터 다시 그린다.
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) play();
    }, { threshold: 0.4 });
    visibility.observe(target);

    mapRef.current = map;
    playRef.current = play;
    fitRef.current = fit;
    const unbindZoom = bindShiftWheelZoom(map);

    return () => {
      cancelAnimationFrame(rafId);
      visibility.disconnect();
      unbindZoom();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
    };
  }, [lng, lat, route]);

  const chip = 'rounded-lg bg-surface-inverse-bold/80 px-3 py-2 text-sm text-content-on-inverse backdrop-blur-sm';

  return (
    <div className={'relative isolate h-96 overflow-hidden rounded-2xl border border-line-secondary bg-surface-secondary lg:h-120'}>
      <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={`${ route.from }에서 ${ label }까지 걸어오는 길 지도. 드래그해서 이동할 수 있습니다.`} />
      <div className={'absolute top-4 left-4 flex flex-col items-start gap-2'}>
        <p className={chip}>
          <span className={'font-semibold'}>{`${ route.from } → ${ label }`}</span>
          <span className={'ml-2 text-content-on-inverse-secondary'}>{route.note}</span>
        </p>
        <button type={'button'} onClick={() => playRef.current()} className={`inline-flex cursor-pointer items-center gap-1.5 transition-colors hover:bg-surface-inverse-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring ${ chip }`}>
          <RotateCw className={'size-4'} aria-hidden={true} />
          {'경로 다시 보기'}
        </button>
      </div>
      <MapControls mapRef={mapRef} onReset={() => fitRef.current(400)} className={'absolute right-4 bottom-4'} />
      <a href={'https://www.openstreetmap.org/copyright'} target={'_blank'} rel={'noopener noreferrer'} className={'absolute bottom-2 left-2 rounded-sm bg-surface-primary/80 px-1.5 py-0.5 text-[11px] text-content-secondary hover:text-content-primary'}>
        {'© OpenStreetMap contributors'}
      </a>
    </div>
  );
}
