// After each tool call, looks for PNG files that call has just written and adds them to the transcript as pictures.
// Only new files count (written in the last two minutes), so listing or reading old images adds nothing.
const shots = new Map() // row id -> { name, path, png, width, height }
const seen = new Set() // "path|time" already shown
let count = 0

const PATHS = [
  /[A-Za-z]:[\\/][^"'`<>|*?\r\n:]+?\.png/gi, // C:\some folder\a.png, spaces allowed
  /(?:\.{0,2}\/|~\/)?[^\s"'`<>|*?:()[\]{},]+\.png/gi, // renders/a.png, /tmp/a.png
]

export function pathsIn(text) {
  const found = new Set()
  for (const pattern of PATHS) for (const hit of text.match(pattern) ?? []) found.add(hit)
  return [...found].slice(0, 40)
}

/** Every piece of text inside a tool's input or result, one per line. */
export function textIn(value, depth = 0) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object' || depth > 6) return ''
  return Object.values(value).map((v) => textIn(v, depth + 1)).join('\n')
}

/** The picture's size in character cells: a cell is about twice as tall as it is wide. */
export function cells(width, height, room) {
  let columns = Math.min(72, Math.max(20, room))
  let rows = Math.round((columns * height) / width / 2)
  if (rows > 24) {
    columns = Math.max(4, Math.round((columns * 24) / rows))
    rows = 24
  }
  return { columns, rows: Math.max(1, rows) }
}

export function register(on) {
  on('tool.call', async ($, e, next) => {
    const out = await next(e)
    const { tool, ...input } = e
    if (tool === 'Read' || tool === 'Glob' || tool === 'Grep') return out
    const paths = pathsIn(textIn([input.command, input.file_path, input.path, out?.result]).slice(0, 200000))
    if (!paths.length) return out
    try {
      const run = await $.process.run(['node', $.plugin.root + '/pictures.mjs', ...paths], { timeoutMs: 15000 })
      if (run.exitCode !== 0) return out
      for (const shot of JSON.parse(run.stdout)) {
        const key = shot.path + '|' + shot.at
        if (seen.has(key)) continue
        seen.add(key)
        const id = 'picture-' + ++count
        shots.set(id, shot)
        await $.ui.place({ id })
      }
    } catch {
      // A picture is an extra: never let it get in the way of the work.
    }
    return out
  })

  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    const shot = e.props.plugin === $.plugin.name ? shots.get(e.props.id) : undefined
    if (!shot) return next(e)
    const { Box, Text, Image } = $.ui.resolve(e)
    const size = cells(shot.width, shot.height, (e.viewport?.columns ?? 80) - 6)
    return Box({
      flexDirection: 'column',
      marginLeft: 2,
      children: [
        Image({ key: e.props.id, source: { png: shot.png }, ...size, alt: 'Picture: ' + shot.path }),
        Text({ dimColor: true, children: [shot.name + '  ' + shot.width + ' x ' + shot.height] }),
      ],
    })
  })
}
