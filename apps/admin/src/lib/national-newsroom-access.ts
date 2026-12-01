import 'server-only'
import { toolUser } from './tool-access.ts'

/** The signed-in person, when they may use National Newsroom. */
export function newsroomUser() {
  return toolUser('national_newsroom')
}
