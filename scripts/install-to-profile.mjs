/**
 * dsh-plugin-manager 一键安装脚本（可在任意一台装好 dsh 的机器上运行）。
 *
 * 做的事：
 *   1) 把本包 junction 进目标 profile 的 node_modules（Loader 可解析）
 *   2) 幂等地把 insert 行写入 <DSH_HOME>/cordis.patch.yml（热挂载入口）
 *   3) 打印收尾步骤（重启 dsh web + 刷新页面）
 *
 * 用法：
 *   node scripts/install-to-profile.mjs                  # 默认 profile: web
 *   node scripts/install-to-profile.mjs --profile xxx    # 指定 profile
 *   设置 DSH_HOME 环境变量可指向自定义 .dsh 目录
 *
 * 前置：node >= 22；首次安装需先构建：pnpm install && pnpm build
 */

import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const profileArg = args.indexOf('--profile')
const profileName = profileArg >= 0 && args[profileArg + 1] ? args[profileArg + 1] : 'web'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkgDir = join(root, 'packages', 'dsh-plugin-manager')
const dshHome = (process.env.DSH_HOME ?? '').trim() !== '' ? process.env.DSH_HOME : join(homedir(), '.dsh')

const failures = []
const ok = (text) => console.log('  ✓ ' + text)
const fail = (text) => { console.error('  ✗ ' + text); failures.push(text) }

console.log('安装 @qlsf/dsh-plugin-manager → ' + dshHome + ' (profile: ' + profileName + ')')

// 1) 构建产物检查
const libIndex = join(pkgDir, 'lib', 'index.js')
const libClient = join(pkgDir, 'lib', 'client.js')
if (!existsSync(libIndex) || !existsSync(libClient)) {
  fail('缺少构建产物 lib/index.js 或 lib/client.js — 先在项目根执行: pnpm install && pnpm build')
} else {
  ok('构建产物就绪 (' + basename(libIndex) + ', ' + basename(libClient) + ')')
}

// 2) junction 进 profile node_modules
const linkPath = join(dshHome, 'profiles', profileName, 'node_modules', '@qlsf', 'dsh-plugin-manager')
let linked = false
try {
  const stat = lstatSync(linkPath)
  if (stat.isSymbolicLink() && realpathSync(linkPath) === pkgDir) {
    linked = true
    ok('profile 链接已存在，无需重建')
  } else {
    rmSync(linkPath, { recursive: true, force: true })
    mkdirSync(dirname(linkPath), { recursive: true })
    symlinkSync(pkgDir, linkPath, 'junction')
    linked = true
    ok('junction 已创建: ' + linkPath)
  }
} catch (error) {
  if (error && error.code === 'ENOENT' && !linked) {
    try {
      mkdirSync(dirname(linkPath), { recursive: true })
      symlinkSync(pkgDir, linkPath, 'junction')
      linked = true
      ok('junction 已创建: ' + linkPath)
    } catch (e2) {
      fail('创建 junction 失败: ' + String(e2))
    }
  } else if (!linked) {
    fail('创建 junction 失败: ' + String(error))
  }
}

// 3) 幂等写入 cordis.patch.yml
const patchPath = join(dshHome, 'cordis.patch.yml')
const INSERT_BLOCK = [
  '# dsh-plugin-manager installed (auto-added by install-to-profile.mjs)',
  '- insert:',
  '    - id: ui-plugin-manager',
  "      name: '@qlsf/dsh-plugin-manager'",
].join('\n')
try {
  let patch = existsSync(patchPath) ? readFileSync(patchPath, 'utf8') : ''
  if (patch.includes('ui-plugin-manager')) {
    ok('patch 里已有 ui-plugin-manager 行，跳过写入')
  } else {
    patch = (patch.trimEnd() + '\n\n' + INSERT_BLOCK).trimEnd() + '\n'
    writeFileSync(patchPath, patch)
    ok('insert 行已写入: ' + patchPath)
  }
} catch (error) {
  fail('写入 cordis.patch.yml 失败: ' + String(error))
}

// 4) 收尾提示
console.log('')
if (failures.length > 0) {
  console.error('安装未完成，请先处理上面的 ✗ 项。')
  process.exit(1)
}
console.log('安装完成。最后两步：')
console.log('  1) 重启 dsh web（宿主半边需要重新加载一次）')
console.log('  2) 刷新 Web GUI 页面 → 侧边栏出现「插件管理」')
