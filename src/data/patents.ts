import type { Domain } from '@/data/domains';

export interface Patent {
  title: string;
  year: string;
  domain: Domain['id'];
  summary: string;
  projectId?: string;
}

// 목록을 채우면 점선 상자가 실제 카드로 바뀐다.
export const PATENTS: Patent[] = [];

export const PATENT_PLACEHOLDER_COUNT = 6;

export const PATENT_STATS = ['등록 특허 수', '출원 중 특허 수', '신기술 인증 수'];
