// Strength sets from a .FIT file: written with Garmin's SDK the way a watch
// writes a gym session, then read back through Bloomie's parser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Encoder, Profile } from "@garmin/fitsdk";
import { parseFit } from "./fit.ts";

function strengthFile(): Uint8Array {
  const t = new Date("2026-12-10T07:00:00Z");
  const at = (s: number) => new Date(t.getTime() + s * 1000);
  const enc = new Encoder();
  enc.onMesg(Profile.MesgNum.FILE_ID, { type: "activity", manufacturer: "garmin", product: 0, serialNumber: 1, timeCreated: t });
  enc.onMesg(Profile.MesgNum.EXERCISE_TITLE, { messageIndex: 0, exerciseCategory: "squat", exerciseName: 2, wktStepName: "Goblet squat" });
  const sets = [
    { setType: "active", duration: 40, repetitions: 10, weight: 24, category: ["squat"], categorySubtype: [2] },
    { setType: "rest", duration: 90 },
    { setType: "active", duration: 38, repetitions: 10, weight: 24, category: ["squat"], categorySubtype: [2] },
    { setType: "active", duration: 30, repetitions: 8, category: ["pullUp"], categorySubtype: [0] },
  ];
  let s = 0;
  sets.forEach((x, i) => {
    enc.onMesg(Profile.MesgNum.SET, { ...x, messageIndex: i, startTime: at(s), timestamp: at(s + x.duration) });
    s += x.duration;
  });
  enc.onMesg(Profile.MesgNum.RECORD, { timestamp: at(0), heartRate: 100 });
  return enc.close();
}

test("strength sets are read from the file, named from its exercise titles", () => {
  const { sets } = parseFit(strengthFile());
  assert.equal(sets.length, 4);
  assert.deepEqual(
    sets.map((x) => [x.exercise, x.kind, x.reps, x.kg, x.category]),
    [
      ["Goblet squat", "active", 10, 24, "squat"],
      ["Rest", "rest", null, null, null],
      ["Goblet squat", "active", 10, 24, "squat"],
      ["Pull up", "active", 8, null, "pull_up"],
    ],
  );
  assert.equal(sets[0].seconds, 40);
});
