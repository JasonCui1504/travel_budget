/** Writable contribution_changes columns, shared by the create and update routes. */
export const CONTRIBUTION_FIELDS = [
  { name: "person_id", type: "number", required: true },
  { name: "month", type: "month", required: true },
  { name: "amount", type: "number", required: true },
] as const;
