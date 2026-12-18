export function formatErrorMessage(error: unknown): string {
  if (Array.isArray(error)) {
    const messages = error
      .map((item) => formatErrorMessage(item))
      .filter((msg) => msg.length > 0 && msg !== 'An unknown error occurred');
    return messages.length > 0 ? messages.join('; ') : 'An unknown error occurred';
  }

  if (error && typeof error === 'object' && 'message' in error && (error as { message?: unknown }).message) {
    return String((error as { message: unknown }).message);
  }

  if (typeof error === 'string' && error.trim().length > 0) {
    return error;
  }

  if (error != null) {
    const str = String(error);
    if (str.trim().length > 0) {
      return str;
    }
  }

  return 'An unknown error occurred';
}
