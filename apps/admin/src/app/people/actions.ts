'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { asUser } from '@cms/platform'
import { DomainError } from '@cms/domain'
import { authProvider, currentSession } from '../../lib/session.ts'
import { recentlyAuthenticated, type SiteAssignment } from '../../lib/people.ts'
import { isToolId, TOOL_ROLES, toolRole, type ToolId } from '../../lib/tool-roles.ts'

type Client = { query: <R extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: R[] }> }

/** Server actions accept anything a caller sends, so only known tool names survive. */
function grantedTools(value: unknown): ToolId[] {
  return Array.isArray(value) ? [...new Set(value.filter(isToolId))] : []
}

/** Grants or removes one tool role inside the same transaction as the rest of the save. */
async function setToolGrant(client: Client, personId: string, tool: ToolId, enabled: boolean): Promise<void> {
  const { rows } = await client.query<{ revision: string; granted: boolean }>(
    `SELECT u.revision,EXISTS(SELECT 1 FROM tool_grants g WHERE g.user_id=u.id AND g.tool=$2) AS granted
       FROM app_users u WHERE u.id=$1`,
    [personId, tool],
  )
  const current = rows[0]
  if (!current || current.granted === enabled) return
  await client.query('SELECT app.set_tool_grant($1,$2,$3,$4)', [personId, current.revision, tool, enabled])
}

/** Makes the person's tool roles exactly `tools`, changing only those that differ. */
async function setToolGrants(client: Client, personId: string, tools: ToolId[]): Promise<void> {
  for (const entry of TOOL_ROLES) await setToolGrant(client, personId, entry.tool, tools.includes(entry.tool))
}

export type PeopleResult = { ok: boolean; message: string; reauthenticate?: boolean }

async function manage(command: (userId: string) => Promise<void>, message: string): Promise<PeopleResult> {
  const session = await currentSession()
  if (!session?.principal.isSuperAdmin) return { ok: false, message: 'Only a super admin can manage people.' }
  if (authProvider().name !== 'local' && !recentlyAuthenticated(session.authenticatedAt)) {
    return {
      ok: false,
      reauthenticate: true,
      message: 'Please confirm your sign-in in another tab, then try again. Your changes will stay here.',
    }
  }
  try {
    await command(session.principal.userId)
    revalidatePath('/people')
    return { ok: true, message }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof DomainError
          ? error.message
          : 'The change could not be confirmed. Reload to check the current account before trying again.',
    }
  }
}

/** Add audited product access without promising an invitation or creating an
 * authentication identity. The person must still verify their normal sign-in. */
export async function addPerson(input: {
  email: string
  name: string
  memberships: SiteAssignment[]
  tools?: ToolId[]
}): Promise<PeopleResult> {
  const tools = grantedTools(input.tools)
  if (!input.memberships.length && tools.length) return addToolPerson(input, tools)
  return manage(async userId => {
    await asUser({ userId, requestId: randomUUID() }, async client => {
      const id = (
        await client.query<{ id: string }>('SELECT app.add_person($1,$2,$3) AS id', [
          input.email,
          input.name,
          JSON.stringify(input.memberships),
        ])
      ).rows[0]!.id
      if (tools.length) await setToolGrants(client, id, tools)
    })
  }, 'Person and site access added. No invitation email was sent. They can use the normal sign-in once email delivery is configured.')
}

/** A tool role with no site access. No invitation email is sent; they use the normal sign-in. */
function addToolPerson(input: { email: string; name: string }, tools: ToolId[]): Promise<PeopleResult> {
  const [first, ...rest] = tools as [ToolId, ...ToolId[]]
  const roles = tools.map(tool => toolRole(tool))
  return manage(
    async userId => {
      await asUser({ userId, requestId: randomUUID() }, async client => {
        const id = (
          await client.query<{ id: string }>('SELECT app.add_tool_person($1,$2,$3) AS id', [
            input.email,
            input.name,
            first,
          ])
        ).rows[0]?.id
        if (id && rest.length) await setToolGrants(client, id, tools)
      })
    },
    `${roles.map(role => role.role).join(' and ')} added. No invitation email was sent. ` +
      `They can sign in with their email address and will see only ${roles.map(role => role.label).join(' and ')}.`,
  )
}

export async function invitePerson(input: {
  email: string
  name: string
  memberships: SiteAssignment[]
  tools?: ToolId[]
}): Promise<PeopleResult> {
  const tools = grantedTools(input.tools)
  if (!input.memberships.length && tools.length) return addToolPerson(input, tools)
  return manage(async userId => {
    if (process.env['INVITATION_EMAIL_ENABLED'] === 'false')
      throw new DomainError('invalid_state', 'Team invitation emails are off for this pilot.')
    await asUser({ userId, requestId: randomUUID() }, async client => {
      const id = (
        await client.query<{ id: string }>('SELECT app.invite_user($1,$2,$3) AS id', [
          input.email,
          input.name,
          JSON.stringify(input.memberships),
        ])
      ).rows[0]!.id
      if (tools.length) await setToolGrants(client, id, tools)
    })
  }, 'Account and site access created. The invitation is queued for delivery.')
}

export async function updatePerson(input: {
  id: string
  revision: string
  name: string
  status: string
  memberships: SiteAssignment[]
  tools?: ToolId[]
}): Promise<PeopleResult> {
  return manage(async userId => {
    await asUser({ userId, requestId: randomUUID() }, async client => {
      await client.query('SELECT app.update_person($1,$2,$3,$4,$5)', [
        input.id,
        input.revision,
        input.name,
        input.status,
        JSON.stringify(input.memberships),
      ])
      if (input.tools !== undefined) await setToolGrants(client, input.id, grantedTools(input.tools))
    })
  }, 'Account access saved. The updated permissions apply on the next request.')
}

export async function resendInvitation(id: string, revision: string): Promise<PeopleResult> {
  return manage(async userId => {
    if (process.env['INVITATION_EMAIL_ENABLED'] === 'false')
      throw new DomainError('invalid_state', 'Team invitation emails are off for this pilot.')
    await asUser({ userId, requestId: randomUUID() }, client =>
      client.query('SELECT app.resend_invitation($1,$2)', [id, revision]),
    )
  }, 'A new invitation is queued for delivery.')
}
