import { $ } from 'bun'

let stopping = false
// Ctrl+C reaches every process in the group; outlive the children so the database is always stopped.
process.on('SIGINT', () => {
  stopping = true
})

const up = (url: string) => fetch(url).then(() => true, () => false)
const ready = async () => (await up('http://127.0.0.1:8000')) && (await up('http://127.0.0.1:9000'))

try {
  await $`docker compose up -d`
  while (!stopping && !(await ready())) await Bun.sleep(200)
  if (!stopping) {
    // The database is in-memory, so every start needs the seed data again.
    await $`bun scripts/reset.ts`
    await Bun.spawn(['vite'], { stdio: ['inherit', 'inherit', 'inherit'] }).exited
  }
} finally {
  await $`docker compose down`
}
