// Package the existing production build for a browser that cannot reach the Cloud computer.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const dist = resolve('dist')
let html = await readFile(resolve(dist,'index.html'), 'utf8')
const cssLink = html.match(/<link\b[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/)
const scriptTag = html.match(/<script\b[^>]*src="(\/assets\/[^"]+\.js)"[^>]*><\/script>/)
if (!cssLink || !scriptTag) throw new Error('请先运行 npm run build 并确认入口产物。')

const asData = async (name, type) => 'data:' + type + ';base64,' + (await readFile(resolve(dist,name))).toString('base64')
const mark = await asData('mark.svg','image/svg+xml')
const landscape = await asData('landscape.webp','image/webp')
const css = (await readFile(resolve(dist,cssLink[1].slice(1)),'utf8')).replaceAll('/landscape.webp',landscape)
const js = (await readFile(resolve(dist,scriptTag[1].slice(1)),'utf8')).replaceAll('/mark.svg',mark)
html = html.replace(cssLink[0], () => '<style>' + css + '</style>')
  .replace(scriptTag[0], '')
  .replace('/mark.svg',mark)
  .replace('</body>', () => '<script type="module">' + js.replace(/<\/script/gi,'<\\/script') + '</script></body>')
await writeFile(resolve(dist,'diqi-offline.html'),html)
console.log('已生成 dist/diqi-offline.html')
