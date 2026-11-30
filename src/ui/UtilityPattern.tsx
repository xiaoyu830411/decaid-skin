export type UtilityType = 'hotWater' | 'steam' | 'flush' | 'water'

export function UtilityPattern({ type }: { type: UtilityType }) {
  const drops = [[25, 22], [61, 45], [98, 20], [137, 48], [176, 24], [215, 50], [45, 66], [119, 64], [196, 69]]
  return (
    <svg className={`utility-pattern utility-pattern-${type}`} viewBox="0 0 240 150" fill="none" aria-hidden="true" preserveAspectRatio="xMidYMin meet">
      {type === 'hotWater' && <>
        <rect width="240" height="150" fill="#f3ede4" />
        <path d="M0 77C32 67 54 86 84 76C116 66 143 86 174 76C201 68 220 74 240 79V150H0V77Z" fill="#df8a47" />
        <path d="M0 77C32 67 54 86 84 76C116 66 143 86 174 76C201 68 220 74 240 79" stroke="#f3b277" strokeWidth="3" />
      </>}
      {type === 'steam' && <>
        <rect width="240" height="150" fill="#efedea" />
        <path d="M137 0H240V150H119C104 131 132 115 119 96C105 76 135 64 123 43C115 27 126 13 137 0Z" fill="#c3c5c4" />
        <path d="M177 0H240V150H157C143 129 172 111 157 89C143 68 174 51 161 31C154 19 164 8 177 0Z" fill="#b2b6b5" opacity=".52" />
        <path d="M140 0C126 17 124 29 132 44C143 65 116 79 127 98C139 118 119 133 127 150" stroke="#e0e1df" strokeWidth="4" opacity=".72" />
      </>}
      {type === 'flush' && <>
        <rect width="240" height="150" fill="#f3ede4" />
        <rect width="240" height="78" fill="#e3edef" />
        <g fill="#6f9fb3">{drops.map(([x, y]) => <path key={`${x}-${y}`} d="M0 -8C0 -8 -5 -2 -5 2C-5 5 -3 7 0 7C3 7 5 5 5 2C5 -2 0 -8 0 -8Z" transform={`translate(${x} ${y})`} />)}</g>
        <path d="M0 78H240" stroke="#c6dade" strokeWidth="2" />
      </>}
      {type === 'water' && <>
        <rect width="240" height="150" fill="#e8f1f3" />
        <rect x="50" y="18" width="140" height="116" rx="20" fill="#f6faf9" stroke="#9bbbc4" strokeWidth="3" />
        <path d="M53 82C85 70 104 94 132 82C157 72 171 87 187 82V114C187 124 179 131 169 131H71C61 131 53 124 53 114V82Z" fill="#91c5d2" />
        <path d="M53 82C85 70 104 94 132 82C157 72 171 87 187 82" stroke="#5897b1" strokeWidth="3" />
      </>}
    </svg>
  )
}
