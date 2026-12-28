import { useEffect } from 'react';

export function ScrollRevealObserver() {
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || !('IntersectionObserver' in window)) return;

    document.documentElement.classList.add('has-scroll-reveal');

    const revealObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -48px 0px' });

    let scanFrame = 0;
    const observePageSections = () => {
      document.querySelectorAll<HTMLElement>('main section, main article, main [data-scroll-reveal]').forEach((element) => {
        if (element.closest('.auth-modal') || element.dataset.scrollRevealReady === 'true') return;
        element.dataset.scrollRevealReady = 'true';
        element.classList.add('scroll-reveal');
        revealObserver.observe(element);
      });
    };
    const scheduleScan = () => {
      if (scanFrame) cancelAnimationFrame(scanFrame);
      scanFrame = requestAnimationFrame(observePageSections);
    };

    observePageSections();
    const contentObserver = new MutationObserver(scheduleScan);
    contentObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      contentObserver.disconnect();
      revealObserver.disconnect();
      if (scanFrame) cancelAnimationFrame(scanFrame);
      document.documentElement.classList.remove('has-scroll-reveal');
    };
  }, []);

  return null;
}
