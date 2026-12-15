/**
 * The message of a thrown value, for a user-facing sentence. DOMExceptions
 * (what the File System Access API throws) are not `instanceof Error` in every
 * environment, so the message is read structurally.
 */
export function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const { message } = error as { message: unknown };
    if (typeof message === 'string' && message) return message;
  }
  return 'unknown error';
}
