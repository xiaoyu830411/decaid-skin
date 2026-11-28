import type { CSSProperties } from 'react'
import { DEFAULT_DRINK_STORE, type Drink } from '../drinks/model'

type DrinkTheme = Pick<Drink, 'themeColor' | 'accentColor'>

const defaultDrink = DEFAULT_DRINK_STORE.coverFlow[0]
export const DEFAULT_DRINK_THEME: DrinkTheme = {
  themeColor: defaultDrink.themeColor,
  accentColor: defaultDrink.accentColor,
}

export function drinkThemeStyle(drink: DrinkTheme | null | undefined): CSSProperties | undefined {
  if (!drink) return undefined
  return {
    '--page-bg': drink.themeColor,
    '--drink-accent': drink.accentColor,
  } as CSSProperties
}

const iconPalettes: Record<string, readonly DrinkTheme[]> = {
  coffee: [
    { themeColor: '#eadcc9', accentColor: '#765037' },
    { themeColor: '#e6d5c5', accentColor: '#824b35' },
  ],
  cup: [
    { themeColor: '#edddd2', accentColor: '#98563e' },
    { themeColor: '#e9dfd2', accentColor: '#75604b' },
  ],
  glass: [
    { themeColor: '#dce8eb', accentColor: '#416d79' },
    { themeColor: '#e0e8e2', accentColor: '#4c7062' },
  ],
  leaf: [
    { themeColor: '#e0e8d8', accentColor: '#52704b' },
    { themeColor: '#e7e2d2', accentColor: '#6c7042' },
  ],
  tea: [
    { themeColor: '#e2eadb', accentColor: '#52704b' },
    { themeColor: '#ede3cf', accentColor: '#7b653c' },
  ],
  milk: [
    { themeColor: '#ece5dd', accentColor: '#826b59' },
    { themeColor: '#e6e2eb', accentColor: '#6c617a' },
  ],
}

export function automaticDrinkTheme(icon: string): DrinkTheme {
  const palette = iconPalettes[icon] ?? iconPalettes.coffee
  return { ...palette[0] }
}
