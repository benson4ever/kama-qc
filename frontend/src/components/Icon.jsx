const PATHS = {
  back: 'm15 5-7 7 7 7', go: 'm9 5 7 7-7 7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6 6 18', check: 'm4 12.5 5 5L20 6.5',
  save: 'M5 3h11l4 4v14H4V3ZM8 3v5h7V3M7 21v-8h10v8', edit: 'M4 20h4L19 9l-4-4L4 16ZM13 7l4 4', pdf: 'M12 4v11M7 11l5 5 5-5M5 20h14',
};
export default function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
  );
}
