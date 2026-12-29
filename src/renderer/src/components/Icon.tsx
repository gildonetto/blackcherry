/**
 * Ícones próprios, no mesmo vocabulário do logo: traço reto, cantos vivos,
 * terminações quadradas. 20×20, traço de 1.6.
 */
const PATHS = {
  home: 'M3 9.5 10 3l7 6.5V17H12.5v-5h-5v5H3z',
  sale: 'M3 3h7.5L17 9.5 10.5 16 4 9.5V3zM7 6.5h.01',
  pieces: 'M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z',
  add: 'M10 3v14M3 10h14',
  movements: 'M3 7h12l-3-3M17 13H5l3 3',
  finance: 'M3 17V3M3 17h14M7 13v-3M11 13V7M15 13V5',
  reports: 'M5 2.5h7l3.5 3.5v11.5H5zM12 2.5V6h3.5M8 10h5M8 13h5',
  settings:
    'M10 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM10 2v2.5M10 15.5V18M2 10h2.5M15.5 10H18M4.3 4.3l1.8 1.8M13.9 13.9l1.8 1.8M4.3 15.7l1.8-1.8M13.9 6.1l1.8-1.8',
  folder: 'M2.5 4.5h5l1.5 2h8.5v9h-15z',
  trash: 'M3.5 5.5h13M8 5.5V3h4v2.5M5 5.5l1 11.5h8l1-11.5',
  edit: 'M12.5 3.5l4 4L7 17H3v-4z',
  check: 'M3.5 10.5 8 15l8.5-9',
  alert: 'M10 2.5 18 17H2zM10 8v4M10 14.5v.01',
  close: 'M4.5 4.5l11 11M15.5 4.5l-11 11',
  search: 'M8.5 3a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12.5 12.5 17 17',
  arrowRight: 'M3 10h13M11 5l5 5-5 5',
  rows: 'M2.5 5h15M2.5 10h15M2.5 15h15',
  receipt: 'M4 2.5h12v15l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5zM7 7h6M7 10h6M7 13h4',
  swap: 'M3 7h13l-3-3M17 13H4l3 3',
  download: 'M10 2.5v10M5.5 8.5l4.5 4.5 4.5-4.5M3 17h14',
  people:
    'M7.5 3a2.75 2.75 0 1 0 0 5.5 2.75 2.75 0 0 0 0-5.5zM2.5 17v-3.5h10V17M13 3.2a2.75 2.75 0 0 1 0 5.1M15 11h2.5v6',
  chat: 'M2.5 3.5h15v10H8l-4 3.5v-3.5H2.5z'
} as const

export type IconName = keyof typeof PATHS

export function Icon({
  name,
  size = 20,
  className
}: {
  name: IconName
  size?: number
  className?: string
}): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
