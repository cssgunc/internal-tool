// The message from an API error response ({ error: { message } }, TDD 3.2), or a fallback.
export async function errorMessage(
  response: { json(): Promise<unknown> },
  fallback = "Something went wrong. Please try again."
): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown } } | null;
    return typeof body?.error?.message === "string" ? body.error.message : fallback;
  } catch {
    return fallback;
  }
}
