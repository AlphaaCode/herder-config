import { expect, test } from 'claude-code/testing'
import { cells, pathsIn } from '../hooks/register.js'

const shot = { path: 'E:\\disk d\\renders\\lamp.png', name: 'lamp.png', at: 1, width: 1920, height: 1080, png: 'iVBORw0KGgo=' }
const site = (id: string) => ({
  plugin: 'alpha-inline-images', component: 'Placed', requestId: id, surface: 'terminal',
  viewport: { columns: 100, rows: 40 }, props: { id, plugin: 'alpha-inline-images' },
}) as const

test('finds Windows paths with spaces and relative paths', () => {
  expect(pathsIn('saved E:\\disk d\\a b\\lamp.png\nrenders/x.png done')).toContain('E:\\disk d\\a b\\lamp.png')
  expect(pathsIn('saved to renders/x.png, ok')).toEqual(['renders/x.png'])
  expect(pathsIn('no pictures here')).toHaveLength(0)
})

test('keeps the shape of wide and tall pictures', () => {
  expect(cells(1920, 1080, 94)).toEqual({ columns: 72, rows: 20 })
  expect(cells(1000, 2000, 94).rows).toBe(24)
})

test('a new PNG becomes one picture in the transcript', async ($, on) => {
  const placed: string[] = []
  on('tool.call', () => ({ result: { stdout: 'wrote renders/lamp.png', stderr: '' } }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify([shot]), stderr: '' } }))
  on('ui.place', ($, e) => { placed.push(e.id); return { value: { isPlaced: true, requestId: e.id } } })
  const out = await $.tool.call({ tool: 'Bash', command: 'python render.py' })
  expect(out).toEqual({ result: { stdout: 'wrote renders/lamp.png', stderr: '' } })
  await $.tool.call({ tool: 'Bash', command: 'python render.py' })
  expect(placed).toHaveLength(1)
  const ui = await $.ui.mount(site(placed[0]))
  const picture = await ui.find({ type: 'Image' })
  expect(picture.props.source).toEqual({ png: shot.png })
  expect(await ui.find({ type: 'Text', text: 'lamp.png  1920 x 1080' })).toBeDefined()
})

test('a failing helper never breaks the tool call', async ($, on) => {
  on('tool.call', () => ({ result: 'wrote a.png' }))
  on('process.run', () => ({ deny: 'no node' }))
  expect(await $.tool.call({ tool: 'Bash', command: 'x' })).toEqual({ result: 'wrote a.png' })
})
