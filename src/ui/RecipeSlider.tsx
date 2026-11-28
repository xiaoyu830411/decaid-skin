import type { RefObject } from 'react'
import { MinusIcon, PlusIcon } from './icons'

interface RecipeSliderProps {
  id: string
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit: string
  disabled?: boolean
  formatValue?: (value: number) => string
  showLimitsUnit?: boolean
  presentation?: 'full' | 'slider-only'
  className?: string
  inputRef?: RefObject<HTMLInputElement>
  invalid?: boolean
  errorId?: string
  decreaseLabel?: string
  increaseLabel?: string
  onChange: (value: number) => void
}

function readSliderValue(raw: string, current: number, min: number, max: number): number {
  const value = Number(raw)
  return Number.isFinite(value) && raw.trim() ? Math.min(max, Math.max(min, value)) : current
}

export function RecipeSlider({
  id, label, value, min, max, step = 1, unit, disabled = false,
  formatValue = String, showLimitsUnit = false, presentation = 'full', className = '', inputRef, invalid = false, errorId,
  decreaseLabel, increaseLabel, onChange,
}: RecipeSliderProps) {
  const displayedValue = formatValue(value)
  const displayedMin = formatValue(min)
  const displayedMax = formatValue(max)
  const slider = <input
    ref={inputRef}
    id={id}
    type="range"
    min={min}
    max={max}
    step={step}
    value={value}
    disabled={disabled}
    aria-label={label}
    aria-invalid={invalid || undefined}
    aria-describedby={invalid ? errorId : undefined}
    aria-valuetext={`${displayedValue} ${unit}`}
    onChange={(event) => onChange(readSliderValue(event.target.value, value, min, max))}
  />
  const output = <output
    htmlFor={id}
    aria-label={`${label} ${displayedValue} ${unit}`}
  >{displayedValue}<small>{unit}</small></output>
  const sliderOnly = presentation === 'slider-only'
  const hasSteppers = Boolean(decreaseLabel && increaseLabel)
  const adjust = (direction: -1 | 1) => {
    const next = Math.min(max, Math.max(min, value + direction * step))
    onChange(Number(next.toFixed(3)))
  }
  const limits = !sliderOnly && <div className="slider-limits" aria-hidden={showLimitsUnit ? undefined : true}>
    <span>{displayedMin}{showLimitsUnit ? ` ${unit}` : ''}</span>
    <span>{displayedMax}{showLimitsUnit ? ` ${unit}` : ''}</span>
  </div>
  return (
    <div className={`recipe-slider${sliderOnly ? ' recipe-slider-only' : ''}${className ? ` ${className}` : ''}`}>
      {!sliderOnly && <div><label htmlFor={id}>{label}</label>{output}</div>}
      {hasSteppers ? <div className="recipe-slider-stepper">
        <button type="button" className="slider-step-button" aria-label={decreaseLabel} disabled={disabled || value <= min} onClick={() => adjust(-1)}><MinusIcon /></button>
        <div className="recipe-slider-stepper-range">{slider}{limits}</div>
        <button type="button" className="slider-step-button" aria-label={increaseLabel} disabled={disabled || value >= max} onClick={() => adjust(1)}><PlusIcon /></button>
      </div> : <>{slider}{limits}</>}
    </div>
  )
}
