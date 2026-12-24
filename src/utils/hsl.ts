function toHex(value: number) {
  const hex = Math.round(value).toString(16)
  return hex.length === 1 ? '0' + hex : hex
}

function hslToRgb(hsl: string) {
  const [h, s, l] = hsl.split(' ')

  const hue = parseInt(h)
  let saturation = parseInt(s.replace('%', ''))
  let lightness = parseInt(l.replace('%', ''))

  // Convert HSL to RGB
  saturation /= 100
  lightness /= 100

  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const secondComponent = chroma * (1 - Math.abs(((hue / 60) % 2) - 1))
  const matchLightness = lightness - chroma / 2

  let red: number
  let green: number
  let blue: number

  if (hue < 60) {
    red = chroma
    green = secondComponent
    blue = 0
  } else if (hue < 120) {
    red = secondComponent
    green = chroma
    blue = 0
  } else if (hue < 180) {
    red = 0
    green = chroma
    blue = secondComponent
  } else if (hue < 240) {
    red = 0
    green = secondComponent
    blue = chroma
  } else if (hue < 300) {
    red = secondComponent
    green = 0
    blue = chroma
  } else {
    red = chroma
    green = 0
    blue = secondComponent
  }

  red = (red + matchLightness) * 255
  green = (green + matchLightness) * 255
  blue = (blue + matchLightness) * 255

  return [red, green, blue]
}

export function hslToHex(hsl: string) {
  const [red, green, blue] = hslToRgb(hsl)

  return `#${toHex(red)}${toHex(green)}${toHex(blue)}`
}

/**
 * Convert HSL values like "240 10% 3.9%" to "hsla(240, 10%, 3.9%, 1)".
 * @param hsl - The HSL string.
 * @param [alpha=1] - The alpha value (opacity), default is 1.
 */
export function hslToHsla(hsl: string, alpha = 1) {
  const hslBaseString = hsl.split(' ').join(', ')

  return `hsla(${hslBaseString}, ${alpha})`
}
