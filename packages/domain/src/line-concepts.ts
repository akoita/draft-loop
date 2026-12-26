/**
 * The concepts a line names, comparable between a French and an English text. A CV written in one
 * language is read against accomplishments kept in the other, so equal words are not enough: a
 * word is reduced to its opening letters, which many French and English words share, and common
 * career words that differ are paired below. No model call and nothing to download.
 */

/** One concept a row: the openings, without accents, of the French and English words for it. */
const conceptOpenings: readonly string[] = [
  "alert alerte",
  "answer repons",
  "approach approche",
  "approv approuv approb",
  "assess evalu",
  "bank banqu bancair",
  "billing factur",
  "bug bogue anomali",
  "build built builds constru",
  "button bouton",
  "candidat applicant",
  "chat discuss convers",
  "client customer",
  "cost cout",
  "crash panne outage",
  "dashboard tableau",
  "data donnee",
  "deadline echeanc",
  "decision decid",
  "deliver livr",
  "deploy deploi rollout",
  "design concoi concev concu concept",
  "error erreur",
  "event evenement",
  "exchang echang",
  "executiv dirigeant",
  "failur defaill echec",
  "feedback retour",
  "file fichier",
  "fix corrig correct",
  "function fonction",
  "generat gener",
  "goal objectif target",
  "health sante",
  "hire hiring recrut recruit embauch",
  "improv amelior",
  "increas augment",
  "interview entretien",
  "introduc introdui",
  "investig enquet",
  "knowledge connaiss",
  "lead led dirig mene",
  "learn apprent apprend",
  "librar bibliothe",
  "log logging journal",
  "maintain mainten maintien",
  "manag gestion gerer gere",
  "market marche",
  "measur mesur",
  "meeting reunion",
  "memory memori memoir",
  "mentor encadr",
  "monitor supervis surveil",
  "month mois mensuel",
  "network reseau",
  "node noeud",
  "owner propriet",
  "payment paiement",
  "plan planning planif",
  "price pricing prix tarif",
  "process processus",
  "program programm",
  "project projet",
  "quality qualite",
  "recall rappel",
  "reduc redui",
  "refactor refon rewrit rewrot reecri",
  "regulat reglement",
  "releas publi",
  "report rapport",
  "requirement exigenc",
  "research recherch search",
  "resol resou",
  "retry relanc reessai",
  "review revue relectur",
  "risk risqu",
  "roadmap feuill",
  "rule regle",
  "schedul ordonnanc",
  "scoping cadrag",
  "screen ecran",
  "server serveur",
  "setting parametr reglage",
  "shar partag",
  "skill competenc",
  "software logiciel",
  "speed vitess",
  "step etape",
  "storag stock",
  "summar resum synthes",
  "suppl fourniss vendor",
  "team equip",
  "tech techni technolog",
  "test",
  "tool outil",
  "topic sujet theme",
  "track tracking suivi",
  "trade trading negoci",
  "train training",
  "translat tradui traduct",
  "unit unitair",
  "user utilisat",
  "voice voix vocal speech",
  "warehous entrepot",
  "week semain hebdomad",
  "workflow flux",
  "workshop atelier",
  "writ wrote redig redact ecri",
  "year annee",
];

/** Words that say nothing about which accomplishment a line tells, in both languages. */
const emptyWords: ReadonlySet<string> = new Set(
  (
    "about after also and are avec aux been before between but ces cette chez comme dans des deux " +
    "dont during each elle est ete etre for from had has have into its les leur leurs lors mais " +
    "more nos not notre nous one onto other our par pas plus pour puis que qui sans ses several " +
    "she son sont sous sur that the their them then they this three through tous tout trois two " +
    "under une used using vers via was were when where which while who with within work your"
  ).split(" "),
);

/** An opening this short is a whole word, give or take an ending: "unit" is not "unity". */
const shortOpening = 4;
const shortEnding = /^(?:s|es|e|ee|d|ed|er|ers|ing)?$/u;
/** Letters two words must open with to be the same concept when no row names them. */
const sharedOpening = 6;

const concepts = conceptOpenings
  .flatMap((row) => {
    const openings = row.split(" ");
    return openings.map((opening) => ({ opening, concept: openings[0] as string }));
  })
  // The longest opening names the word best: "conception" before a shorter neighbour.
  .sort((left, right) => right.opening.length - left.opening.length);

function conceptOf(word: string): string {
  const row = concepts.find(
    ({ opening }) =>
      word.startsWith(opening) &&
      (opening.length > shortOpening || shortEnding.test(word.slice(opening.length))),
  );
  return row?.concept ?? word.slice(0, sharedOpening);
}

/** Lower case without accents, and the ligature of "nœud" as two letters. */
const folded = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[œŒ]/gu, "oe")
    .toLowerCase();

/** What a text names: its concepts, and the proper names among them. */
export interface LineConcepts {
  readonly all: ReadonlySet<string>;
  /** Products, employers, tools and acronyms: they read the same in every language. */
  readonly names: ReadonlySet<string>;
}

/** The concepts of one text. A capitalised word is a name unless it only opens a sentence. */
export function lineConcepts(text: string): LineConcepts {
  const all = new Set<string>();
  const names = new Set<string>();
  for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = match[0];
    const plain = folded(word);
    if (plain.length < 3 || emptyWords.has(plain) || /^\d+$/u.test(plain)) continue;
    const before = text.slice(0, match.index).trimEnd();
    const opensSentence = before === "" || /[.!?:;•*|]$/u.test(before);
    const acronym = /^\p{Lu}[\p{Lu}\p{N}]+$/u.test(word);
    if (acronym || (!opensSentence && /^\p{Lu}/u.test(word))) {
      // A name is kept whole: its opening letters could belong to a common word.
      names.add(plain);
      all.add(plain);
    } else {
      all.add(conceptOf(plain));
    }
  }
  return { all, names };
}
