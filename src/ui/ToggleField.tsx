interface ToggleFieldProps {
  label: string
  checked: boolean
  disabled?: boolean
  className?: string
  onChange: (checked: boolean) => void
}

export function ToggleField({ label, checked, disabled = false, className, onChange }: ToggleFieldProps) {
  return (
    <label className={`multilingual-option toggle-field${className ? ` ${className}` : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  )
}
