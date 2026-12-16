import { useEffect, useRef, useState } from 'react';

// Tabs that jump to a section of a long form and follow the scroll position.
export function goToSection(id) {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}

export default function SectionTabs({ sections }) {
  const [active, setActive] = useState(sections[0][0]);
  const bar = useRef(null);
  const ids = sections.map(([id]) => id).join();

  useEffect(() => {
    const list = ids.split(',');
    const follow = () => {
      const h = document.documentElement;
      let now = list[0];
      for (const id of list) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < 180) now = id; }
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= h.scrollHeight - 4) now = list[list.length - 1];
      setActive(now);
    };
    follow();
    window.addEventListener('scroll', follow, { passive: true });
    return () => window.removeEventListener('scroll', follow);
  }, [ids]);

  useEffect(() => {
    const b = bar.current; const t = b && b.querySelector('.on');
    if (t) b.scrollLeft = t.offsetLeft - (b.clientWidth - t.offsetWidth) / 2;
  }, [active]);

  return (
    <nav className="steps" ref={bar} aria-label="Sections">
      {sections.map(([id, label]) => (
        <button type="button" key={id} className={id === active ? 'on' : ''} aria-current={id === active ? 'true' : undefined} onClick={() => goToSection(id)}>{label}</button>
      ))}
    </nav>
  );
}
