import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {version} from '../src/core.mjs'

const text = name => readFileSync(new URL('../'+name, import.meta.url), 'utf8')
const pkg = JSON.parse(text('package.json'))
const lock = JSON.parse(text('package-lock.json'))

test('应用、依赖锁文件和原生平台的版本号一致', () => {
  const [major, minor, patch] = version.split('.').map(Number)
  const code = major*10000 + minor*100 + patch
  for (const item of [pkg, lock, lock.packages['']]) assert.equal(item.version, version)
  const manifest = text('android/AndroidManifest.xml')
  assert.ok(manifest.includes('android:versionName="'+version+'"'))
  assert.ok(manifest.includes('android:versionCode="'+code+'"'))
  const plist = text('macos/Info.plist')
  assert.ok(plist.includes('<key>CFBundleShortVersionString</key><string>'+version+'</string>'))
  assert.ok(plist.includes('<key>CFBundleVersion</key><string>'+code+'</string>'))
  assert.ok(text('NOTICES.txt').split(/\r?\n/)[0].includes(version))
  assert.ok(text('android/build.ps1').includes('release-v'+version+'/'))
})

test('自有代码声明 MIT，保留预打包组件的完整版权和许可条件', () => {
  assert.equal(pkg.license, 'MIT')
  assert.equal(lock.packages[''].license, 'MIT')
  assert.equal(pkg.private, true)
  assert.match(text('LICENSE'), /MIT License[\s\S]+Copyright \(c\)[\s\S]+Permission is hereby granted[\s\S]+THE SOFTWARE IS PROVIDED/)
  const vendors = text('vendor/bundled-licenses.txt')
  for (const notice of ['Fair Oaks Labs', 'Jameson Little', 'Feross Aboukhadijeh, and other contributors',
    'Redistributions in binary form', 'THIS SOFTWARE IS PROVIDED']) assert.ok(vendors.includes(notice), notice)
})
