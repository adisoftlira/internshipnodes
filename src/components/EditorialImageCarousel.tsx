import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, FocusEvent as ReactFocusEvent } from 'react';
import { WebsiteImage, type PublicImageAssignment } from './WebsiteImage';

type GalleryLayout = 'hero' | 'student' | 'host' | 'institution' | 'feature' | 'network';

type GalleryImage = {
  key: string;
  assignment?: PublicImageAssignment;
  fallbackLabel: string;
  fallbackAltText: string;
  fallbackSrc: string;
  fallbackSrcSet: string;
  sizes: string;
  caption: string;
};

export function EditorialImageCarousel({
  items,
  layout,
	label,
	initialIndex = 0,
	rotationEnabled = true,
	rotationIntervalMs = 4500,
}: {
  items: GalleryImage[];
  layout: GalleryLayout;
	label: string;
	initialIndex?: number;
	rotationEnabled?: boolean;
	rotationIntervalMs?: number;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const [index, setIndex] = useState(() => Math.max(0, initialIndex) % Math.max(1, items.length));
  const [inViewport, setInViewport] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [pointerInside, setPointerInside] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const activeIndex = items.length ? index % items.length : 0;
  const arrangement = useMemo(() => {
    if (items.length <= 1) return items.map((item, slot) => ({ item, slot }));
    return [0, 1, 2].map((slot) => ({ item: items[(activeIndex + slot) % items.length], slot }));
  }, [activeIndex, items]);

	useEffect(() => {
		setIndex((current) => items.length ? current % items.length : 0);
	}, [items.length]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (!('IntersectionObserver' in window)) {
      setInViewport(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setInViewport(entry.isIntersecting), {
      rootMargin: '48px',
      threshold: 0.05,
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const updateVisibility = () => setPageVisible(document.visibilityState === 'visible');
    updateVisibility();
    document.addEventListener('visibilitychange', updateVisibility);
    return () => document.removeEventListener('visibilitychange', updateVisibility);
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(query.matches);
    updateMotion();
    query.addEventListener('change', updateMotion);
    return () => query.removeEventListener('change', updateMotion);
  }, []);

  useEffect(() => {
		if (!rotationEnabled || items.length < 2 || !inViewport || !pageVisible || pointerInside || focusInside || userPaused || reducedMotion) return;
		const timer = window.setInterval(() => setIndex((current) => (current + 1) % items.length), Math.max(1000, rotationIntervalMs));
		return () => window.clearInterval(timer);
	}, [focusInside, inViewport, items.length, pageVisible, pointerInside, reducedMotion, rotationEnabled, rotationIntervalMs, userPaused]);

  const goTo = (nextIndex: number) => {
    if (!items.length) return;
    setIndex((nextIndex + items.length) % items.length);
  };
  const move = (direction: -1 | 1) => goTo(activeIndex + direction);
  const onFocus = () => setFocusInside(true);
  const onBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusInside(false);
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') pointerStart.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (!start || event.pointerType !== 'touch') return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) > 44 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) move(deltaX < 0 ? 1 : -1);
  };

  const primaryImageClass = layout === 'hero'
    ? 'home-managed-image home-managed-image--hero'
    : layout === 'feature'
      ? 'home-managed-image home-managed-image--experience'
      : layout === 'network'
        ? 'home-managed-image home-managed-image--institutions'
        : 'home-managed-image home-managed-image--tile';

  return <div
    ref={rootRef}
    className={`editorial-gallery editorial-gallery--${layout}`}
    role="region"
    aria-roledescription="carousel"
    aria-label={label}
    data-current-index={activeIndex}
    data-visible={inViewport ? 'true' : 'false'}
    onPointerEnter={() => setPointerInside(true)}
    onPointerLeave={() => setPointerInside(false)}
    onFocusCapture={onFocus}
    onBlurCapture={onBlur}
  >
    <div
      className="editorial-gallery__canvas"
      aria-live="off"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { pointerStart.current = null; }}
    >
      {arrangement.map(({ item, slot }) => <figure
        className={`editorial-gallery__frame editorial-gallery__frame--${slot + 1}`}
        key={`${activeIndex}-${item.key}`}
        aria-label={slot === 0 ? `${item.caption}, composition ${activeIndex + 1} of ${items.length}` : undefined}
      >
        <WebsiteImage
          assignment={item.assignment}
          className={slot === 0 ? primaryImageClass : 'home-managed-image editorial-gallery__support-image'}
          fallbackLabel={item.fallbackLabel}
          fallbackAltText={item.fallbackAltText}
          fallbackSrc={item.fallbackSrc}
          fallbackSrcSet={item.fallbackSrcSet}
          fallbackPictureClassName="editorial-gallery__picture"
          sizes={item.sizes}
          loading={layout === 'hero' && slot === 0 ? 'eager' : 'lazy'}
          fetchPriority={layout === 'hero' && slot === 0 && activeIndex === 0 ? 'high' : 'auto'}
        />
      </figure>)}
      {items[activeIndex] && <p className="home-photo-caption" aria-hidden="true">{items[activeIndex].caption}</p>}
    </div>
    {items.length > 1 && <div className="editorial-gallery__controls" aria-label="Gallery controls">
      <div className="editorial-gallery__arrows">
        <button type="button" className="editorial-gallery__arrow" aria-label="Previous image composition" onClick={() => move(-1)}>‹</button>
        <button
          type="button"
          className="editorial-gallery__pause"
          aria-label={reducedMotion ? 'Automatic rotation disabled by reduced motion preference' : userPaused ? 'Resume automatic image rotation' : 'Pause automatic image rotation'}
          aria-pressed={userPaused}
          disabled={reducedMotion}
          onClick={() => setUserPaused((paused) => !paused)}
        >{reducedMotion ? 'Motion off' : userPaused ? 'Play' : 'Pause'}</button>
        <button type="button" className="editorial-gallery__arrow" aria-label="Next image composition" onClick={() => move(1)}>›</button>
      </div>
      <div className="editorial-gallery__indicators" role="group" aria-label="Choose image composition">
        {items.map((item, dotIndex) => <button
          type="button"
          key={item.key}
          className={`editorial-gallery__indicator${dotIndex === activeIndex ? ' is-active' : ''}`}
          aria-label={`Show image composition ${dotIndex + 1} of ${items.length}`}
          aria-current={dotIndex === activeIndex ? 'true' : undefined}
          onClick={() => goTo(dotIndex)}
        />)}
      </div>
    </div>}
  </div>;
}
