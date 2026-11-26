import { spawn } from 'node:child_process'
import electron from 'electron'
import { createServer } from 'vite'

const server = await createServer()
await server.listen()
server.printUrls()
const desktop = spawn(electron, ['.', '--dev'], { stdio: 'inherit' })
desktop.once('exit', async code => {
  await server.close()
  process.exitCode = code ?? 0
})
process.on('SIGINT', () => desktop.kill())
