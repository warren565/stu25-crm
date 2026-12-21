type Props = { className?: string; title?: string }

/**
 * Stu 25 brand mark: rounded emerald tile with a bold "S" formed by two studio
 * frame arcs and a small "25" chip. Crisp SVG, legible from 20px (favicon) up.
 */
export function BrandMark({ className = 'h-10 w-10', title = 'Stu 25' }: Props) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label={title} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="stu25-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="61" height="61" rx="16" fill="url(#stu25-bg)" />
      <rect x="1.5" y="1.5" width="61" height="61" rx="16" fill="none" stroke="#6ee7b7" strokeOpacity="0.55" strokeWidth="1.5" />
      {/* Stylised S */}
      <path
        d="M40.5 20.5c-2.2-2.3-5.4-3.5-9-3.5-5.6 0-9.5 3-9.5 7.4 0 4.1 3 6.1 8.6 7.4l2.6.6c3.4.8 4.9 1.8 4.9 3.8 0 2.4-2.3 3.9-5.9 3.9-3.6 0-6.4-1.4-8.4-4"
        fill="none"
        stroke="#052e23"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
      {/* 25 chip */}
      <rect x="33" y="44" width="24" height="14" rx="5" fill="#09090b" />
      <text
        x="45"
        y="54.6"
        textAnchor="middle"
        fontFamily="ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
        fontWeight="800"
        fontSize="10.5"
        fill="#6ee7b7"
        letterSpacing="0.2"
      >
        25
      </text>
    </svg>
  )
}
