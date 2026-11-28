import type { Drink } from '../drinks/model'
import { CoffeeIcon, CupIcon, GlassIcon, LeafIcon, MilkIcon, TeaIcon } from './icons'

const drinkIcons = {
  coffee: CoffeeIcon,
  cup: CupIcon,
  glass: GlassIcon,
  leaf: LeafIcon,
  tea: TeaIcon,
  milk: MilkIcon,
}

interface DrinkArtworkProps {
  drink: Pick<Drink, 'image' | 'icon'>
  className: string
  alt: string
}

export function DrinkArtwork({ drink, className, alt }: DrinkArtworkProps) {
  if (drink.image) {
    return <img src={drink.image} alt={alt} className={className} draggable="false" />
  }
  const Icon = drinkIcons[drink.icon as keyof typeof drinkIcons] ?? CoffeeIcon
  return (
    <div
      className={`${className} drink-icon-art`}
      data-icon={drink.icon}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      <Icon />
    </div>
  )
}
