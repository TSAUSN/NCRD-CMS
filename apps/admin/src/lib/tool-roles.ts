// The tool roles a Super admin can grant in People & access. Each is a
// tool_grants value (migrations 0213, 0214 and 0215), not a site role. The database
// re-checks every grant with app.can_use_tool.

export type ToolId = 'current_disasters' | 'theater_images' | 'national_newsroom'

export type ToolRole = {
  tool: ToolId
  /** The role name people see in People & access. */
  role: string
  /** The sidebar tab and page title. */
  label: string
  href: string
  description: string
}

export const TOOL_ROLES: readonly ToolRole[] = [
  {
    tool: 'current_disasters',
    role: 'Disaster Manager',
    label: 'Current Disasters',
    href: '/tools/current-disasters',
    description: 'Edits and publishes the Current Disasters cards on salvationarmyusa.org.',
  },
  {
    tool: 'theater_images',
    role: 'USN Theater Image Manager',
    label: 'Theater Images',
    href: '/tools/theater-images',
    description:
      'Adds national hero slides on salvationarmyusa.org as drafts for the preprod site, and deletes its own unpublished ones. Cannot publish.',
  },
  {
    tool: 'national_newsroom',
    role: 'National Newsroom Editor',
    label: 'National Newsroom',
    href: '/tools/national-newsroom',
    description: 'Creates, edits, publishes and deletes the national stories on salvationarmyusa.org.',
  },
]

export function isToolId(value: unknown): value is ToolId {
  return TOOL_ROLES.some(entry => entry.tool === value)
}

export function toolRole(tool: ToolId): ToolRole {
  return TOOL_ROLES.find(entry => entry.tool === tool)!
}

/** Where a person whose only access is tools lands from Home. */
export function firstToolHref(tools: ReadonlySet<string> | undefined): string | null {
  return TOOL_ROLES.find(entry => tools?.has(entry.tool))?.href ?? null
}
