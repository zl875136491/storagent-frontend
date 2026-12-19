import type { Application, UserProfile } from "../api/client"

export function isMyApplication(
  app: Pick<Application, "author">,
  user: Pick<UserProfile, "id" | "username"> | null | undefined,
): boolean {
  if (!user) return false
  if (user.id && app.author?.id === user.id) return true
  if (user.username && app.author?.username === user.username) return true
  return false
}
