import { SearchIcon } from './icons'

interface SearchFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'search'
  placeholder?: string
  maxLength?: number
}

export function SearchField({ label, value, onChange, type = 'text', placeholder, maxLength }: SearchFieldProps) {
  return (
    <label className="search-field">
      <SearchIcon />
      <input
        type={type}
        aria-label={label}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}
