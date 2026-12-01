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

it('sanitizes a rich text body on the server, whatever the browser sent', async () => {
  await saveNationalStory({
    zuid: STORY,
    version: 3,
    fields,
    body: '<p>Hi <script>alert(1)</script><img src=x onerror=alert(1)></p>',
    bodyMode: 'rich',
  })
  const sent = stubs.save.mock.calls[0]![1].body as string
  expect(sent).not.toMatch(/script|onerror|<img/)
  expect(sent).toContain('<p>Hi')
})

it('refuses an HTML body with scripts, and anyone without the role', async () => {
  expect(
    await saveNationalStory({ zuid: STORY, version: 3, fields, body: '<script>x</script>', bodyMode: 'html' }),
  ).toMatchObject({ ok: false, problems: [{ field: 'body' }] })
  stubs.user.mockResolvedValue(null)
  expect(await deleteNationalStory({ zuid: STORY, confirm: 'DELETE' })).toMatchObject({ ok: false })
  expect(stubs.save).not.toHaveBeenCalled()
  expect(stubs.remove).not.toHaveBeenCalled()
})
