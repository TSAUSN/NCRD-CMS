import { afterAll, beforeAll, expect, it } from 'vitest'
import { TestDatabase, expectSqlState } from './harness.ts'
import { seedScenario, type Scenario } from './fixtures.ts'

// National Newsroom Editors (migration 0215): a third tool grant, managed and
// checked like the others and independent of them.
let db: TestDatabase
let s: Scenario
beforeAll(async () => {
  db = await TestDatabase.create('national_newsroom_editors')
  s = await seedScenario(db)
})
afterAll(async () => {
  await db?.close()
})

const canUse = async (id: string, tool: string) =>
  (await db.asUser(id, c => c.query<{ ok: boolean }>('SELECT app.can_use_tool($1) AS ok', [tool]))).rows[0]!.ok

it('adds a person whose only access is National Newsroom, who may sign in and use only that tool', async () => {
  const id = await db.asUser(
    s.superAdmin,
    async c =>
      (
        await c.query<{ id: string }>('SELECT app.add_tool_person($1,$2,$3) AS id', [
          'newsroom@example.test',
          'Newsroom editor (sample)',
          'national_newsroom',
        ])
      ).rows[0]!.id,
  )
  expect(
    (await db.asUser(null, c => c.query('SELECT app.is_invited_email($1) AS ok', ['newsroom@example.test']))).rows[0],
  ).toEqual({ ok: true })
  expect(await canUse(id, 'national_newsroom')).toBe(true)
  expect(await canUse(id, 'theater_images')).toBe(false)
  expect(await canUse(id, 'current_disasters')).toBe(false)
})

it('lets only super admins grant it, through the command', async () => {
  const revision = async (id: string) =>
    (await db.as('owner', c => c.query<{ revision: string }>('SELECT revision FROM app_users WHERE id=$1', [id])))
      .rows[0]!.revision
  await db.asUser(s.superAdmin, async c =>
    c.query("SELECT app.set_tool_grant($1,$2,'national_newsroom',true)", [s.editorA, await revision(s.editorA)]),
  )
  expect(await canUse(s.editorA, 'national_newsroom')).toBe(true)
  await expectSqlState(
    db.asUser(s.editorB, async c =>
      c.query("SELECT app.set_tool_grant($1,$2,'national_newsroom',true)", [s.editorB, await revision(s.editorB)]),
    ),
    'CMS02',
  )
  await expectSqlState(
    db.asUser(s.superAdmin, c =>
      c.query("INSERT INTO tool_grants(user_id,tool) VALUES($1,'national_newsroom')", [s.editorB]),
    ),
    '42501',
  )
})
