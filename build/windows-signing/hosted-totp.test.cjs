'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { base32, parseUri, totp } = require('./hosted-totp.cjs')
const vectors = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826']
]
test('RFC 6238 Appendix B: all 18 SHA1/SHA256/SHA512 vectors', () => {
  const keys = ['12345678901234567890','12345678901234567890123456789012','1234567890123456789012345678901234567890123456789012345678901234']
  for (const [seconds, ...expected] of vectors) {
    for (const [i, algorithm] of ['sha1','sha256','sha512'].entries()) {
      assert.equal(totp({ key: Buffer.from(keys[i]), algorithm, digits: 8, period: 30 }, seconds), expected[i])
    }
  }
})
test('valid base32 and six-digit URI', () => {
  assert.equal(base32('MZXW6===').toString(), 'foo')
  const cfg = parseUri('otpauth://totp/Test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=SHA1&digits=6&period=30')
  assert.equal(totp(cfg,59),'287082')
})
test('reject ambiguous, missing and invalid parameters', () => {
  const uri = 'otpauth://totp/Test?secret=MZXW6&algorithm=SHA256&digits=6&period=30'
  for (const bad of [uri+'&secret=MZXW6', uri.replace('&algorithm=SHA256',''), uri.replace('digits=6','digits=9'), uri.replace('period=30','period=0'), uri.replace('MZXW6','INVALID0'), 'https://example.com']) {
    assert.throws(() => parseUri(bad))
  }
})
