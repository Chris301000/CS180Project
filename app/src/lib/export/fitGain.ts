/**
 * What to multiply every sample by so the loudest just fits in -1 to 1. Songs
 * that already fit are left as they are; anything louder would be distorted.
 */
export function fitGain(channels: Float32Array[]): number {
  let peak = 0
  for (const channel of channels) {
    for (const sample of channel) peak = Math.max(peak, Math.abs(sample))
  }
  return peak > 1 ? 1 / peak : 1
}
