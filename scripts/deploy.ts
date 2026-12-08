import { $ } from 'bun'

const pkg = 'build/web'
const cdkArgs = process.argv.slice(2)

await $`bun run build`
await $`rm -rf build && mkdir -p ${pkg} && cp -R dist/. ${pkg}`
// Web Functions run on Linux arm64 only, and sharp is the one native dependency left outside the bundle.
const { sharp } = (await Bun.file('package.json').json()).dependencies
await Bun.write(`${pkg}/package.json`, JSON.stringify({ type: 'module', dependencies: { sharp } }))
await $`bun install --production --no-save --os=linux --cpu=arm64`.cwd(pkg)

await $`bun run cdk deploy BlamfshopApp --outputs-file build/outputs.json ${cdkArgs}`
const { BlamfshopApp } = await Bun.file('build/outputs.json').json()
await $`aws s3 sync public/products s3://${BlamfshopApp.ImagesBucket}/products --delete --content-type image/webp --cache-control ${'public, max-age=86400'}`
await $`bun run cdk deploy BlamfshopEdge -c originDomain=${BlamfshopApp.EndpointDomain} -c imagesBucket=${BlamfshopApp.ImagesBucket} ${cdkArgs}`
