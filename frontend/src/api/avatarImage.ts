// Shrinks a chosen photo before upload: center-cropped to a square, at most
// 1024 px, as a JPEG. createImageBitmap applies the photo's EXIF rotation, so
// phone photos come out upright, and the canvas re-encode drops the EXIF data
// (GPS position included) before anything leaves the browser. The backend
// crops, resizes, and re-encodes again, so this is for upload size and
// orientation, not safety.

const MAX_SIDE = 1024

export async function prepareAvatar(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('That image format can’t be read here. Use a JPEG or PNG.')
  }
  const side = Math.min(bitmap.width, bitmap.height)
  const out = Math.min(side, MAX_SIDE)
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser can’t prepare the image.')
  ctx.fillStyle = '#ffffff' // transparent areas, which JPEG can't keep
  ctx.fillRect(0, 0, out, out)
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
  if (!blob) throw new Error('This browser can’t prepare the image.')
  return blob
}
