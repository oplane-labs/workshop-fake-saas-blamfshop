import { $ } from 'bun'

let stopping = false
// Ctrl+C reaches every process in the group; outlive the children so the database is always stopped.
process.on('SIGINT', () => {
  stopping = true
})

const dbUp = () => fetch('http://127.0.0.1:8000').then(() => true, () => false)

try {
  await $`docker compose up -d`
  while (!stopping && !(await dbUp())) await Bun.sleep(200)
  if (!stopping) {
    // The database is in-memory, so every start needs the seed data again.
    await $`bun scripts/reset.ts`
    await Bun.spawn(['vite'], { stdio: ['inherit', 'inherit', 'inherit'] }).exited
  }
} finally {
  await $`docker compose down`
}
