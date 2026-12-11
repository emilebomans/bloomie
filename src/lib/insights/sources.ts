// The research behind each check, cited in one line on the card.
// Full references and thresholds: docs/insights-research.md.

export type SourceKey =
  | "watson2015"
  | "walsh2021"
  | "prather2015"
  | "windred2024"
  | "roenneberg2012"
  | "plews2013"
  | "javaloyes2019"
  | "buchheit2014"
  | "seiler2010"
  | "casado2023"
  | "casado2021"
  | "gabbett2016"
  | "impellizzeri2020"
  | "nielsen2014"
  | "foster1998"
  | "lauersen2014"
  | "blagrove2018"
  | "ivarsson2017"
  | "hamlin2019"
  | "milewski2014";

export type Source = { short: string; journal: string; title: string };

/** A PubMed search on the title: always resolves, unlike a DOI typed by hand. */
export const sourceUrl = (s: Source) => `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(s.title)}`;

export const SOURCES: Record<SourceKey, Source> = {
  watson2015: { short: "Watson et al., 2015", journal: "Sleep", title: "Recommended Amount of Sleep for a Healthy Adult joint consensus statement" },
  walsh2021: { short: "Walsh et al., 2021", journal: "Br J Sports Med", title: "Sleep and the athlete narrative review and 2021 expert consensus recommendations" },
  prather2015: { short: "Prather et al., 2015", journal: "Sleep", title: "Behaviorally Assessed Sleep and Susceptibility to the Common Cold" },
  windred2024: { short: "Windred et al., 2024", journal: "Sleep", title: "Sleep regularity is a stronger predictor of mortality risk than sleep duration" },
  roenneberg2012: { short: "Roenneberg et al., 2012", journal: "Current Biology", title: "Social jetlag and obesity" },
  plews2013: { short: "Plews et al., 2013", journal: "Sports Medicine", title: "Training adaptation and heart rate variability in elite endurance athletes" },
  javaloyes2019: { short: "Javaloyes et al., 2019", journal: "IJSPP", title: "Training Prescription Guided by Heart-Rate Variability in Cycling" },
  buchheit2014: { short: "Buchheit, 2014", journal: "Front Physiol", title: "Monitoring training status with HR measures: do all roads lead to Rome" },
  seiler2010: { short: "Seiler, 2010", journal: "IJSPP", title: "What is best practice for training intensity and duration distribution in endurance athletes" },
  casado2023: { short: "Casado et al., 2023", journal: "IJERPH", title: "Does Lactate-Guided Threshold Interval Training within a High-Volume Low-Intensity Approach" },
  casado2021: { short: "Casado et al., 2021", journal: "J Strength Cond Res", title: "World-Class Long-Distance Running Performances Are Best Predicted by Volume of Easy Runs" },
  gabbett2016: { short: "Gabbett, 2016", journal: "Br J Sports Med", title: "The training-injury prevention paradox" },
  impellizzeri2020: { short: "Impellizzeri et al., 2020", journal: "IJSPP", title: "Acute:Chronic Workload Ratio: Conceptual Issues and Fundamental Pitfalls" },
  nielsen2014: { short: "Nielsen et al., 2014", journal: "JOSPT", title: "Excessive progression in weekly running distance and risk of running-related injuries" },
  foster1998: { short: "Foster, 1998", journal: "Med Sci Sports Exerc", title: "Monitoring training in athletes with reference to overtraining syndrome" },
  lauersen2014: { short: "Lauersen et al., 2014", journal: "Br J Sports Med", title: "The effectiveness of exercise interventions to prevent sports injuries" },
  blagrove2018: { short: "Blagrove et al., 2018", journal: "Sports Medicine", title: "Effects of Strength Training on the Physiological Determinants of Middle- and Long-Distance Running Performance" },
  ivarsson2017: { short: "Ivarsson et al., 2017", journal: "Sports Medicine", title: "Psychosocial Factors and Sport Injuries: Meta-analyses for Prediction and Prevention" },
  hamlin2019: { short: "Hamlin et al., 2019", journal: "Front Physiol", title: "Monitoring Training Loads and Perceived Stress in Young Elite University Athletes" },
  milewski2014: { short: "Milewski et al., 2014", journal: "J Pediatr Orthop", title: "Chronic lack of sleep is associated with increased sports injuries in adolescent athletes" },
};
