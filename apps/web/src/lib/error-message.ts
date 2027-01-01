/**
 * The message of a caught error, or the fallback when something else was thrown. Checks the shape, not Error.isError: the browsers Next.js supports do not all have that function.
 */
export const errorMessage = (error: unknown, fallback: string): string =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string"
    ? error.message
    : fallback;
