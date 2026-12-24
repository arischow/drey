const PATHS = {
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  filter: 'M4 5h16l-6 7.500V19l-4-2v-4.500z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  pencil: 'M4 20l1-4L16 5l3 3L8 19l-4 1z',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  group: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z',
  panel: 'M4 5h16v14H4zM14 5v14',
  remove: 'M5 12h14',
  card: 'M5 5h14v14H5zM8 9h8M8 13h5',
  board: 'M9 4L3 6.500V20l6-2.500 6 2.500 6-2.500V4l-6 2.500zM9 4v13.500M15 6.500V20',
  cards: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  existing: 'M4 8V4h12v4M4 8v8h4M8 8h12v12H8zM14 11v6M11 14h6',
  bullets: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  numbers: 'M10 6h10M10 12h10M10 18h10M4 4.5L5.5 4v4M4 8h3M4 14.5c0-2 3-2 3-.3C7 15.500 4 17 4 18.500h3',
  tasks: 'M4 5h5v5H4zM13 7.500h7M4 14h5v5H4zM13 16.500h7M5.300 16.500l1 1 1.700-2',
  toggle: 'M4 4.500l4.500 3.500L4 11.500zM12 8h8M9 16.500h11',
  quote: 'M5 6v12M9 8h11M9 12h11M9 16h7',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  cardLink: 'M9 9V5h11v14H9v-4M3 12h11M11 9l3 3-3 3',
  link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1',
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 16 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

export function IconButton({ icon, label, children, className = '', ...rest }:
  { icon?: IconName; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`icon-button ${className}`} title={label} aria-label={label} {...rest}>
      {icon ? <Icon name={icon} /> : children}
    </button>
  );
}
