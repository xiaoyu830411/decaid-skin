import { useTranslation } from 'react-i18next'

export const GROUP_HEAD_FUNCTION_COLORS = {
  hotWater: '#83d3df',
  steam: '#c2b3df',
  espresso: '#e6b75e',
  flush: '#8fcbaa',
} as const

const buttons = [
  { id: 'hotWater', x: 60, y: 14, color: GROUP_HEAD_FUNCTION_COLORS.hotWater },
  { id: 'steam', x: 106, y: 60, color: GROUP_HEAD_FUNCTION_COLORS.steam },
  { id: 'espresso', x: 60, y: 106, color: GROUP_HEAD_FUNCTION_COLORS.espresso },
  { id: 'flush', x: 14, y: 60, color: GROUP_HEAD_FUNCTION_COLORS.flush },
]

export function GroupHeadHint() {
  const { t } = useTranslation()
  return (
    <svg className="group-head-hint" viewBox="0 0 120 120" role="img" aria-label={t('home.groupHeadHint')}>
      <circle cx="60" cy="60" r="56" fill="#637276" />
      <circle cx="60" cy="60" r="52" fill="#dfe4e1" />
      <circle cx="60" cy="60" r="49" fill="#111b20" />
      <circle cx="60" cy="60" r="42" fill="#10191d" stroke="#364247" />
      <g transform="translate(52 48) scale(.7)" fill="none" stroke="#e5e9e7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 11V6a2 2 0 0 0-4 0v5" />
        <path d="M14 10V4a2 2 0 0 0-4 0v6" />
        <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
        <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.9-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
      </g>
      {buttons.map((button) => (
        <g key={button.id}>
          {button.id === 'espresso' && <circle cx={button.x} cy={button.y} r="8" fill="none" stroke={button.color} strokeOpacity=".3" />}
          <circle cx={button.x} cy={button.y} r={button.id === 'espresso' ? 5 : 4} fill={button.color} opacity={button.id === 'espresso' ? 1 : .68} />
        </g>
      ))}
    </svg>
  )
}
