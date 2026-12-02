# Roles and site assignments

This guide describes the CMS roles and account-management code, including the
November 18 Disaster Manager grant. Full hosted acceptance with each real role
remains a release check.

## Start with your role

Open **Help** in the CMS sidebar. **Guidance for** starts from your account's
role and offers the common tasks for that role. Search includes guide titles,
steps and common names such as “add users.” Choose **Everyone** to find another
role's instructions. Guidance choices never change permissions. A person's role
can differ between websites; **People & access** shows actual assignments.

| Role or scope | Usual work | Ask someone else for |
| --- | --- | --- |
| Super admin | People, whole-site assignments, new websites and work across sites | Google/Supabase infrastructure changes unless separately authorized |
| Admin | Assigned site's shared building blocks, appearance, settings and publication | Global account management, creating a website, domains/infrastructure |
| Site editor | Content and publication within assigned sites/pages | Native section/layout management, site-wide appearance and People management |
| Content creator | Drafts and submission for approval | Publication and account/site administration |
| Chapter contributor | Assigned chapter content; submit for approval | Shared national parts, other chapters and publication |
| Division team member | Assigned division's chapters and existing approval workflow | Other divisions and global account management |
| Comment-only reviewer | Existing comment-only review access | Content changes and publication |
| Disaster Manager | Editing and publishing the Current Disasters cards on salvationarmyusa.org | Everything else. With no site access, they see only **Current Disasters** |
| USN Theater Image Manager | Adding national hero slides on salvationarmyusa.org, saving them as unpublished drafts for preprod, and deleting unpublished slides created in the CMS | Publishing, published slides and everything else. With no site access, they see only **Theater Images** |
| National Newsroom Editor | Creating, editing, publishing and deleting the stories marked Display on National on salvationarmyusa.org | Other stories and everything else. With no site access, they see only **National Newsroom** |

Display names map to the existing permission identifiers: Super admin to
`super_admin`, Admin to `site_admin`, Site editor to `editor`, Content creator
to `contributor`. Disaster Manager is the `current_disasters` tool grant and
USN Theater Image Manager the `theater_images` tool grant and National Newsroom
Editor the `national_newsroom` tool grant, not site roles; a
Super admin ticks them under **Tools** in People & access. Assigned pages and divisions describe scope, not a new
whole-site role. Native content editors use the offered field controls; the
older RoleViews proposal in [roles-draft.md](roles-draft.md) is not an authority
to expose additional controls. Imported-site interfaces retain their existing
controls. Database commands and publication checks remain authoritative.

## How the CMS fits together

1. A **person** signs in through the configured provider and receives explicit
   CMS site/page/division assignments.
2. A **site** contains its own pages, media, stories/lists, menu, appearance and
   settings. One CMS can manage several websites.
3. **Save draft** stores private content. Preview can show saved changes that
   visitors cannot see yet. A contributor submits a review request.
4. An authorized publisher reviews the selected changes and shared dependencies
   in **Publish**, then confirms. Visitors see published projections through a
   working website address. Code deployment does not publish content drafts.

Google Cloud and Supabase project membership are infrastructure access, separate
from a CMS role. Microsoft sign-in likewise proves identity without granting a
site assignment. Neither selecting a Help role nor knowing a site's address
changes the account's permissions.

## Common tasks by role

- **Super admin:** [add a person or change their site access](adding-a-person.md),
  [create a website](../site-setup/create-a-site.md), review first publication.
- **Admin:** [shared site look](../site-setup/site-look.md),
  [header/menu/footer](../site-setup/header-menu-footer.md),
  [tags](../editing/story-tags.md), [publishing](../publishing/review-changes.md).
- **Site editor / Content creator:** [find and edit a page](../editing/pages.md),
  [stories](../editing/stories.md), [publish or submit](../publishing/publish-a-page.md).
- **Chapter/division team:** [chapter setup and destinations](../site-setup/chapter-destinations.md).
- **Hosting operator:** [domain checks](../hosting/domains.md),
  [deployment](../upgrades/ship-an-update.md), [backup/recovery](../upgrades/backup-recovery.md).

## Current Disasters

A Super admin can grant **Disaster Manager** in **People & access → Tools**.
A tool-only account opens **Current Disasters** after sign-in. A person with
other CMS assignments also sees their usual site navigation.

The tool loads the current Zesty version of the national page’s disaster cards.
Supported cards can be added, reordered, hidden or edited. Other page blocks
are preserved. **Push** publishes the changed cards directly in Zesty. The
server asks for a fresh sign-in after the 90-minute window. If the page changed
in Zesty since it was opened, the tool reports a version conflict. The previous
published version can be recovered in Zesty’s version history.
[Operations setup](../../operations.md) ·
[Maintainer map](../maintainers/where-things-live.md).

## Narrow access and missing access

Whole-site membership covers every page. Chapter/division assignments remain
separate and survive saving whole-site account fields. An assigned-page editor
can load photos referenced by the page and its history; this does not open the
site-wide Media library or unrelated photos. Removing the assignment removes
that photo access. Deactivation stops all CMS access on the next request while
keeping content and history. An existing Super admin stays global until the
responsible platform administrator changes that role.

If a site is missing, check the signed-in email and **People & access → Your
access**. Ask a Super admin to inspect the exact assignment and account status.
For paused chapter access, also check update mode and archived page/site state.
Do not create a duplicate account or grant every website to fix one missing scope.
