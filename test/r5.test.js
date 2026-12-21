const test = require('node:test')
const assert = require('node:assert/strict')
const { compress, compressWithDiff } = require('..')

test('coding preserves protected terms through dictionary, diff and repeated compression', () => {
  let seed = 0x5ac793de
  const parts = ['「','」','よろしくお願いします。','してください。','できますか？','です。','\n','`お願いします`','確認','  ','ありがとうございます。','API','https://example.org/','お願いします','。','ません']
  const options = { preset: 'coding', protectWords: ['確認'], customDict: [['API','A'], ['確認','X']] }
  for (const level of ['light', 'balanced', 'max']) {
    for (let i = 0; i < 1000; i++) {
      const input = '確認 API ' + Array.from({ length: 12 }, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return parts[seed >>> 28]
      }).join('')
      const result = compress(input, level, options)
      assert.ok(result.startsWith('確認 A '), result)
      assert.equal(compressWithDiff(input, level, options).text, result)
      assert.equal(compress(result, level, options), result)
    }
  }
})

test('large greetings and deeply nested quotes reach a fixed point', () => {
  for (const input of ['よろしくお願いいたします。'.repeat(44000), '「'.repeat(100000) + 'です。' + '」'.repeat(100000)]) {
    const result = compress(input)
    assert.equal(compress(result), result)
    if (input.startsWith('「')) assert.equal(result, input)
  }
})
