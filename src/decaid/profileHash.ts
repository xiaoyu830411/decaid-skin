import type { ProfileData, ProfileStep } from './profile'

const DART_DOUBLE = Symbol('dart-double')
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

function sha256(bytes: Uint8Array): Uint8Array {
  const bitLength = bytes.length * 8
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000))
  view.setUint32(padded.length - 4, bitLength >>> 0)

  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const words = new Uint32Array(64)
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) words[index] = view.getUint32(offset + index * 4)
    for (let index = 16; index < 64; index += 1) {
      const previous = words[index - 15]
      const recent = words[index - 2]
      const sigma0 = rotateRight(previous, 7) ^ rotateRight(previous, 18) ^ (previous >>> 3)
      const sigma1 = rotateRight(recent, 17) ^ rotateRight(recent, 19) ^ (recent >>> 10)
      words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0
    }
    let [a, b, c, d, e, f, g, h] = hash
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)
      const choice = (e & f) ^ (~e & g)
      const temporary1 = (h + sum1 + choice + SHA256_K[index] + words[index]) >>> 0
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)
      const majority = (a & b) ^ (a & c) ^ (b & c)
      const temporary2 = (sum0 + majority) >>> 0
      h = g
      g = f
      f = e
      e = (d + temporary1) >>> 0
      d = c
      c = b
      b = a
      a = (temporary1 + temporary2) >>> 0
    }
    hash[0] = (hash[0] + a) >>> 0
    hash[1] = (hash[1] + b) >>> 0
    hash[2] = (hash[2] + c) >>> 0
    hash[3] = (hash[3] + d) >>> 0
    hash[4] = (hash[4] + e) >>> 0
    hash[5] = (hash[5] + f) >>> 0
    hash[6] = (hash[6] + g) >>> 0
    hash[7] = (hash[7] + h) >>> 0
  }
  const result = new Uint8Array(32)
  const resultView = new DataView(result.buffer)
  hash.forEach((value, index) => resultView.setUint32(index * 4, value))
  return result
}

function dartDouble(value: number | null): unknown {
  return value === null ? null : { [DART_DOUBLE]: value }
}

function serializeStable(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(serializeStable).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    if (DART_DOUBLE in value) {
      const number = (value as { [DART_DOUBLE]: number })[DART_DOUBLE]
      if (Object.is(number, -0)) return '-0.0'
      return Number.isInteger(number) && Math.abs(number) < 1e21 ? `${number.toFixed(1)}` : JSON.stringify(number)
    }
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${serializeStable((value as Record<string, unknown>)[key])}`).join(',')}}`
  }
  throw new Error('unsupported profile hash value')
}

function canonicalStep(step: ProfileStep): unknown {
  return {
    name: step.name,
    pump: step.pump,
    transition: step.transition,
    exit: step.exit ? {
      type: step.exit.type,
      condition: step.exit.condition,
      value: dartDouble(step.exit.value),
    } : null,
    volume: dartDouble(step.volume),
    seconds: dartDouble(step.seconds),
    weight: dartDouble(step.weight),
    temperature: dartDouble(step.temperature),
    sensor: step.sensor,
    ...(step.pump === 'pressure' ? { pressure: dartDouble(step.pressure ?? 0) } : { flow: dartDouble(step.flow ?? 0) }),
    limiter: step.limiter ? {
      value: dartDouble(step.limiter.value),
      range: dartDouble(step.limiter.range),
    } : null,
  }
}

export function calculateProfileId(profile: ProfileData): string {
  const canonical = {
    version: profile.version,
    beverage_type: profile.beverage_type,
    steps: profile.steps.map(canonicalStep),
    tank_temperature: dartDouble(profile.tank_temperature),
    target_weight: dartDouble(profile.target_weight),
    target_volume: dartDouble(profile.target_volume),
    target_volume_count_start: profile.target_volume_count_start,
  }
  const input = new TextEncoder().encode(serializeStable(canonical))
  const digest = sha256(input)
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `profile:${hex.slice(0, 20)}`
}
