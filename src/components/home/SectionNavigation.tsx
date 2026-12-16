import { useEffect, useState, type MouseEvent } from 'react';

interface SectionItem {
  id: string;
  index: string;
  label: string;
}

const SECTIONS: SectionItem[] = [
  { id: 'partners', index: '1', label: 'Partners' },
  { id: 'research', index: '2', label: 'Tech & Research' },
  { id: 'business', index: '3', label: 'Business Area' },
  { id: 'solutions', index: '4', label: 'Solutions' },
  { id: 'news', index: '5', label: 'News' },
];

export default function SectionNavigation() {
  const [activeId, setActiveId] = useState<string>(SECTIONS[0].id);
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [isDarkBackground, setIsDarkBackground] = useState<boolean>(false);

  useEffect(() => {
    let ticking = false;
    let prevVisible = false;
    let prevActiveId = SECTIONS[0].id;
    let prevDark = false;

    // DOM 요소 캐싱
    const firstSectionEl = document.getElementById(SECTIONS[0].id);
    const footerEl = document.querySelector('footer');
    const darkElements = ['research', 'contact'].map((id) => document.getElementById(id));
    const sectionElements = SECTIONS.map((s) => ({ id: s.id, el: document.getElementById(s.id) }));

    const handleScroll = () => {
      if (ticking) return;
      ticking = true;

      window.requestAnimationFrame(() => {
        const viewportHeight = window.innerHeight;
        const headerOffset = 80;

        let newVisible = true;

        // 첫 섹션에 도달하기 전(히어로 영역)에서는 숨김
        if (firstSectionEl) {
          const firstSectionRect = firstSectionEl.getBoundingClientRect();
          if (firstSectionRect.top > headerOffset + 160) {
            newVisible = false;
          }
        }

        // 푸터 영역에 진입하면 콘텐츠 겹침 방지를 위해 숨김
        if (newVisible && footerEl) {
          const footerRect = footerEl.getBoundingClientRect();
          if (footerRect.top < viewportHeight - 60) {
            newVisible = false;
          }
        }

        if (prevVisible !== newVisible) {
          prevVisible = newVisible;
          setIsVisible(newVisible);
        }

        if (newVisible) {
          // 현재 뷰포트 기준 활성 섹션 계산
          const checkY = headerOffset + 150;
          let currentSectionId = SECTIONS[0].id;

          for (let i = 0; i < sectionElements.length; i++) {
            const item = sectionElements[i];
            if (item.el) {
              const rect = item.el.getBoundingClientRect();
              if (rect.top <= checkY) {
                currentSectionId = item.id;
              }
            }
          }

          if (prevActiveId !== currentSectionId) {
            prevActiveId = currentSectionId;
            setActiveId(currentSectionId);
          }

          // 내비게이션 중심(50vh)이 어두운 배경 섹션(#research, #contact) 위에 위치하는지 감지
          const navCenterY = viewportHeight / 2;
          const isDark = darkElements.some((el) => {
            if (!el) return false;
            const rect = el.getBoundingClientRect();
            return rect.top <= navCenterY + 40 && rect.bottom >= navCenterY - 40;
          });

          if (prevDark !== isDark) {
            prevDark = isDark;
            setIsDarkBackground(isDark);
          }
        }

        ticking = false;
      });
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, []);

  const handleClick = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
      history.pushState(null, '', `#${ id }`);
      setActiveId(id);
    }
  };

  const activeIndex = SECTIONS.findIndex((s) => s.id === activeId);
  const safeActiveIndex = activeIndex >= 0 ? activeIndex : 0;
  // 섹션 축(0% ~ 100%) 기준 활성 진행 비율
  const progressPercent = (safeActiveIndex / (SECTIONS.length - 1)) * 100;

  return (
    <div
      // 1600 미만에서는 좌측 여백이 80px 이 안 돼 내비가 섹션 제목·카드를 덮는다.
      className={`fixed top-1/2 left-5 z-40 hidden -translate-y-1/2 transition-all duration-500 ease-out select-none min-[100rem]:flex ${
        isVisible ? 'pointer-events-auto translate-x-0 opacity-100' : 'pointer-events-none -translate-x-6 opacity-0'
      }`}
    >
      <nav
        aria-label={'페이지 섹션 내비게이션'}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={'group relative flex flex-col items-start rounded-2xl py-14 pr-5 pl-1 font-sans transition-all duration-300'}
      >
        {/* 세로 관측 축 기준선 & 진행선 */}
        <div
          aria-hidden={'true'}
          className={'absolute inset-y-[70px] left-[7px] flex w-1 -translate-x-1/2 justify-center'}
        >
          {/* 전체 얇은 기준선 (1px) */}
          <div
            className={`h-full w-px transition-colors duration-300 ${
              isDarkBackground ? 'bg-line-on-inverse' : 'bg-line-secondary'
            }`}
          />
          {/* 이미 읽은 진행선 (더 굵은 2.5px 선) */}
          <div
            className={`absolute top-0 w-[2.5px] rounded-full transition-all duration-300 ease-out ${
              isDarkBackground ? 'bg-content-on-inverse' : 'bg-content-primary'
            }`}
            style={{ height: `${ progressPercent }%` }}
          />
        </div>

        {/* 항목이 다섯 개라 135px 간격이면 세로 900px 대 화면에서 위아래가 잘린다. */}
        <ul className={'relative flex flex-col gap-25'} role={'list'}>
          {SECTIONS.map((section, index) => {
            const isActive = section.id === activeId;
            const isPassed = index < safeActiveIndex;
            // 활성 라벨을 상시 노출하면 좌측 정렬 eyebrow 와 겹쳐 두 줄로 보인다. 라벨은 호버 때만 연다.
            const showLabel = isHovered;

            return (
              <li key={section.id} className={'flex justify-start'}>
                <a
                  href={`#${ section.id }`}
                  onClick={(e) => handleClick(e, section.id)}
                  aria-current={isActive ? 'location' : undefined}
                  className={`group/item flex items-center justify-start gap-3 rounded-md py-1.5 pr-3 pl-4 transition-colors focus-visible:ring-2 focus-visible:outline-none ${
                    isDarkBackground ? 'focus-visible:ring-content-on-inverse' : 'text-halo focus-visible:ring-line-primary'
                  }`}
                >
                  {/* 단일 자릿수 인덱스 번호 (Pretendard 13pt) */}
                  <span
                    className={`text-[13pt] leading-none tracking-tight tabular-nums transition-colors duration-250 ${
                      isActive
                        ? isDarkBackground
                          ? 'font-bold text-content-on-inverse'
                          : 'font-bold text-content-primary'
                        : isPassed
                          ? isDarkBackground
                            ? 'font-medium text-content-on-inverse/80 group-hover/item:text-content-on-inverse'
                            : 'font-medium text-content-secondary group-hover/item:text-content-primary'
                          : isDarkBackground
                            ? 'font-normal text-content-on-inverse/40 group-hover/item:text-content-on-inverse/70'
                            : 'font-normal text-content-tertiary/60 group-hover/item:text-content-secondary'
                    }`}
                  >
                    {section.index}
                  </span>

                  {/* 섹션 라벨 (호버 시 전체 확장 / 평상시 활성 섹션만 노출) */}
                  <span
                    className={`text-[10.5pt] leading-none tracking-tight whitespace-nowrap transition-all duration-300 ${
                      showLabel
                        ? 'max-w-52 translate-x-0 opacity-100'
                        : 'pointer-events-none max-w-0 -translate-x-1 overflow-hidden opacity-0'
                    } ${
                      isActive
                        ? isDarkBackground
                          ? 'font-semibold text-content-on-inverse'
                          : 'font-semibold text-content-primary'
                        : isPassed
                          ? isDarkBackground
                            ? 'text-content-on-inverse/80 group-hover/item:text-content-on-inverse'
                            : 'text-content-secondary group-hover/item:text-content-primary'
                          : isDarkBackground
                            ? 'text-content-on-inverse/40 group-hover/item:text-content-on-inverse/70'
                            : 'text-content-tertiary/70 group-hover/item:text-content-secondary'
                    }`}
                  >
                    {section.label}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
