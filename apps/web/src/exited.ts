/**
 * People who left (their exit reached, `exited` from the API) leave lists and pickers by default: `showExited`
 * brings them back, and whoever is chosen (`keep`) stays, so a picker never loses the person it shows.
 */
export function withoutExited<T extends { exited?: boolean }>(people: readonly T[], showExited: boolean, keep?: (p: T) => boolean): T[] {
  return showExited ? [...people] : people.filter((p) => !p.exited || (keep ? keep(p) : false));
}

/** How many of `people` left, for the switch that shows them ("Show people who left (3)"). */
export function exitedCount(people: readonly { exited?: boolean }[]): number {
  return people.filter((p) => p.exited).length;
}
