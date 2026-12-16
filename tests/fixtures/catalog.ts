import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'

const [provider, ...args] = process.argv.slice(2)
const output = (value: unknown) => console.log(JSON.stringify(value))
if (provider === 'agy') {
  assert.deepEqual(args, ['models'])
  console.log('Checking models…')
  console.log('lunar-high\tLunar (High)')
  console.log('lunar-high\tDuplicate')
} else {
  for await (const line of createInterface({ input: process.stdin })) {
    const frame = JSON.parse(line)
    if (provider === 'codex') {
      if (frame.method === 'initialize') output({ id: frame.id, result: {} })
      else if (frame.method === 'initialized') continue
      else {
        assert.equal(frame.method, 'model/list')
        assert.equal(frame.params.includeHidden, false)
        output({
          id: frame.id,
          result: {
            data: [
              { model: 'spruce-1', displayName: 'Spruce One', description: 'Extra data' },
              { model: 'hidden', hidden: true },
              { model: 'invalid/value\n', displayName: 'x'.repeat(200) },
            ],
          },
        })
        break
      }
    } else {
      assert.ok(args.includes('--no-session-persistence'))
      assert.equal(frame.type, 'control_request')
      assert.equal(frame.request.subtype, 'initialize')
      output({
        type: 'control_response',
        response: {
          request_id: frame.request_id,
          response: {
            account: 'Extra data',
            models: [
              { value: 'default', resolvedModel: 'maple-2', displayName: 'Default' },
              { value: 'maple', resolvedModel: 'maple-2', displayName: 'Maple Two' },
              { value: 'maple-2', displayName: 'Duplicate' },
            ],
          },
        },
      })
      break
    }
  }
}
