/** Inspect the assembled ASAR and its unpacked files before an intranet installer can be uploaded. */
import { readFile, writeFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { readAsar } from 'app-builder-lib/out/asar/asar.js'
import { INTRANET_FORBIDDEN_HOST, intranetRemovedPackage } from '../../../packages/boot/app-boot/src/intranet-desktop.ts'

const EXECUTABLE_TEXT = /\.(?:[cm]?js|json|ya?ml|html|css)$/iu
const TEXT = /\.(?:[cm]?js|json|ya?ml|html|css|txt|md)$/iu

/**
 * Reject removed packages and forbidden hosts in the installed dsh runtime, including unpacked entries.
 * The scan reads the ASAR consumers install, including shell scripts and configuration.
 * License notices outside the dsh runtime are excluded from host-name checks.
 * @param {string} resourcesDir - Packaged application's resources directory.
 * @returns {Promise<{files: number, runtimeTextFiles: number, shellTextFiles: number}>} Nonempty scanned corpus counts.
 */
export async function verifyIntranetArtifact(resourcesDir) {
  const archive = await readAsar(join(resourcesDir, 'app.asar'))
  let files = 0
  let runtimeTextFiles = 0
  let shellTextFiles = 0
  const violations = []
  async function visit(node, parent) {
    for (const [name, entry] of Object.entries(node.files ?? {})) {
      const path = posix.join(parent, name)
      if (intranetRemovedPackage(path) !== undefined) violations.push(`removed package: ${path}`)
      if (entry.files !== undefined) {
        await visit(entry, path)
      } else {
        files++
        const runtime = path.startsWith('dsh/')
        if (!(runtime ? TEXT : EXECUTABLE_TEXT).test(path)) continue
        if (runtime) runtimeTextFiles++
        else shellTextFiles++
        if (entry.link !== undefined) {
          violations.push(`linked runtime text: ${path}`)
          continue
        }
        const bytes = entry.unpacked === true
          ? await readFile(join(resourcesDir, 'app.asar.unpacked', path))
          : await archive.readFile(join(...path.split('/')))
        if (INTRANET_FORBIDDEN_HOST.test(bytes.toString('utf8'))) violations.push(`forbidden host: ${path}`)
      }
    }
  }
  await visit(archive.header, '')
  if (files === 0 || runtimeTextFiles === 0) throw new Error('intranet artifact: missing installed runtime corpus')
  if (violations.length > 0) throw new Error(`intranet artifact: ${violations.join('\n')}`)
  const report = { files, runtimeTextFiles, shellTextFiles }
  await writeFile(join(resourcesDir, 'intranet-verification.json'), `${JSON.stringify(report, null, 2)}\n`)
  return report
}
