import type { Message, PermissionResolvable, PermissionsBitField } from "@fluxerjs/core";

import type { CommandDeniedReason } from "./types.js";

function memberHasPermissions(
  permissions: PermissionsBitField | null | undefined,
  required: PermissionResolvable[],
): boolean {
  if (!permissions) {
    return false;
  }
  return permissions.has(required as PermissionResolvable);
}

/**
 * Checks guild, user, and bot permissions safely without throwing on missing or uncached members.
 *
 * @param message - Triggering Fluxer message.
 * @param userPermissions - Permissions required on the invoking guild member.
 * @param botPermissions - Permissions required on the bot's own guild member.
 * @returns `null` if permitted, or the {@link CommandDeniedReason} (`"user-permissions"` or `"bot-permissions"`).
 */
export async function checkCommandPermissions(
  message: Message,
  userPermissions: PermissionResolvable[] | undefined,
  botPermissions: PermissionResolvable[] | undefined,
): Promise<CommandDeniedReason | null> {
  const guild = message.guild;
  if (!guild) {
    if (userPermissions?.length) {
      return "user-permissions";
    }
    if (botPermissions?.length) {
      return "bot-permissions";
    }
    return null;
  }

  if (userPermissions?.length) {
    const member = await Promise.resolve()
      .then(() => guild.members.resolve(message.author.id))
      .catch(() => null);
    if (!member || !memberHasPermissions(member.permissions, userPermissions)) {
      return "user-permissions";
    }
  }

  if (botPermissions?.length) {
    const me =
      guild.members.me ??
      (await Promise.resolve()
        .then(() => guild.members.fetchMe())
        .catch(() => null));
    if (!me || !memberHasPermissions(me.permissions, botPermissions)) {
      return "bot-permissions";
    }
  }

  return null;
}
