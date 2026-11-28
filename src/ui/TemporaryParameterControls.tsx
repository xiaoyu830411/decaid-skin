import { useEffect, useRef } from 'react'
import { ChevronLeftIcon, MinusIcon, PlusIcon } from './icons'
import { RecipeSlider } from './RecipeSlider'

export type TemporaryParameterField = 'currentDose' | 'currentYield' | 'currentTemperature'

interface TemporaryParameterControlsProps {
  idPrefix: string
  field: TemporaryParameterField
  label: string
  value: number
  min: number
  max: number
  sliderMax?: number
  step: number
  unit: string
  invalid?: boolean
  errorId?: string
  backLabel: string
  decreaseLabel: string
  increaseLabel: string
  variant?: 'steps' | 'recipe'
  onChange: (value: number) => void
  onClose: (restoreFocus: boolean) => void
}

export function TemporaryParameterControls({
  idPrefix, field, label, value, min, max, sliderMax, step, unit,
  invalid = false, errorId, backLabel, decreaseLabel, increaseLabel, variant = 'steps', onChange, onClose,
}: TemporaryParameterControlsProps) {
  const sliderRef = useRef<HTMLInputElement>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const currentValue = Number.isFinite(value) ? value : min
  const sliderMaximum = sliderMax ?? max
  const update = (nextValue: number) => onChange(Math.min(max, Math.max(min, nextValue)))
  const adjust = (direction: -1 | 1) => update(Number((value + direction * step).toFixed(3)))

  useEffect(() => {
    sliderRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const handleOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !controlsRef.current?.contains(event.target)) onClose(false)
    }
    document.addEventListener('pointerdown', handleOutsidePointer)
    return () => document.removeEventListener('pointerdown', handleOutsidePointer)
  }, [onClose])

  return (
    <div
      ref={controlsRef}
      id={`${idPrefix}-adjustment`}
      className={`${idPrefix}-adjustment${variant === 'recipe' ? ` ${idPrefix}-adjustment-recipe` : ''}`}
      role="tabpanel"
      aria-labelledby={`${idPrefix}-tab-${field}`}
    >
      <button type="button" className={`${idPrefix}-current`} aria-label={backLabel} onClick={() => onClose(true)}>
        <ChevronLeftIcon />
        <span>{label}</span>
        <strong>{value}<small>{unit}</small></strong>
      </button>
      {variant === 'recipe' ? (
        <RecipeSlider
          inputRef={sliderRef}
          id={`${idPrefix}-range`}
          label={label}
          value={currentValue}
          min={min}
          max={sliderMaximum}
          step={step}
          unit={unit}
          presentation="slider-only"
          invalid={invalid}
          errorId={errorId}
          onChange={update}
        />
      ) : (
        <>
          <button type="button" className={`${idPrefix}-step slider-step-button`} aria-label={decreaseLabel} disabled={value <= min} onClick={() => adjust(-1)}><MinusIcon /></button>
          <div className={`${idPrefix}-slider`}>
            <RecipeSlider
              inputRef={sliderRef}
              id={`${idPrefix}-range`}
              label={label}
              value={currentValue}
              min={min}
              max={sliderMaximum}
              step={step}
              unit={unit}
              presentation="slider-only"
              invalid={invalid}
              errorId={errorId}
              onChange={update}
            />
            <div aria-hidden="true"><span>{min}</span><span>{sliderMaximum} {unit}</span></div>
          </div>
          <button type="button" className={`${idPrefix}-step slider-step-button`} aria-label={increaseLabel} disabled={value >= max} onClick={() => adjust(1)}><PlusIcon /></button>
        </>
      )}
    </div>
  )
}
