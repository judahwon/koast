export interface Subfield {
  id: string;
  title: string;
  projectIds: string[];
}

export interface Domain {
  id: 'safety' | 'weather' | 'fishery' | 'disaster';
  label: string;
  title: string;
  description: string;
  // 비어 있으면 카드에 점선 상자로 표시된다.
  aiUsage: string;
  subfields: Subfield[];
}

export const DOMAINS: Domain[] = [
  {
    id: 'safety',
    label: '해양경찰·방제',
    title: '해양 안전',
    description: '해양 사고가 났을 때 표류와 확산을 예측하고, 수색과 방제 계획을 세우는 시스템을 만듭니다.',
    aiUsage: '',
    subfields: [
      { id: 'sar', title: '수색구조', projectIds: ['aisar'] },
      { id: 'oil-spill', title: '유류 유출·방제', projectIds: ['marine-pollution'] },
    ],
  },
  {
    id: 'weather',
    label: '기상청·항공기상',
    title: '기상',
    description: '해양기상 포털, 항공 위험기상 예측, 관측망 통합관리처럼 기상 기관이 매일 쓰는 시스템을 구축하고 운영합니다.',
    aiUsage: '',
    subfields: [
      { id: 'marine-weather', title: '해양기상', projectIds: ['marine-weather'] },
      { id: 'aviation-weather', title: '항공기상', projectIds: ['narae-weather'] },
      { id: 'observation', title: '관측 통합관리', projectIds: ['nims-imod'] },
    ],
  },
  {
    id: 'fishery',
    label: '수산·원양어업',
    title: '수산',
    description: '원양어선 전자 모니터링, 어획량 예측, 스마트 양식장 운영까지 수산 현장의 데이터를 다룹니다.',
    aiUsage: '',
    subfields: [
      { id: 'em', title: '전자 모니터링', projectIds: ['iuu-em'] },
      { id: 'catch', title: '어획 예측', projectIds: ['ocean-digital-twin'] },
      { id: 'aquaculture', title: '스마트 양식', projectIds: ['aqua-farm'] },
    ],
  },
  {
    id: 'disaster',
    label: '산림·재난',
    title: '재난',
    description: '산불 확산 예측 모델에 들어가는 연료 자료처럼 재난 예측에 필요한 공간 자료를 구축합니다.',
    aiUsage: '',
    subfields: [
      { id: 'forest-fire', title: '산불', projectIds: ['forest-fire-fuel'] },
    ],
  },
];
