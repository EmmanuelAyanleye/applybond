const TYPES = ['image/png', 'image/jpeg', 'image/webp']
const MAX_BYTES = 5 * 1024 * 1024
const SIZE = 256
const MIN_SIDE = 64
const MAX_CHARS = 200_000

export class LogoError extends Error {}

function load(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new LogoError("That file couldn't be read as an image."))
    }
    img.src = url
  })
}

// Crops the middle square, shrinks it to 256px and re-encodes it, so whatever was uploaded only pixels come out.
export async function prepareLogo(file: File) {
  if (!TYPES.includes(file.type)) throw new LogoError('Use a PNG, JPEG or WebP image.')
  if (file.size > MAX_BYTES) throw new LogoError('Use an image under 5 MB.')
  const img = await load(file)
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  if (side < MIN_SIDE) throw new LogoError(`Use an image at least ${MIN_SIDE} pixels wide and tall.`)

  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new LogoError("Your browser couldn't process the image.")
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE)

  // WebP keeps transparency and is small; older Safari can't encode it and hands back PNG instead.
  let data = canvas.toDataURL('image/webp', 0.86)
  if (!data.startsWith('data:image/webp') || data.length > MAX_CHARS) data = canvas.toDataURL('image/png')
  if (data.length > MAX_CHARS) data = canvas.toDataURL('image/jpeg', 0.85)
  if (data.length > MAX_CHARS) throw new LogoError('That image is too detailed to use as a logo. Try a simpler one.')
  return data
}
