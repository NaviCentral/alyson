import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const { version, productName } = JSON.parse(readFileSync('package.json', 'utf8'))
const release = join('release', version)

const executables = {
  darwin: join(
    release,
    `mac-${process.arch}`,
    `${productName}.app`,
    'Contents',
    'MacOS',
    productName
  ),
  win32: join(release, 'win-unpacked', `${productName}.exe`)
}

const executable = executables[process.platform]
if (!executable || !existsSync(executable)) {
  console.error(`No packaged app found for ${process.platform}. Run "npm run dist" first.`)
  process.exit(1)
}

const { status, error } = spawnSync(executable, ['--self-test', ...process.argv.slice(2)], {
  stdio: 'inherit'
})
if (error) throw error
process.exit(status ?? 1)
