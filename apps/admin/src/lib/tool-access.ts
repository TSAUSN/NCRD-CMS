import 'server-only'
import { canUseTool } from '@cms/domain'
import { asUser } from '@cms/platform'
import { currentSession } from './session.ts'
import type { ToolId } from './tool-roles.ts'

/** The signed-in person, when they may use this tool. The grant is re-checked in the database. */
export async function toolUser(tool: ToolId): Promise<{ email: string; isSuperAdmin: boolean } | null> {
  const session = await currentSession()
  if (!session || !canUseTool(session.principal, tool)) return null
  // The session can be up to a request old; the database decides whether this person still holds the grant.
  const allowed = await asUser(
    { userId: session.principal.userId },
    async client =>
      (await client.query<{ ok: boolean }>('SELECT app.can_use_tool($1) AS ok', [tool])).rows[0]?.ok === true,
  )
  return allowed ? { email: session.email, isSuperAdmin: session.principal.isSuperAdmin } : null
}
