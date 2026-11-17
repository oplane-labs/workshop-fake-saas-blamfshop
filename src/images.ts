import sharp from 'sharp'

export const UPLOAD = {
  maxBytes: 5 * 1024 * 1024,
  minSide: 200,
  // Decompression-bomb guard: a small file can declare a huge canvas.
  maxPixels: 40_000_000,
  formats: ['jpeg', 'png', 'webp'] as const,
  outputSide: 800,
  // DynamoDB items cap at 400 KB; leave room for the key and attributes.
  maxStoredBytes: 350 * 1024,
}

export const UPLOAD_ACCEPT = 'image/jpeg,image/png,image/webp'
export const UPLOAD_HINT = `JPEG, PNG or WebP, up to 5 MB, at least ${UPLOAD.minSide}×${UPLOAD.minSide} px. Fitted into a square and saved as WebP.`

export const uploadedImagePath = (tenantId: string, imageId: string) => `/images/${tenantId}/${imageId}.webp`

// Always re-encode: the stored bytes are produced by us, never the uploader's file, so metadata (GPS),
// polyglot payloads and format tricks do not survive. Format is detected from content, not the name or MIME type.
export async function processUpload(file: File): Promise<{ bytes: Buffer } | { error: string }> {
  if (file.size > UPLOAD.maxBytes) return { error: 'Image is larger than 5 MB.' }
  const input = Buffer.from(await file.arrayBuffer())
  const meta = await sharp(input, { limitInputPixels: UPLOAD.maxPixels })
    .metadata()
    .catch(() => undefined)
  if (!meta?.format || !(UPLOAD.formats as readonly string[]).includes(meta.format)) {
    return { error: 'Image must be a JPEG, PNG or WebP file.' }
  }
  if (!meta.width || !meta.height || meta.width * meta.height > UPLOAD.maxPixels) return { error: 'Image dimensions are too large.' }
  if (Math.min(meta.width, meta.height) < UPLOAD.minSide) return { error: `Image must be at least ${UPLOAD.minSide}×${UPLOAD.minSide} px.` }

  for (const quality of [80, 60]) {
    const bytes = await sharp(input, { limitInputPixels: UPLOAD.maxPixels })
      .rotate()
      .resize(UPLOAD.outputSide, UPLOAD.outputSide, { fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .webp({ quality })
      .toBuffer()
    if (bytes.length <= UPLOAD.maxStoredBytes) return { bytes }
  }
  return { error: 'Image is too detailed to store. Try a simpler picture.' }
}
