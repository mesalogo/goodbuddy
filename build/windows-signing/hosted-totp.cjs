'use strict'
const { createHmac } = require('node:crypto')

function base32(value) {
  const normalized = value.toUpperCase().replace(/=+$/, '')
  if (!/^[A-Z2-7]+$/.test(normalized)) throw new Error('Invalid TOTP seed encoding')
  let bits = 0, buffer = 0
  const bytes = []
  for (const char of normalized) {
    buffer = (buffer << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char)
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >>> bits) & 255)
      buffer &= (1 << bits) - 1
    }
  }
  if (!bytes.length || buffer !== 0) throw new Error('Invalid TOTP seed padding')
  return Buffer.from(bytes)
}

function parseUri(value) {
  let uri
  try { uri = new URL(value) } catch { throw new Error('Invalid TOTP URI') }
  if (uri.protocol !== 'otpauth:' || uri.hostname !== 'totp') throw new Error('Expected a TOTP activation URI')
  const p = uri.searchParams
  for (const name of ['secret', 'algorithm', 'digits', 'period']) {
    if (p.getAll(name).length !== 1) throw new Error('Activation URI must specify ' + name + ' exactly once')
  }
  const algorithm = p.get('algorithm').toLowerCase()
  const digits = Number(p.get('digits')), period = Number(p.get('period'))
  if (!['sha1', 'sha256', 'sha512'].includes(algorithm) || ![6, 8].includes(digits) || !Number.isSafeInteger(period) || period < 20 || period > 120) {
    throw new Error('Unsupported TOTP parameters')
  }
  return { key: base32(p.get('secret')), algorithm, digits, period }
}

function totp({ key, algorithm, digits, period }, seconds) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(seconds / period)))
  const digest = createHmac(algorithm, key).update(counter).digest()
  const offset = digest[digest.length - 1] & 15
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0')
}

module.exports = { base32, parseUri, totp }
if (require.main === module) {
  ;(async () => {
    const config = parseUri(process.env.CERTUM_OTP_URI || '')
    let now = Math.floor(Date.now() / 1000)
    const remaining = config.period - now % config.period
    if (remaining < 15) {
      await new Promise(resolve => setTimeout(resolve, (remaining + 1) * 1000))
      now = Math.floor(Date.now() / 1000)
    }
    process.stdout.write(totp(config, now))
    config.key.fill(0)
  })().catch(() => { process.stderr.write('TOTP configuration invalid or unsupported\n'); process.exitCode = 1 })
}
