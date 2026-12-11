// Research behind each gap check. Every insight card cites one of these.
export type Source = { key: string; short: string; claim: string; url: string };

export const SOURCES: Record<string, Source> = {
  walsh2021: {
    key: "walsh2021",
    short: "Walsh et al. 2021, BJSM consensus on sleep and the athlete",
    claim: "7 to 9 hours suits healthy adults, athletes likely need more; naps under 30 minutes.",
    url: "https://researchonline.ljmu.ac.uk/id/eprint/16297/",
  },
  prather2015: {
    key: "prather2015",
    short: "Prather et al. 2015, SLEEP",
    claim: "People sleeping under 6 hours were about 4 times as likely to catch a cold as those sleeping over 7.",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/4531403/",
  },
  ais2023: {
    key: "ais2023",
    short: "AIS HRV best-practice guideline 2023 (Bellenger et al.)",
    claim: "Judge HRV by its 7-day rolling average against your own 60-day normal range.",
    url: "https://www.ais.gov.au/__data/assets/pdf_file/0013/1130260/HRV-BPG_FINAL.pdf",
  },
  buchheit2014: {
    key: "buchheit2014",
    short: "Buchheit 2014, Frontiers in Physiology",
    claim: "HRV down with resting HR up, outside a taper, points to accumulated fatigue.",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3936188",
  },
  stoggl2015: {
    key: "stoggl2015",
    short: "Stöggl & Sperlich 2015, Frontiers in Physiology",
    claim: "Well-trained endurance athletes do about 75 to 80% of their training below the first threshold.",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4621419/",
  },
  nielsen2014: {
    key: "nielsen2014",
    short: "Nielsen et al. 2014, JOSPT (874 novice runners)",
    claim: "Raising weekly distance by over 30% went with more distance-related injuries (HR 1.59, not statistically significant); the authors suggest staying under 30%.",
    url: "https://vbn.aau.dk/da/publications/excessive-progression-in-weekly-running-distance-and-risk-of-runn",
  },
  raysmith2016: {
    key: "raysmith2016",
    short: "Raysmith & Drew 2016, J Sci Med Sport (5-year track and field cohort)",
    claim: "Athletes who completed over 80% of planned training weeks were about 7 times as likely to reach their goal.",
    url: "https://sponet.de/sponet/Record/4040329?lng=en",
  },
  blagrove2018: {
    key: "blagrove2018",
    short: "Blagrove et al. 2018, Sports Medicine (24 studies)",
    claim: "Two to three strength sessions a week improved running economy by about 2 to 8%.",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5889786",
  },
  vesterinen2014: {
    key: "vesterinen2014",
    short: "Vesterinen et al. 2014, J Strength Cond Res",
    claim: "Heart rate at a fixed running speed tracks endurance fitness: it falls as you adapt.",
    url: "https://pubmed.ncbi.nlm.nih.gov/24345970/",
  },
  psychosocial2022: {
    key: "psychosocial2022",
    short: "Systematic review of psychosocial risk factors for overuse injuries, Sports Medicine 2022",
    claim: "Stress is one of the most reported injury risk factors, though the certainty of the evidence is low.",
    url: "https://link.springer.com/article/10.1007/s40279-021-01597-5",
  },
};
