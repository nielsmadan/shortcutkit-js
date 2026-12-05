export function rethrowAsync(error: unknown): void {
  queueMicrotask(() => {
    throw error;
  });
}

export function callSafely(callback: (() => void) | undefined): void {
  try {
    callback?.();
  } catch (error) {
    rethrowAsync(error);
  }
}
