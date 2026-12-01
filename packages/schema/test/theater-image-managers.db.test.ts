import { afterAll, beforeAll, expect, it } from 'vitest'
import { TestDatabase, expectSqlState } from './harness.ts'
import { seedScenario, type Scenario } from './fixtures.ts'

// USN Theater Image Managers (migration 0214): a second tool grant, managed and
// checked exactly like the Disaster Manager grant, and independent of it.
let db: TestDatabase
let s: Scenario
beforeAll(async () => {
  db = await TestDatabase.create('theater_image_managers')
  s = await seedScenario(db)
})
afterAll(async () => {
  await db?.close()
})

const revision = async (id: string) =>
  (await db.as('owner', c => c.query<{ revision: string }>('SELECT revision FROM app_users WHERE id=$1', [id])))
    .rows[0]!.revision
const canUse = async (id: string, tool: string) =>
  (await db.asUser(id, c => c.query<{ ok: boolean }>('SELECT app.can_use_tool($1) AS ok', [tool]))).rows[0]!.ok

it('adds a person whose only access is Theater Images, who may sign in and use only that tool', async () => {
  const id = await db.asUser(
    s.superAdmin,
    async c =>
      (
        await c.query<{ id: string }>('SELECT app.add_tool_person($1,$2,$3) AS id', [
          'theater@example.test',
          'Theater image manager (sample)',
          'theater_images',
        ])
      ).rows[0]!.id,
  )
  expect(
    (await db.asUser(null, c => c.query('SELECT app.is_invited_email($1) AS ok', ['theater@example.test']))).rows[0],
  ).toEqual({ ok: true })
  expect(await canUse(id, 'theater_images')).toBe(true)
  expect(await canUse(id, 'current_disasters')).toBe(false)
  expect((await db.asUser(id, c => c.query('SELECT app.current_tools() AS tools'))).rows[0]).toEqual({
    tools: ['theater_images'],
  })
  expect((await db.asUser(id, c => c.query('SELECT app.is_super_admin() AS ok'))).rows[0]).toEqual({ ok: false })
})

it('grants both tools to one person independently, guarded by revision and super admin', async () => {
  let current = await revision(s.editorA)
  for (const tool of ['current_disasters', 'theater_images']) {
    current = (
      await db.asUser(s.superAdmin, c =>
        c.query<{ r: string }>('SELECT app.set_tool_grant($1,$2,$3,true) AS r', [s.editorA, current, tool]),
      )
    ).rows[0]!.r
  }
  expect((await db.asUser(s.editorA, c => c.query('SELECT app.current_tools() AS tools'))).rows[0]).toEqual({
    tools: ['current_disasters', 'theater_images'],
  })
  await db.asUser(s.superAdmin, c =>
    c.query("SELECT app.set_tool_grant($1,$2,'theater_images',false)", [s.editorA, current]),
  )
  expect(await canUse(s.editorA, 'theater_images')).toBe(false)
  expect(await canUse(s.editorA, 'current_disasters')).toBe(true)
  await expectSqlState(
    db.asUser(s.editorB, async c =>
      c.query("SELECT app.set_tool_grant($1,$2,'theater_images',true)", [s.editorB, await revision(s.editorB)]),
    ),
    'CMS02',
  )
  await expectSqlState(
    db.asUser(s.superAdmin, async c =>
      c.query("SELECT app.set_tool_grant($1,$2,'other_tool',true)", [s.editorB, await revision(s.editorB)]),
    ),
    'CMS04',
  )
  await expectSqlState(
    db.asUser(s.superAdmin, c =>
      c.query("INSERT INTO tool_grants(user_id,tool) VALUES($1,'theater_images')", [s.editorB]),
    ),
    '42501',
  )
})
