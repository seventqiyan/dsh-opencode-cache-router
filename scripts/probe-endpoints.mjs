import { readFile } from 'node:fs/promises'

const raw = await readFile(process.argv[2], 'utf8')
const keys = [...raw.matchAll(/[A-Za-z0-9_-]{16,}/g)].map((m) => m[0]).slice(0, 2)
const base = 'https://opencode.ai/inference/go/v1'

for (const [index, key] of keys.entries()) {
  for (const path of ['/usage', '/models']) {
    try {
      const response = await fetch(base + path, {
        headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      })
      const text = await response.text()
      let summary
      try {
        const json = JSON.parse(text)
        summary = JSON.stringify(json).slice(0, 900)
      } catch {
        summary = text.slice(0, 400)
      }
      console.log(`key${index + 1} ${path} -> ${response.status} ${summary}`)
    } catch (error) {
      console.log(`key${index + 1} ${path} -> ERR ${error?.message}`)
    }
  }
}
