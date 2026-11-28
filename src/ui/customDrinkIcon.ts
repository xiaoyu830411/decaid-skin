import type { Drink } from '../drinks/model'

export const CUSTOM_ICON_MAX_BYTES = 10 * 1024 * 1024
const CUSTOM_ICON_SIZE = 256
const CUSTOM_ICON_MAX_DATA_LENGTH = 350_000
const acceptedTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])

export type CustomIconErrorCode = 'type' | 'size' | 'read'

export class CustomIconError extends Error {
  constructor(readonly code: CustomIconErrorCode) {
    super(code)
  }
}

function readBytes(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new CustomIconError('read'))
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result)
      else reject(new CustomIconError('read'))
    }
    reader.readAsArrayBuffer(file)
  })
}

function hasExpectedSignature(bytes: Uint8Array, type: string): boolean {
  if (type === 'image/png') {
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)
  }
  if (type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (type === 'image/webp') {
    return bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
      && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  }
  return false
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

function sampledTheme(context: CanvasRenderingContext2D): Pick<Drink, 'themeColor' | 'accentColor'> {
  const pixels = context.getImageData(0, 0, CUSTOM_ICON_SIZE, CUSTOM_ICON_SIZE).data
  const buckets = Array.from({ length: 36 }, () => ({ weight: 0, x: 0, y: 0 }))
  let visibleWeight = 0
  let dominant: { hue: number; weight: number } | undefined
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3] / 255
    if (alpha === 0) continue
    visibleWeight += alpha
    const red = pixels[index]
    const green = pixels[index + 1]
    const blue = pixels[index + 2]
    const saturation = (Math.max(red, green, blue) - Math.min(red, green, blue)) / 255
    const weight = alpha * saturation
    if (weight === 0) continue
    const hue = rgbToHue(red, green, blue)
    const bucket = buckets[Math.floor(hue / 10) % buckets.length]
    const radians = hue * Math.PI / 180
    bucket.weight += weight
    bucket.x += Math.cos(radians) * weight
    bucket.y += Math.sin(radians) * weight
    if (!dominant || bucket.weight > dominant.weight) dominant = { hue, weight: bucket.weight }
  }
  if (visibleWeight === 0) throw new CustomIconError('read')
  if (dominant) {
    const bucket = buckets[Math.floor(dominant.hue / 10) % buckets.length]
    dominant.hue = (Math.atan2(bucket.y, bucket.x) * 180 / Math.PI + 360) % 360
  }
  const hue = dominant?.hue ?? 32
  return {
    themeColor: hslToHex(hue, 0.28, 0.88),
    accentColor: hslToHex(hue, 0.38, 0.35),
  }
}

export async function createCustomDrinkIcon(
  file: File,
): Promise<Pick<Drink, 'image' | 'themeColor' | 'accentColor'>> {
  if (!acceptedTypes.has(file.type)) throw new CustomIconError('type')
  if (file.size <= 0 || file.size > CUSTOM_ICON_MAX_BYTES) throw new CustomIconError('size')
  const bytes = new Uint8Array(await readBytes(file))
  if (!hasExpectedSignature(bytes, file.type)) throw new CustomIconError('type')
  if (typeof createImageBitmap !== 'function') throw new CustomIconError('read')
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: file.type }))
    if (bitmap.width < 1 || bitmap.height < 1 || bitmap.width > 4096 || bitmap.height > 4096) {
      throw new CustomIconError('size')
    }
    const canvas = document.createElement('canvas')
    canvas.width = CUSTOM_ICON_SIZE
    canvas.height = CUSTOM_ICON_SIZE
    const context = canvas.getContext('2d')
    if (!context) throw new CustomIconError('read')
    context.drawImage(bitmap, 0, 0, CUSTOM_ICON_SIZE, CUSTOM_ICON_SIZE)
    const theme = sampledTheme(context)
    const image = canvas.toDataURL('image/png')
    if (!image.startsWith('data:image/png;base64,') || image.length > CUSTOM_ICON_MAX_DATA_LENGTH) {
      throw new CustomIconError('size')
    }
    return { image, ...theme }
  } catch (error) {
    if (error instanceof CustomIconError) throw error
    throw new CustomIconError('read')
  } finally {
    bitmap?.close()
  }
}
