// The words for hiding and unhiding a trip on /hide. Not meant to be secure —
// just to keep a trip out of sight of the other login. Override in Vercel with
// TRAVEL_HIDE_WORD / TRAVEL_UNHIDE_WORD if you'd rather not change the code.
export const HIDE_WORD = process.env.TRAVEL_HIDE_WORD || "pineapple";
export const UNHIDE_WORD = process.env.TRAVEL_UNHIDE_WORD || "mango";

/** Case and surrounding spaces don't matter. */
export const sameWord = (typed: unknown, word: string) =>
  typeof typed === "string" && typed.trim().toLowerCase() === word.trim().toLowerCase();
