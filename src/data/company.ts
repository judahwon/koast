export const VISION = {
  title: '관측부터 시각화까지 해양·기상 데이터를 다룹니다',
  subtitle:
    '더 정확한 예측과 더 안전한 의사결정을 만듭니다.',
  description:
    '한국해양기상기술은 해양과 기상 환경의 변화를 과학적으로 분석하고 예측하기 위한 기술을 개발하는 전문기업입니다. 현장 관측장비와 데이터 수집 장치, 수치모델 기반 예측 시스템, GIS 기반 시각화 소프트웨어, 웹·모바일 서비스까지 해양·기상 데이터 활용에 필요한 전 과정을 통합적으로 제공합니다.',
};

export const MISSION = {
  title: '데이터의 신뢰성과 활용성을 높이는 일을 합니다',
  items: [
    '해양·기상 관측 데이터의 신뢰성 향상',
    '예측자료의 활용성 확대',
    '과학데이터의 직관적 시각화',
    '재난·안전·연구·정책 의사결정 지원',
  ],
};

export const CORE_VALUES = [
  {
    title: '전문성',
    description: '해양·기상 분야에 특화된 기술과 경험',
  },
  {
    title: '신뢰성',
    description: '공공기관 및 연구기관 프로젝트 수행 경험',
  },
  {
    title: '통합성',
    description: '소프트웨어와 하드웨어를 함께 설계하는 역량',
  },
  {
    title: '실용성',
    description: '현장에서 바로 활용 가능한 시스템 구축',
  },
  {
    title: '지속성',
    description: '관측, 운영, 유지보수까지 고려한 솔루션 제공',
  },
];

export const TIMELINE = [
  { year: '2022', events: ['녹색기술인증', '항공기상청장 표창', '해양조사정보업 등록'] },
  { year: '2020', events: ['수도권기상청 표창'] },
  { year: '2019', events: ['공간정보사업자 취득'] },
  { year: '2018', events: ['형광관측영상 분석방법 기반 활성 식물플랑크톤 개체수 측정 신기술 인증'] },
  { year: '2017', events: ['벤처기업인증', '기상청장 표창', '기상사업자 기상예보업 등록'] },
  { year: '2016', events: ['인재육성형 중소기업 지정', '환경부장관 표창'] },
  { year: '2015', events: ['ISO 9001:2008 인증', '정보통신공사업 등록'] },
  { year: '2014', events: ['연구개발서비스업 신고', 'INNO-Biz'] },
  { year: '2012', events: ['엔지니어링사업자 등록', '기업부설연구소 등록'] },
  { year: '2011', events: ['기상사업자 등록', 'SW사업자 등록', '기술사사무소 등록'] },
  { year: '2010', events: ['회사 설립'] },
];

export interface Era {
  from: number;
  // 비어 있으면 진행 중인 시기다.
  to?: number;
  title: string;
  projectIds: string[];
}

export const ERAS: Era[] = [
  { from: 2010, to: 2014, title: '설립과 사업 기반', projectIds: [] },
  { from: 2015, to: 2019, title: '인증과 사업 영역 확대', projectIds: [] },
  { from: 2020, to: 2022, title: '공공 R&D 본격화', projectIds: ['aisar', 'marine-pollution', 'marine-weather'] },
  { from: 2023, title: 'AI 기반 서비스와 제품화', projectIds: ['iuu-em', 'narae-weather', 'nims-imod', 'aqua-farm'] },
];

export const CERTIFICATIONS = [
  '기상사업자',
  '소프트웨어사업자',
  '엔지니어링사업자',
  '정보통신공사업',
  '공간정보사업자',
  '기업부설연구소',
  'INNO-Biz',
  '벤처기업',
  'ISO 인증',
  '녹색기술인증',
];

export const CAPABILITIES = [
  '소프트웨어 개발',
  '하드웨어 개발',
  '해양·기상 모델링',
  'GIS/3D 시각화',
  '데이터 처리 및 분석',
  '시스템 운영 및 유지보수',
];

export interface CompanyFact {
  value: string;
  label: string;
  note?: string;
}

// 홈 스탯과 회사소개 숫자 카드가 같은 값을 읽도록 여기 한 곳에서만 정의한다.
export const COMPANY_FACTS = {
  founded: { value: '2010', label: '설립' },
  papers: { value: '100+', label: '논문' },
  revenue: { value: '100억+', label: '누적 매출' },
  govRnd: { value: '15+', label: '정부 R&D 수행' },
  awardsAndCerts: {
    value: '10+',
    label: '정부기관 표창 및 인증',
    note: '기상청장·환경부장관·항공기상청장·수도권기상청 표창과 기상사업자, 공간정보사업자, ISO 인증 등을 포함합니다.',
  },
  certifications: { value: '10+', label: '인증·등록' },
  capabilities: { value: '6개 분야', label: '핵심 역량' },
} satisfies Record<string, CompanyFact>;

export const HIGHLIGHTS: CompanyFact[] = [
  COMPANY_FACTS.founded,
  COMPANY_FACTS.govRnd,
  COMPANY_FACTS.certifications,
  COMPANY_FACTS.capabilities,
];

export interface NextStep {
  eyebrow: string;
  title: string;
  description: string;
  href: string;
  linkLabel: string;
}

export const ABOUT_NEXT_STEPS: NextStep[] = [
  {
    eyebrow: 'Contact',
    title: '도입 문의',
    description: '관측 장비부터 예측 시스템, 시각화 플랫폼까지 목적에 맞는 구성을 제안드립니다.',
    href: '/contact',
    linkLabel: '문의하기',
  },
  {
    eyebrow: 'Projects',
    title: '프로젝트와 데모',
    description: '수행한 프로젝트의 핵심 화면을 샘플 데이터로 다시 구성한 데모를 직접 조작해 볼 수 있습니다.',
    href: '/projects',
    linkLabel: '프로젝트 보기',
  },
  {
    eyebrow: 'Careers',
    title: '채용',
    description: '모집 중인 포지션과 일하는 방식, 채용 절차를 안내합니다.',
    href: '/careers',
    linkLabel: '채용 안내 보기',
  },
];

export const STRENGTHS = [
  '해양·기상 도메인 전문성',
  '관측부터 표출까지 전 과정 통합',
  '공공기관 및 연구기관 프로젝트 경험',
  '자체 소프트웨어·하드웨어 개발 역량',
  '수치모델, GIS, 과학데이터 처리 기술 보유',
];
