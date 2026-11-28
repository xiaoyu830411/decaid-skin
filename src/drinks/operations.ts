import type { Drink, DrinkStore } from './model'

export function appendDrink(store: DrinkStore, drink: Drink): DrinkStore {
  return { ...store, coverFlow: [...store.coverFlow, drink] }
}

export function replaceDrink(store: DrinkStore, id: string, drink: Drink): DrinkStore {
  return { ...store, coverFlow: store.coverFlow.map((item) => item.id === id ? drink : item) }
}

export function moveDrink(store: DrinkStore, id: string, targetIndex: number): DrinkStore {
  const sourceIndex = store.coverFlow.findIndex((drink) => drink.id === id)
  if (sourceIndex < 0) return store
  const boundedTarget = Math.max(0, Math.min(store.coverFlow.length - 1, targetIndex))
  if (boundedTarget === sourceIndex) return store
  const coverFlow = [...store.coverFlow]
  const [drink] = coverFlow.splice(sourceIndex, 1)
  coverFlow.splice(boundedTarget, 0, drink)
  return { ...store, coverFlow }
}

export function removeDrink(store: DrinkStore, id: string): DrinkStore {
  if (store.coverFlow.length <= 1 || !store.coverFlow.some((item) => item.id === id)) return store
  return { ...store, coverFlow: store.coverFlow.filter((item) => item.id !== id) }
}
