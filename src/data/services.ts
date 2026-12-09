export interface Service {
  id: 'observation' | 'hardware' | 'modeling' | 'visualization' | 'system' | 'si';
  title: string;
  summary: string;
  description: string;
  icon: string;
  details: string[];
  applications?: string[];
  products?: string[];
  advantages?: string[];
  customers?: string[];
}

export const SERVICES: Service[] = [
  {
    id: 'observation',
    title: '해양·기상 관측 시스템',
    summary: '관측자료 수집·모니터링·품질관리',
    description:
      '해양과 기상 현장의 다양한 관측자료를 안정적으로 수집하고 관리할 수 있는 관측 시스템을 구축합니다.',
    icon: 'Radar',
    details: [
      '해양기상 관측자료 수집',
      '등표·부이·연안 관측 데이터 연동',
      '실시간 관측자료 모니터링',
      '관측자료 품질관리',
      '관측망 운영 시스템 구축',
    ],
    applications: [
      '해양기상 관측망',
      '연안방재 모니터링',
      '항만·해양 안전관리',
      '연구기관 관측자료 관리',
    ],
  },
  {
    id: 'hardware',
    title: '데이터 수집·통신 하드웨어',
    summary: '데이터로거·통신장비·원격 전원제어',
    description:
      '현장 센서에서 발생하는 데이터를 안정적으로 수집하고 전송하기 위한 데이터로거, 통신장비, 전원제어장치 등을 제공합니다.',
    icon: 'Cpu',
    products: [
      '데이터로거',
      '멀티포트 데이터로거',
      'CDMA/LTE/M2M/위성통신 장비',
      '원격 전원제어장치',
      '신호변환장치',
      'Mini-AWS',
      '센서 연동 장비',
    ],
    details: [],
    advantages: [
      '현장 환경에 맞춘 장비 구성',
      '다양한 센서 및 통신방식 연동',
      '원격 모니터링 및 제어 지원',
      '소프트웨어 시스템과 통합 가능',
    ],
  },
  {
    id: 'modeling',
    title: '수치모델링 및 예측 시스템',
    summary: '조석·조류·해상상태 예측 시스템',
    description:
      '해양·기상 수치모델 결과를 활용해 조석, 조류, 해상상태, 기상정보 등 예측자료를 제공하고 운영 시스템으로 구축합니다.',
    icon: 'LineChart',
    details: [
      '해양 예측 시스템',
      '조석·조류·수심 정보 표출',
      '운용해양 모델 연동',
      '기상 예측자료 처리',
      '산불확산·유류오염·수색구조 등 응용모델 표출',
    ],
    applications: [
      '항로 안전',
      '해양 재난 대응',
      '수색구조 지원',
      '연구용 모델 분석',
      '정책·운영 의사결정 지원',
    ],
  },
  {
    id: 'visualization',
    title: 'GIS 및 3D 데이터 시각화',
    summary: '지도·3D 지구 위 과학데이터 표출',
    description:
      '복잡한 해양·기상 과학데이터를 지도, 3D 지구, 그래프, 시계열 화면으로 직관적으로 표출합니다.',
    icon: 'Globe',
    details: [
      '2D/3D GIS 기반 데이터 표출',
      'NetCDF, GRIB2, SHP, GeoTIFF 등 과학·공간 데이터 지원',
      '실시간 관측자료 시각화',
      '예측모델 결과 표출',
      '시계열, 벡터, 격자, 래스터 데이터 표현',
      '대시보드 및 관제 화면 구성',
    ],
    applications: [
      '지도 기반 관측자료 표출',
      '시간별 예측자료 애니메이션',
      '바람·조류 벡터 표출',
      '수심·해수면·기상요소 레이어 표출',
      '그래프 및 통계 화면 제공',
    ],
  },
  {
    id: 'system',
    title: '웹·모바일·관제 시스템 구축',
    summary: '웹·모바일 서비스와 통합 관제',
    description:
      '기관의 업무 목적에 맞는 웹 시스템, 모바일 서비스, 통합 관제 플랫폼을 설계하고 구축합니다.',
    icon: 'Monitor',
    details: [
      '웹 기반 해양·기상 정보 서비스',
      '모바일 해양기상 서비스',
      '관측자료 대시보드',
      '통합 관제 시스템',
      '관리자 시스템',
      '사용자 권한 및 로그 관리',
      'API 연동 및 데이터베이스 구축',
    ],
    applications: [
      '대국민 해양기상 서비스',
      '내부 업무용 모니터링 시스템',
      '연구자료 분석 시스템',
      '재난·안전 대응 플랫폼',
    ],
  },
  {
    id: 'si',
    title: '연구·공공기관 맞춤형 SI',
    summary: '연구·공공기관 맞춤형 시스템 구축',
    description:
      '해양·기상 연구, 공공 데이터 서비스, 재난 안전 시스템 등 기관별 요구사항에 맞춘 맞춤형 시스템을 구축합니다.',
    icon: 'Building',
    details: [
      '요구사항 분석',
      '시스템 설계',
      '데이터베이스 구축',
      '모델 및 외부 API 연동',
      '화면 설계 및 개발',
      '운영·유지보수',
      '보고서 및 기술문서 작성',
    ],
    customers: [
      '기상 관련 기관',
      '해양 관련 기관',
      '연구기관',
      '공공기관',
      '대학 및 연구소',
      '해양·환경·안전 관련 기업',
    ],
  },
];

export interface Solution {
  name: string;
  // 같은 페이지의 서비스 블록으로 잇는다. 카드처럼 보이는데 눌리지 않으면 어포던스가 거짓말이 된다.
  serviceId: Service['id'];
}

export const SOLUTIONS: Solution[] = [
  { name: '3D 과학데이터 가시화 엔진', serviceId: 'visualization' },
  { name: '실시간 해양 예측 시스템', serviceId: 'modeling' },
  { name: '해양기상 모바일 서비스', serviceId: 'system' },
  { name: '등표·연안방재 모니터링 시스템', serviceId: 'observation' },
  { name: '유류오염 및 수색구조 모델 표출 시스템', serviceId: 'modeling' },
  { name: '데이터로거 및 통신장비', serviceId: 'hardware' },
];
