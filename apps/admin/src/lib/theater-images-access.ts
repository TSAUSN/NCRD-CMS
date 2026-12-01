import 'server-only'
import { toolUser } from './tool-access.ts'

/** The signed-in person, when they may use Theater Images. */
export function theaterImagesUser() {
  return toolUser('theater_images')
}
