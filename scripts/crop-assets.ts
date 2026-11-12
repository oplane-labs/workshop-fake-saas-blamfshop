// One-off: split the sprite sheets in assets/ into one image per product.
// Items touch via shadows and plants, so each grid cut snaps to the emptiest line near its expected position.
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'

const sheets: { file: string; prefix: string; cols: number; xCuts?: number[][] }[] = [
  { file: 'assets/cursedFurniture.png', prefix: 'a', cols: 3 },
  { file: 'assets/cursedFurniture2.png', prefix: 'b', cols: 3 },
  {
    file: 'assets/cursedFurniture3.png',
    prefix: 'c',
    cols: 0,
    // Irregular layout: cuts measured from the column ink profile.
    xCuts: [
      [0, 186, 322, 444, 694, 990, 1277, 1536],
      [0, 252, 570, 747, 941, 1132, 1371, 1536],
      [0, 196, 451, 691, 851, 1056, 1229, 1402, 1536],
    ],
  },
]
const ROWS = 3
const INK = 215
const OUT = 'public/products'

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

function cuts(length: number, parts: number, inkAt: (i: number) => number) {
  const window = Math.floor(length / parts / 4)
  const inner = range(parts - 1).map((k) => {
    const expected = Math.round(((k + 1) * length) / parts)
    return range(2 * window + 1)
      .map((d) => expected - window + d)
      .reduce((best, i) => (inkAt(i) < inkAt(best) ? i : best))
  })
  return [0, ...inner, length]
}

await mkdir(OUT, { recursive: true })

for (const sheet of sheets) {
  const { data, info } = await sharp(sheet.file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const isInk = (x: number, y: number) => {
    const i = (y * width + x) * channels
    return data[i] < INK || data[i + 1] < INK || data[i + 2] < INK
  }
  const ys = cuts(height, ROWS, (y) => range(width).filter((x) => isInk(x, y)).length)
  let n = 0
  for (let r = 0; r < ROWS; r++) {
    const [top, bottom] = [ys[r], ys[r + 1]]
    const xs = sheet.xCuts?.[r] ?? cuts(width, sheet.cols, (x) => range(bottom - top).filter((d) => isInk(x, top + d)).length)
    for (let c = 0; c < xs.length - 1; c++) {
      n++
      // Separate pipeline: sharp applies trim before extract when chained.
      const cell = await sharp(sheet.file).extract({ left: xs[c], top, width: xs[c + 1] - xs[c], height: bottom - top }).toBuffer()
      await sharp(cell)
        .trim({ background: '#ffffff', threshold: 20 })
        .resize(360, 360, { fit: 'contain', background: '#ffffff' })
        .extend({ top: 20, bottom: 20, left: 20, right: 20, background: '#ffffff' })
        .flatten({ background: '#ffffff' })
        .webp({ quality: 82 })
        .toFile(`${OUT}/${sheet.prefix}${String(n).padStart(2, '0')}.webp`)
    }
  }
  console.log(`${sheet.file}: ${n} items, row cuts ${ys.join(',')}`)
}
