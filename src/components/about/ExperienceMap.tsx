import { useState, useSyncExternalStore } from 'react';

interface MapProject {
  id: string;
  title: string;
  category: string;
}

interface MapSubfield {
  id: string;
  title: string;
  projects: MapProject[];
}

interface MapDomain {
  id: string;
  label: string;
  title: string;
  subfields: MapSubfield[];
}

interface Props {
  base: string;
  domains: MapDomain[];
}

// 노드 높이(h-18)와 간격(gap-3)이 이 값과 같아야 연결선 끝이 노드 가운데에 닿는다.
const ROW = 72;
const GAP = 12;
const LINK_WIDTH = 80;

const subscribeNothing = () => () => {};
const readRequestedDomain = () => new URLSearchParams(window.location.search).get('domain');

const rowCenter = (index: number) => (index * (ROW + GAP)) + (ROW / 2);
const columnHeight = (count: number) => (count * (ROW + GAP)) - GAP;

const nodeClass = 'flex h-18 w-full flex-col justify-center rounded-xl border px-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring';
const idleClass = 'border-line-secondary bg-surface-primary hover:border-line-info';
const selectedClass = 'border-line-info bg-interactive-selected';
const columnLabelClass = 'text-sm font-semibold text-content-tertiary';

function Links({ from, count, height }: { from: number; count: number; height: number }) {
  const mid = LINK_WIDTH / 2;

  return (
    <svg width={LINK_WIDTH} height={height} viewBox={`0 0 ${ LINK_WIDTH } ${ height }`} fill={'none'} aria-hidden={'true'} className={'stroke-line-info'}>
      {Array.from({ length: count }, (_, index) => (
        <path key={index} d={`M0 ${ rowCenter(from) } C${ mid } ${ rowCenter(from) } ${ mid } ${ rowCenter(index) } ${ LINK_WIDTH } ${ rowCenter(index) }`} strokeWidth={1.5} />
      ))}
    </svg>
  );
}

export default function ExperienceMap({ base, domains }: Props) {
  // 서버 렌더링 결과와 어긋나지 않도록 ?domain= 은 하이드레이션 뒤에 읽는다.
  const requested = useSyncExternalStore(subscribeNothing, readRequestedDomain, () => null);
  const [selection, setSelection] = useState<{ domainId: string; subfieldId?: string } | null>(null);

  const selectDomain = (id: string) => setSelection({ domainId: id });
  const setSubfieldId = (id: string) => setSelection({ domainId: domain.id, subfieldId: id });

  const domainIndex = Math.max(domains.findIndex((item) => item.id === (selection?.domainId ?? requested)), 0);
  const domain = domains[domainIndex];
  const subfieldIndex = Math.max(domain.subfields.findIndex((subfield) => subfield.id === selection?.subfieldId), 0);
  const subfield = domain.subfields[subfieldIndex];
  const height = columnHeight(Math.max(domains.length, domain.subfields.length, subfield.projects.length));

  return (
    <div>
      <div className={'hidden lg:block'}>
        <div className={'grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)_5rem_minmax(0,1.5fr)]'}>
          <p className={columnLabelClass}>{'분야'}</p>
          <span />
          <p className={columnLabelClass}>{'세부 분야'}</p>
          <span />
          <p className={columnLabelClass}>{'프로젝트'}</p>
        </div>

        <div className={'mt-4 grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)_5rem_minmax(0,1.5fr)]'} style={{ minHeight: height }}>
          <ul className={'flex flex-col gap-3'}>
            {domains.map((item) => (
              <li key={item.id}>
                <button type={'button'} onClick={() => selectDomain(item.id)} aria-pressed={item.id === domain.id} className={`${ nodeClass } ${ item.id === domain.id ? selectedClass : idleClass }`}>
                  <span className={'text-lg font-bold text-content-primary'}>{item.title}</span>
                  <span className={'truncate text-sm text-content-secondary'}>{item.label}</span>
                </button>
              </li>
            ))}
          </ul>

          <Links from={domainIndex} count={domain.subfields.length} height={height} />

          <ul className={'flex flex-col gap-3'}>
            {domain.subfields.map((item) => (
              <li key={item.id}>
                <button type={'button'} onClick={() => setSubfieldId(item.id)} aria-pressed={item.id === subfield.id} className={`${ nodeClass } ${ item.id === subfield.id ? selectedClass : idleClass }`}>
                  <span className={'text-lg font-bold text-content-primary'}>{item.title}</span>
                  <span className={'text-sm text-content-secondary'}>{`프로젝트 ${ item.projects.length }건`}</span>
                </button>
              </li>
            ))}
          </ul>

          <Links from={subfieldIndex} count={subfield.projects.length} height={height} />

          <ul className={'flex flex-col gap-3'}>
            {subfield.projects.map((project) => (
              <li key={project.id}>
                <a href={`${ base }/projects/${ project.id }`} className={`${ nodeClass } ${ idleClass }`}>
                  <span className={'truncate text-base font-bold text-content-primary'}>{project.title}</span>
                  <span className={'truncate text-sm text-content-interactive-primary'}>{`${ project.category } · 데모 보기 →`}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className={'space-y-3 lg:hidden'}>
        {domains.map((item) => (
          <details key={item.id} open={item.id === domain.id} className={'group rounded-xl border border-line-secondary bg-surface-primary'}>
            <summary className={'flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl px-5 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring [&::-webkit-details-marker]:hidden'}>
              <span>
                <span className={'block text-lg font-bold text-content-primary'}>{item.title}</span>
                <span className={'block text-sm text-content-secondary'}>{item.label}</span>
              </span>
              <span aria-hidden={'true'} className={'text-content-tertiary transition-transform group-open:rotate-180'}>{'▾'}</span>
            </summary>
            <div className={'space-y-5 border-t border-line-secondary p-5'}>
              {item.subfields.map((sub) => (
                <div key={sub.id}>
                  <p className={'text-sm font-semibold text-content-tertiary'}>{sub.title}</p>
                  <ul className={'mt-2 space-y-2'}>
                    {sub.projects.map((project) => (
                      <li key={project.id}>
                        <a href={`${ base }/projects/${ project.id }`} className={'block rounded-lg bg-surface-card px-4 py-3 text-base font-semibold text-content-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring'}>
                          {project.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
