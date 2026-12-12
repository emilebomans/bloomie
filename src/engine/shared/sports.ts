// Garmin sport keys grouped into the families the app colours and totals by.

export type SportFamily = "run" | "bike" | "swim" | "strength" | "row" | "other";

const FAMILY: [SportFamily, RegExp][] = [
  ["run", /running|run$|trail|track/],
  ["bike", /cycling|biking|ride|bike|cyclocross/],
  ["swim", /swim/],
  ["strength", /strength|hiit|yoga|pilates|fitness_equipment|training/],
  ["row", /rowing/],
];

export function sportFamily(sport: string): SportFamily {
  for (const [fam, re] of FAMILY) if (re.test(sport)) return fam;
  return "other";
}

export const FAMILY_LABEL: Record<SportFamily, string> = {
  run: "Run",
  bike: "Bike",
  swim: "Swim",
  strength: "Strength",
  row: "Row",
  other: "Other",
};

export function sportLabel(sport: string): string {
  const pretty = sport.replace(/_/g, " ");
  return pretty.charAt(0).toUpperCase() + pretty.slice(1);
}
