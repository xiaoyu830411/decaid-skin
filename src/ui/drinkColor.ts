const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const RGB_COLOR = /^rgb\(\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*\)$/

export function parseDrinkColor(input: string): string | null {
  const value = input.trim()
  if (HEX_COLOR.test(value)) return value.toUpperCase()
  const match = RGB_COLOR.exec(value)
  if (!match) return null
  const channels = match.slice(1).map(Number)
  if (channels.some((channel) => channel > 255)) return null
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

function rgbToHue(red: number, green: number, blue: number): number {
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  if (delta === 0) return 32
  const hue = max === red
    ? 60 * (((green - blue) / delta) % 6)
    : max === green
      ? 60 * ((blue - red) / delta + 2)
      : 60 * ((red - green) / delta + 4)
  return (hue + 360) % 360
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const segment = (((hue % 360) + 360) % 360) / 60
  const second = chroma * (1 - Math.abs((segment % 2) - 1))
  const [red, green, blue] = segment < 1
    ? [chroma, second, 0]
    : segment < 2
      ? [second, chroma, 0]
      : segment < 3
        ? [0, chroma, second]
        : segment < 4
          ? [0, second, chroma]
          : segment < 5
            ? [second, 0, chroma]
            : [chroma, 0, second]
  const match = lightness - chroma / 2
  return `#${[red, green, blue].map((channel) => Math.round((channel + match) * 255).toString(16).padStart(2, '0')).join('')}`
}

export function accentColorForBackground(background: string): string {
  const color = parseDrinkColor(background)
  if (!color) throw new Error('invalid drink background color')
  const channels = [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16))
  return hslToHex(rgbToHue(channels[0], channels[1], channels[2]), 0.38, 0.35).toUpperCase()
}
