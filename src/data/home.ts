import type { ImageMetadata } from 'astro';

import { COMPANY_FACTS, type CompanyFact } from '@/data/company';

import partnerKma from '@/assets/images/home/partner-01-kma.png';
import partnerMof from '@/assets/images/home/partner-02-mof.png';
import partnerAmo from '@/assets/images/home/partner-03-amo.png';
import partnerNims from '@/assets/images/home/partner-04-nims.png';
import partnerKcg from '@/assets/images/home/partner-05-kcg.png';
import demoMarineWeather from '@/assets/images/demo/demo-marine-weather.webp';
import demoNaraeWeather from '@/assets/images/demo/demo-narae-weather.webp';
import demoOceanDigitalTwin from '@/assets/images/demo/demo-ocean-digital-twin.webp';
import demoIuuEm from '@/assets/images/demo/demo-iuu-em.webp';

export const HERO = {
  titleTop: '해양과 기상 데이터로',
  titleAccent: '안전한 미래',
  titleTail: '를 열다',
  subtitle: [
    '한국해양기상기술은 해양·기상·항공 분야의 데이터를 정제하여',
    '공공기관의 의사결정을 돕는 솔루션을 제시합니다.',
  ],
};

export interface Partner {
  name: string;
  logo: ImageMetadata;
}

export const PARTNERS: Partner[] = [
  { name: '기상청', logo: partnerKma },
  { name: '해양수산부', logo: partnerMof },
  { name: '항공기상청', logo: partnerAmo },
  { name: '국립기상과학원', logo: partnerNims },
  { name: '해양경찰청', logo: partnerKcg },
];

// 로고 없이 이름만 있는 칸은 점선 상자로 표시된다.
export const PARTNER_PLACEHOLDERS = {
  clients: ['수행 기관 6', '수행 기관 7', '수행 기관 8', '수행 기관 9', '수행 기관 10'],
  research: ['R&D 협력 기관 1', 'R&D 협력 기관 2', 'R&D 협력 기관 3', 'R&D 협력 기관 4', 'R&D 협력 기관 5'],
};

export interface WorkStep {
  title: string;
  owner: '사람' | 'AI';
  description: string;
}

export const WORK_STEPS: WorkStep[] = [
  { title: '현장 요구 파악', owner: '사람', description: '고객을 직접 만나 업무 흐름과 필요한 결과를 정리합니다.' },
  { title: 'AI 로 빠르게 제작', owner: 'AI', description: '정리한 요구를 바탕으로 화면과 기능의 초안을 만듭니다.' },
  { title: '도메인 전문가 검증', owner: '사람', description: '해양·기상 지식으로 결과가 맞는지, 현장에서 쓸 수 있는지 확인합니다.' },
  { title: '다시 만들고 다듬기', owner: 'AI', description: '검증에서 나온 문제를 반영해 다시 만들고, 통과할 때까지 반복합니다.' },
  { title: '납품과 운영', owner: '사람', description: '설치와 운영, 유지보수까지 책임지고 맡습니다.' },
];

export interface SolutionFeature {
  title: string;
  description: string;
}

export interface Solution {
  id: string;
  code: string;
  shortName: string;
  title: string[];
  photo: ImageMetadata;
  features: SolutionFeature[];
  href: string;
}

export const HOME_SOLUTIONS: Solution[] = [
  {
    id: 'iuu-em',
    code: 'K-EM',
    shortName: 'K-EM',
    title: ['원양어선', '전자 모니터링 시스템'],
    photo: demoIuuEm,
    features: [
      {
        title: '엣지 AI 조업 분석',
        description: '갑판 카메라 영상에서 선원 얼굴을 가린 채 녹화하고, 투승·양승 구간을 스스로 판단해 기록합니다.',
      },
      {
        title: '교차검증과 옵서버 리뷰',
        description: '신고 어획과 AI 집계의 오차가 큰 항차부터 고르고, 옵서버가 엇갈린 장면만 판정합니다.',
      },
      {
        title: '보고서 자동 생성',
        description: '확정된 데이터로 항차 보고서와 RFMO 보고서를 정해진 양식에 맞춰 자동으로 만듭니다.',
      },
    ],
    href: '/products/k-em',
  },
  {
    id: 'marine-weather',
    code: 'Marine Weather Portal',
    shortName: 'Marine Weather Portal',
    title: ['해양기상정보 포털과', '예보 지원 시스템'],
    photo: demoMarineWeather,
    features: [
      {
        title: '특보와 위험 기상',
        description: '풍랑·강풍·태풍 특보의 발효 현황을 지도에 칠하고, 너울·이안류·해무 같은 위험 기상을 함께 보여 줍니다.',
      },
      {
        title: '해구별 예보',
        description: '바다를 0.5° 해구로 나눠 파고·바람·수온·시정을 3시간 간격으로 예보합니다.',
      },
      {
        title: '맞춤형 서비스',
        description: '항로, 항만, 어업, 레저 활동마다 필요한 관측과 예보를 묶어 보여 줍니다.',
      },
    ],
    href: '/projects/marine-weather',
  },
  {
    id: 'narae-weather',
    code: 'Aviation Weather',
    shortName: 'Aviation Weather',
    title: ['항공 항로', '위험기상 지원 서비스'],
    photo: demoNaraeWeather,
    features: [
      {
        title: '구간별 항로 위험 등급',
        description: '출발·도착 공항과 항로, 출발 시각을 고르면 항로를 구간마다 안전·주의·경계·위험 네 단계로 칠합니다.',
      },
      {
        title: '연직 단면 차트',
        description: '1,000ft 부터 45,000ft 까지 32개 고도층에서 난류·착빙·대류 위험이 어느 고도에 몰려 있는지 확인합니다.',
      },
      {
        title: '활주로 이착륙 가능지수',
        description: '바람, 운고, 시정으로 활주로별 가능지수를 계산해 권장 사용 활주로를 보여 줍니다.',
      },
    ],
    href: '/projects/narae-weather',
  },
  {
    id: 'ocean-digital-twin',
    code: 'Ocean Digital Twin',
    shortName: 'Ocean Digital Twin',
    title: ['해양 디지털트윈', '맞춤형 예측정보 서비스'],
    photo: demoOceanDigitalTwin,
    features: [
      {
        title: '격자별 어획량 예측',
        description: '살오징어·갈치·멸치·고등어의 어획량을 0.25° 격자마다 예측해 3D 기둥으로 보여 줍니다.',
      },
      {
        title: '해양 환경 레이어',
        description: '수온, 클로로필, 해면고도, 파고 예측자료를 겹쳐 어장이 형성되는 환경을 함께 확인합니다.',
      },
      {
        title: '해양활동 안전지수',
        description: '파고와 유속 예측으로 해양 활동의 안전지수를 3시간 간격으로 72시간 동안 예측합니다.',
      },
    ],
    href: '/projects/ocean-digital-twin',
  },
];

export const STATS: CompanyFact[] = [
  COMPANY_FACTS.papers,
  COMPANY_FACTS.revenue,
  COMPANY_FACTS.awardsAndCerts,
  { ...COMPANY_FACTS.govRnd, label: '정부 R&D 프로젝트 수행' },
];

export const QUALIFICATIONS = [
  '연구개발서비스업',
  '공간정보사업자',
  '기상사업자',
  '수도권기상청 표창',
  '신기술(NET) 인증',
];
