export interface ProductTier {
  id: 'storage' | 'ai';
  name: string;
  summary: string;
  features: string[];
}

export const K_EM = {
  name: 'K-EM',
  title: '원양어선 전자 모니터링 시스템',
  summary: '갑판 카메라와 엣지 컴퓨터로 조업을 기록하고, 육상 데이터 리뷰 센터가 검증해 항차 보고서와 RFMO 보고 자료로 만듭니다.',
  projectHref: '/projects/iuu-em',
};

export const K_EM_NEEDS = [
  {
    title: 'MSC 인증 심사',
    description: '인증 조건으로 요구되는 조업 기록과 부수어획 자료를 영상 근거와 함께 준비합니다.',
  },
  {
    title: 'RFMO 보고',
    description: '확정된 데이터로 지역수산기구 보고서를 정해진 양식에 맞춰 만듭니다.',
  },
  {
    title: '옵서버 승선 한계',
    description: '옵서버가 타지 못하는 항차도 카메라 기록과 육상 리뷰로 조업 내용을 증명합니다.',
  },
];

export const K_EM_TIERS: ProductTier[] = [
  {
    id: 'storage',
    name: '저장형',
    summary: '조업 영상을 암호화해 저장하고, 입항 후 회수해 리뷰합니다.',
    features: ['갑판 카메라 영상 녹화', '선원 얼굴 비식별화', '영상 암호화 저장', '저장 기간 선택'],
  },
  {
    id: 'ai',
    name: 'AI 분석형',
    summary: '배 위에서 AI 가 조업 구간과 어획 장면을 먼저 골라내고, 육상에서 다시 검증합니다.',
    features: ['저장형의 모든 기능', '투승·양승 구간 자동 판단', '어종 분류와 체장 추정', 'ER·EM 교차검증과 옵서버 리뷰', '항차·RFMO 보고서 자동 생성'],
  },
];

export const K_EM_COMPARISON = {
  columns: ['해외 EM 제품', 'K-EM'],
  rows: [
    { label: '영상 분석', values: ['저장 후 육상에서 후처리', '배 위 엣지 AI 가 먼저 분석'] },
    { label: '현장 대응', values: ['해외 업체와 조율', '국내 인력이 직접 방문'] },
    { label: '소프트웨어 업그레이드', values: ['', '무상 업그레이드'] },
    { label: '데이터 보관 위치', values: ['', '국내 데이터 리뷰 센터'] },
  ],
};

export const K_EM_PROCESS = ['도입 상담', '선박 조사와 견적', '장비 설치', '운영과 리뷰', '유지보수·AS'];

// 저장 기간·업종 선택지는 상품 기획 확정 전 임시값이다.
export const K_EM_INQUIRY_OPTIONS = {
  tiers: K_EM_TIERS.map((tier) => tier.name),
  storagePeriods: ['1개월', '2개월', '6개월', '1년', '2년'],
  fisheryTypes: ['연승', '선망', '트롤', '기타'],
  purposes: ['MSC 인증', 'RFMO 보고', '자체 조업 관리', '기타'],
  installTimings: ['3개월 이내', '6개월 이내', '1년 이내', '미정'],
};
