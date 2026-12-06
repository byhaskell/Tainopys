type P = { size?: number }

type SvgProps = {
  size: number
  children: React.ReactNode
  strokeWidth?: number
  filled?: boolean
}

function Svg({ size, children, strokeWidth = 1.8, filled }: SvgProps): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export const LockIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Svg>
)

export const FingerprintIcon = ({ size = 22 }: P) => (
  <Svg size={size} strokeWidth={1.6}>
    <path d="M12 11v3a8 8 0 0 1-1.5 4.5" />
    <path d="M8.5 12a3.5 3.5 0 0 1 7 0v1.5a12 12 0 0 1-1 4.8" />
    <path d="M5.5 15.5A10 10 0 0 0 6 12a6 6 0 0 1 12 0v1a15 15 0 0 1-.6 4" />
    <path d="M4 9a9 9 0 0 1 16 0" />
  </Svg>
)

export const DownloadIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <path d="M12 3v12" />
    <path d="M7 10l5 5 5-5" />
    <path d="M5 20h14" />
  </Svg>
)

export const GearIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
  </Svg>
)

export const ChevronLeft = ({ size = 16 }: P) => (
  <Svg size={size} strokeWidth={2}>
    <path d="M15 6l-6 6 6 6" />
  </Svg>
)

export const ChevronRight = ({ size = 16 }: P) => (
  <Svg size={size} strokeWidth={2}>
    <path d="M9 6l6 6-6 6" />
  </Svg>
)

export const BulletListIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <circle cx="4.5" cy="6" r="1" fill="currentColor" />
    <circle cx="4.5" cy="12" r="1" fill="currentColor" />
    <circle cx="4.5" cy="18" r="1" fill="currentColor" />
  </Svg>
)

export const OrderedListIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <path d="M10 6h10M10 12h10M10 18h10" />
    <path d="M4 5h1v4M4 9h2M4 14h2l-2 3h2" strokeWidth={1.4} />
  </Svg>
)

export const QuoteIcon = ({ size = 18 }: P) => (
  <Svg size={size} filled>
    <path d="M7 7h4v4c0 3-1.5 5-4 6l-.6-1.2C8 15 8.6 13.8 8.7 12H7zM14 7h4v4c0 3-1.5 5-4 6l-.6-1.2c1.6-.8 2.2-2 2.3-3.8H14z" />
  </Svg>
)

export const AlignIcon = ({ size = 18, align }: P & { align: 'left' | 'center' | 'right' }) => {
  const short = {
    left: 'M4 10h10M4 18h10',
    center: 'M7 10h10M7 18h10',
    right: 'M10 10h10M10 18h10',
  }
  return (
    <Svg size={size}>
      <path d={`M4 6h16M4 14h16${short[align].replace(/^/, ' ')}`} />
    </Svg>
  )
}

export const ImageIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="M21 16l-5-5-8 8" />
  </Svg>
)

export const ClearFormatIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <path d="M5 5h12M11 5 8 19" />
    <path d="m14 14 6 6M20 14l-6 6" />
  </Svg>
)
