/**
 * 把本包链接（junction）进运行中的 web profile 的 node_modules，
 * 使 ~/.dsh/cordis.patch.yml 里的 insert 行可被 Loader 解析。
 * 用法：node scripts/link-to-profile.mjs
 */

import { existsSync, lstatSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkgDir = join(root, 'packages', 'dsh-plugin-manager')
const dshHome = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const linkPath = join(dshHome, 'profiles', 'web', 'node_modules', '@qlsf', 'dsh-plugin-manager')

if (!existsSync(join(pkgDir, 'lib', 'index.js')) || !existsSync(join(pkgDir, 'lib', 'client.js'))) {
  console.error('请先构建：在项目根目录执行 pnpm build')
  process.exit(1)
}

let stat = null
try { stat = lstatSync(linkPath) } catch {}
if (stat !== null && stat.isSymbolicLink()) {
  if (realpathSync(linkPath) === pkgDir) {
    console.log('already linked:', linkPath)
    process.exit(0)
  }
}
mkdirSync(dirname(linkPath), { recursive: true })
try {
  symlinkSync(pkgDir, linkPath, 'junction')
} catch (error) {
  if (error && (error.code === 'EPERM' || error.code === 'EACCES' || error.code === 'ENOSYS')) {
    console.error('创建 junction 失败：', error.code, '— Windows 请确认目标目录可写（junction 不需要管理员权限）')
  }
  throw error
}
console.log('linked:', linkPath, '->', pkgDir)
console.log('下一步：在 ~/.dsh/cordis.patch.yml 末尾插入：')
console.log('  - insert:')
console.log("      - id: ui-plugin-manager")
console.log("        name: '@qlsf/dsh-plugin-manager'")
console.log('然后重启 dsh web（宿主半边需要重新加载；客户端页面刷新即可）。')
