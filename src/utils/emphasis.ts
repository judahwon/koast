export interface EmphasisPart {
  text: string;
  strong: boolean;
}

// 데이터 문자열의 **강조** 구간을 나눈다. 홀수 번째 조각이 강조 구간이다.
export const splitEmphasis = (text: string): EmphasisPart[] => text
  .split('**')
  .map((part, i) => ({ text: part, strong: i % 2 === 1 }))
  .filter((part) => part.text.length > 0);

export const stripEmphasis = (text: string) => text.replaceAll('**', '');
