import { expect, it } from 'vitest'
import { isNewerVersion } from './semantic-version'

it('compares versions numerically and treats versions it cannot compare as not newer', () => {
  expect(isNewerVersion('1.12.0', '1.7.0')).toBe(true)
  expect(isNewerVersion('1.7.0', '1.7.0')).toBe(false)
  expect(isNewerVersion('1.7.0', '1.12.0')).toBe(false)
  expect(isNewerVersion('1.7.0', '1.7.0-rc.1')).toBe(true)
  expect(isNewerVersion('latest', '1.7.0')).toBe(false)
  expect(isNewerVersion('1.7.0', '')).toBe(false)
})
