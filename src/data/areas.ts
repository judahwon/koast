export interface Area {
  id: 'observation' | 'modeling' | 'visualization' | 'ai' | 'control' | 'opensource';
  title: string;
  summary: string;
  icon: string;
}

export const AREAS: Area[] = [
  { id: 'observation', title: '관측 데이터 플랫폼', summary: '관측자료 수집·품질관리·통합 모니터링', icon: 'Radar' },
  { id: 'modeling', title: '예측·의사결정 지원', summary: '표류·확산·위험기상·어획 예측', icon: 'LineChart' },
  { id: 'visualization', title: '디지털트윈·3D 시각화', summary: '지도·3D 위 과학데이터 표출', icon: 'Globe' },
  { id: 'ai', title: 'AI 분석·탐지', summary: '영상·관측자료의 AI 탐지와 예측', icon: 'Sparkles' },
  { id: 'control', title: '통합 관제·운영', summary: '실시간 상황 감시와 대응 지원', icon: 'Monitor' },
  { id: 'opensource', title: '자체 기술·오픈소스', summary: '직접 만들어 공개한 라이브러리', icon: 'Layers' },
];
