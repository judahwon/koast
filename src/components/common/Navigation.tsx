import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';

interface NavLink {
  label: string;
  href: string;
}

interface Props {
  links: NavLink[];
  cta: NavLink;
  base: string;
  currentPath: string;
  darkTop?: boolean;
}

export default function Navigation({ links, cta, base, currentPath, darkTop = true }: Props) {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const header = document.getElementById('site-header');
    header?.toggleAttribute('data-menu-open', isOpen);
    header?.dispatchEvent(new Event('menu-toggle'));
    if (!isOpen) return;

    const root = document.documentElement;
    const scrollbarWidth = window.innerWidth - root.clientWidth;
    const desktop = window.matchMedia('(min-width: 768px)');
    const close = () => setIsOpen(false);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };

    root.style.overflow = 'hidden';
    // 스크롤바가 사라지며 화면이 옆으로 밀리지 않게 그 폭만큼 채운다.
    root.style.paddingRight = `${ scrollbarWidth }px`;
    window.addEventListener('keydown', onKeyDown);
    desktop.addEventListener('change', close);

    return () => {
      root.style.overflow = '';
      root.style.paddingRight = '';
      window.removeEventListener('keydown', onKeyDown);
      desktop.removeEventListener('change', close);
    };
  }, [isOpen]);

  function resolveHref(href: string) {
    if (href === '/') return base || '/';
    return `${ base }${ href }`;
  }

  const isActive = (href: string) => currentPath === href || currentPath.startsWith(`${ href }/`);

  const linkClass = darkTop
    ? 'text-sm font-medium text-content-on-inverse/90 transition-colors duration-300 hover:text-content-on-inverse group-[.is-scrolled]:text-content-secondary group-[.is-scrolled]:hover:text-content-brand'
    : 'text-sm font-medium text-content-secondary transition-colors duration-300 hover:text-content-brand';

  const activeLinkClass = darkTop
    ? 'text-sm font-bold text-content-on-inverse transition-colors duration-300 group-[.is-scrolled]:text-content-brand'
    : 'text-sm font-bold text-content-brand transition-colors duration-300';

  const ctaClass = darkTop
    ? 'hidden rounded-lg border border-content-on-inverse/40 px-4 py-2 text-sm font-semibold text-content-on-inverse transition-all duration-300 hover:bg-surface-primary/10 group-[.is-scrolled]:border-line-info group-[.is-scrolled]:text-content-brand group-[.is-scrolled]:hover:bg-interactive-selected md:inline-flex'
    : 'hidden rounded-lg border border-line-info px-4 py-2 text-sm font-semibold text-content-brand transition-colors duration-300 hover:bg-interactive-selected md:inline-flex';

  const menuButtonClass = darkTop
    ? '-mr-2 rounded-lg p-2 text-content-on-inverse transition-colors duration-300 hover:bg-surface-primary/10 group-[.is-scrolled]:text-content-primary group-[.is-scrolled]:hover:bg-interactive-secondary-hovered md:hidden'
    : '-mr-2 rounded-lg p-2 text-content-primary transition-colors duration-300 hover:bg-interactive-secondary-hovered md:hidden';

  return (
    <div className={'flex items-center gap-8'}>
      <nav className={'hidden items-center gap-8 md:flex'}>
        {links.map((link) => (
          <a
            key={link.href}
            href={resolveHref(link.href)}
            aria-current={isActive(link.href) ? 'page' : undefined}
            className={isActive(link.href) ? activeLinkClass : linkClass}
          >
            {link.label}
          </a>
        ))}
      </nav>

      <a
        href={resolveHref(cta.href)}
        className={ctaClass}
      >
        {cta.label}
      </a>

      <button
        onClick={() => setIsOpen(!isOpen)}
        className={menuButtonClass}
        aria-label={isOpen ? '메뉴 닫기' : '메뉴 열기'}
        aria-expanded={isOpen}
      >
        <span className={'relative block size-6'}>
          <Menu size={24} aria-hidden={true} className={`absolute inset-0 transition-[opacity,rotate] duration-300 motion-reduce:transition-none ${ isOpen ? 'rotate-90 opacity-0' : 'rotate-0 opacity-100' }`} />
          <X size={24} aria-hidden={true} className={`absolute inset-0 transition-[opacity,rotate] duration-300 motion-reduce:transition-none ${ isOpen ? 'rotate-0 opacity-100' : '-rotate-90 opacity-0' }`} />
        </span>
      </button>

      <div inert={!isOpen} className={`absolute inset-x-0 top-full flex h-[calc(100dvh-4rem)] flex-col md:hidden ${ isOpen ? '' : 'pointer-events-none' }`}>
        <nav className={`grid shrink-0 border-b border-line-secondary bg-surface-primary/85 shadow-md backdrop-blur-md transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${ isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0' }`}>
          <div className={'overflow-hidden'}>
            <div className={'flex flex-col gap-1 px-6 py-4'}>
              {links.map((link) => (
                <a
                  key={link.href}
                  href={resolveHref(link.href)}
                  aria-current={isActive(link.href) ? 'page' : undefined}
                  className={isActive(link.href) ? 'py-2.5 text-sm font-bold text-content-brand' : 'py-2.5 text-sm font-medium text-content-secondary transition-colors hover:text-content-brand'}
                  onClick={() => setIsOpen(false)}
                >
                  {link.label}
                </a>
              ))}
              <a
                href={resolveHref(cta.href)}
                className={'mt-2 rounded-lg border border-line-info px-4 py-2.5 text-center text-sm font-semibold text-content-brand'}
                onClick={() => setIsOpen(false)}
              >
                {cta.label}
              </a>
            </div>
          </div>
        </nav>
        <button type={'button'} tabIndex={-1} aria-label={'메뉴 닫기'} onClick={() => setIsOpen(false)} className={`flex-1 touch-none bg-surface-inverse-bolder/50 transition-opacity duration-300 motion-reduce:transition-none ${ isOpen ? 'opacity-100' : 'opacity-0' }`} />
      </div>
    </div>
  );
}

