import { beforeEach, expect, it, vi } from 'vitest'

const stubs = vi.hoisted(() => ({ user: vi.fn(), save: vi.fn(), remove: vi.fn(), publish: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('../../../lib/national-newsroom-access.ts', () => ({ newsroomUser: stubs.user }))
vi.mock('../../../lib/zesty-stories.ts', () => ({
  saveStory: stubs.save,
  deleteStory: stubs.remove,
  publishStory: stubs.publish,
}))
const { deleteNationalStory, saveNationalStory } = await import('./actions.ts')
const { blankStory } = await import('../../../lib/national-stories.ts')

const STORY = '7-aaaaaaaaaa-bbbbbb'
const fields = { ...blankStory('2026-12-01'), title: 'Sample story (sample)', image: '3-1664456d-rssqmd' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('ZESTY_INSTANCE_ZUID', '8-abc123-def456')
  vi.stubEnv('ZESTY_API_TOKEN', 'sample-token')
  stubs.user.mockResolvedValue({ email: 'newsroom@example.test', isSuperAdmin: false })
  stubs.save.mockResolvedValue({ zuid: STORY, version: 4, path: '/stories/sample-story-sample/' })
  stubs.remove.mockResolvedValue({ title: 'Sample story (sample)' })
})

it('deletes only after the person typed DELETE exactly', async () => {
  expect(await deleteNationalStory({ zuid: STORY, confirm: 'delete' })).toMatchObject({ ok: false })
  expect(stubs.remove).not.toHaveBeenCalled()
  expect(await deleteNationalStory({ zuid: STORY, confirm: 'DELETE' })).toMatchObject({ ok: true })
  expect(stubs.remove).toHaveBeenCalledOnce()
})

it('saves Bootstrap layouts, images and YouTube videos as written', async () => {
  const body =
    '<div class="row"><div class="col-md-6"><p>Left</p></div><div class="col-md-6"><p><img src="https://8hxvw8tw.media.zestyio.com/a.jpg" alt="A volunteer" class="img-fluid rounded"></p></div></div>' +
    '<div class="ratio ratio-16x9 mb-4"><iframe src="https://www.youtube.com/embed/gavg43OQ5wo" title="Story" allowfullscreen="true"></iframe></div>'
  expect(await saveNationalStory({ zuid: STORY, version: 3, fields, body })).toMatchObject({ ok: true })
  expect(stubs.save.mock.calls[0]![1].body).toBe(body)
})

it('refuses unsafe markup from either view, whatever the browser sent', async () => {
  for (const body of [
    '<p>Hi <img src=x onerror=alert(1)></p>',
    '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>',
    '<p><a href="javascript:alert(1)">x</a></p>',
  ])
    expect(await saveNationalStory({ zuid: STORY, version: 3, fields, body })).toMatchObject({
      ok: false,
      problems: [{ field: 'body' }],
    })
  expect(stubs.save).not.toHaveBeenCalled()
})

it('refuses an HTML body with scripts, and anyone without the role', async () => {
  expect(await saveNationalStory({ zuid: STORY, version: 3, fields, body: '<script>x</script>' })).toMatchObject({
    ok: false,
    problems: [{ field: 'body' }],
  })
  stubs.user.mockResolvedValue(null)
  expect(await deleteNationalStory({ zuid: STORY, confirm: 'DELETE' })).toMatchObject({ ok: false })
  expect(stubs.save).not.toHaveBeenCalled()
  expect(stubs.remove).not.toHaveBeenCalled()
})
