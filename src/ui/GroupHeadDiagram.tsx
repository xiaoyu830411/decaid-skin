import { useId } from 'react'
import { useTranslation } from 'react-i18next'

export function GroupHeadDiagram() {
  const { t } = useTranslation()
  const id = useId().replace(/:/g, '')
  return (
    <svg
      className="group-head-diagram"
      viewBox="0 0 720 720"
      role="img"
      aria-label={t('onboarding.diagramLabel')}
    >
      <defs>
        <linearGradient id={`rim-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0" stopColor="#98a3a4" />
          <stop offset=".26" stopColor="#425156" />
          <stop offset=".5" stopColor="#a4aeac" />
          <stop offset=".76" stopColor="#344247" />
          <stop offset="1" stopColor="#718084" />
        </linearGradient>
        <radialGradient id={`face-${id}`} cx="42%" cy="32%" r="72%">
          <stop offset="0" stopColor="#253238" />
          <stop offset=".55" stopColor="#111b20" />
          <stop offset="1" stopColor="#080e11" />
        </radialGradient>
        <filter id={`dial-shadow-${id}`} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="12" stdDeviation="14" floodColor="#1d2528" floodOpacity=".18" />
        </filter>
      </defs>
      <circle cx="360" cy="360" r="326" fill={`url(#rim-${id})`} filter={`url(#dial-shadow-${id})`} />
      <circle cx="360" cy="360" r="309" fill="#e0e5e2" />
      <circle cx="360" cy="360" r="302" fill="#152126" />
      <circle cx="360" cy="360" r="290" fill={`url(#face-${id})`} />
      <circle cx="360" cy="360" r="258" fill="none" stroke="rgba(223,233,231,.14)" strokeWidth="2" />
      <g fill="none" stroke="#d9e0de" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M360 105C354 115 344 124 344 136C344 145 351 152 360 152C369 152 376 145 376 136C376 124 366 115 360 105Z" />
        <path d="M338 166C345 159 352 173 360 166C367 159 374 173 382 166M338 179C345 172 352 186 360 179C367 172 374 186 382 179" />
        <path d="M505 342V318M525 342V308M545 342V318M495 351C503 366 514 372 525 372C536 372 547 366 555 351" />
        <rect x="173" y="306" width="44" height="27" rx="8" />
        <path d="M195 351C195 351 188 359 188 365C188 369 191 372 195 372C199 372 202 369 202 365C202 359 195 351 195 351Z" />
        <path d="M330 510H384V530C384 548 372 560 357 560C342 560 330 548 330 530V510ZM384 517H392C406 517 406 537 392 537H384M326 570H392" />
      </g>
      <g transform="translate(333 285) scale(2.25)" fill="none" stroke="#e5e9e7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 11V6a2 2 0 0 0-4 0v5" />
        <path d="M14 10V4a2 2 0 0 0-4 0v6" />
        <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
        <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.9-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
      </g>
      <g fontFamily="inherit" fontSize="28" fontWeight="600" textAnchor="middle">
        <text x="360" y="222" fill="#83d3df">{t('onboarding.functions.hotWater')}</text>
        <text x="525" y="420" fill="#c2b3df">{t('onboarding.functions.steam')}</text>
        <text x="195" y="420" fill="#8fcbaa">{t('onboarding.functions.flush')}</text>
        <text x="360" y="425" fill="#e68277">{t('onboarding.functions.stop')}</text>
        <text x="360" y="620" fill="#e6b75e">{t('onboarding.functions.espresso')}</text>
      </g>
    </svg>
  )
}
