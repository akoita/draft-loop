/**
 * Keeps the job ad of a LinkedIn job page and leaves out what surrounds it: the cookie notice,
 * the sign-in forms LinkedIn repeats, and the dozens of other employers' jobs below the ad. The
 * page has no JobPosting data for a visitor, so its visible text is all there is to read.
 *
 * It works on the extracted text, so a copy saved before it existed is cleaned the same way. Only
 * a page whose landmarks are all found is cut; any other text is returned unchanged. Inside the
 * part it cuts, a line it does not know is kept, so no ad text is lost.
 */

const pageTitle = /^(?<title>.+) \| LinkedIn(?: Jobs)?$/u;
const signInEnd = /^By clicking Continue to join or sign in, you agree to LinkedIn[’']s /u;
const criteria = /^### (?:Seniority level|Employment type|Job function|Industries)$/u;
const afterAd =
  /^(?:Referrals increase your chances of interviewing at |See who you know$|Get notified (?:about|when) |Set alert$|## Sign in |## Similar jobs$|## People also viewed$)/u;

/** LinkedIn's own lines between a job's heading and its ad. */
const interfaceLines = new Set([
  "Apply",
  "Save",
  "Report this job",
  "Email or phone",
  "Password",
  "Show",
  "Forgot password?",
  "Sign in",
  "Sign in with Email",
  "or",
  "New to LinkedIn? Join now",
  "Get AI-powered advice on this job and more exclusive features.",
  "Am I a good fit for this job?",
  "Tailor my resume",
  "### Use AI to assess how you fit",
  "## Join or sign in to find your next job",
  "## Sign in to access AI-powered advices",
  "## Sign in to evaluate your skills",
  "## Sign in to tailor your resume",
]);

function isInterfaceLine(line: string): boolean {
  return (
    interfaceLines.has(line) ||
    signInEnd.test(line) ||
    /^Join to apply for the .+ role at /u.test(line)
  );
}

/** The employer and place the page title gives, once the job's own title is taken off. */
function employerAndPlace(
  heading: string,
  role: string,
): { readonly employer: string; readonly place?: string } | undefined {
  const at = `${role} at `;
  if (heading.startsWith(at)) {
    const [employer = "", ...place] = heading.slice(at.length).split(" — ");
    if (employer.trim() === "") return undefined;
    return place.length === 0
      ? { employer: employer.trim() }
      : { employer: employer.trim(), place: place.join(" — ").trim() };
  }
  const hiring = heading.indexOf(` hiring ${role}`);
  if (hiring <= 0) return undefined;
  const rest = heading.slice(hiring + ` hiring ${role}`.length);
  const employer = heading.slice(0, hiring).trim();
  return rest.startsWith(" in ") ? { employer, place: rest.slice(4).trim() } : { employer };
}

function lastIndexBetween(
  lines: readonly string[],
  from: number,
  to: number,
  matches: (index: number) => boolean,
): number {
  for (let index = to - 1; index > from; index -= 1) if (matches(index)) return index;
  return -1;
}

export function withoutLinkedInPage(text: string): string {
  const lines = text.split("\n").map((line) => line.trim());
  const heading = pageTitle.exec(lines[0] ?? "")?.groups?.title;
  if (heading === undefined) return text;
  const roleAt = lines.findIndex((line) => line.startsWith("# "));
  if (roleAt < 0) return text;
  const role = (lines[roleAt] ?? "").slice(2).trim();
  const about = employerAndPlace(heading, role);
  if (about === undefined) return text;

  // The ad ends at the fold's two buttons, which stand right before the job's criteria.
  const criteriaAt = lines.findIndex(
    (line, index) =>
      index > roleAt &&
      criteria.test(line) &&
      lines[index - 2] === "Show more" &&
      lines[index - 1] === "Show less",
  );
  if (criteriaAt < 0) return text;
  const pageEnd = lines.findIndex((line, index) => index > criteriaAt && afterAd.test(line));
  if (pageEnd < 0) return text;
  const adEnd = criteriaAt - 2;
  const formEnd = lastIndexBetween(lines, roleAt, adEnd, (index) =>
    signInEnd.test(lines[index] ?? ""),
  );
  if (formEnd < 0) return text;

  // The line under the title repeats the employer and place with the ad's age and applicants.
  const known = [...lines.slice(roleAt + 1, formEnd + 1)].filter(
    (line) => !isInterfaceLine(line) && !line.startsWith(`#### ${about.employer}`),
  );
  let adStart = formEnd + 1;
  while (adStart < adEnd && ["Apply", "Save", "Report this job"].includes(lines[adStart] ?? "")) {
    adStart += 1;
  }
  const ad = lines.slice(adStart, adEnd);
  if (ad.every((line) => line === "")) return text;
  return [
    `# ${role}`,
    `Company: ${about.employer}`,
    ...(about.place === undefined ? [] : [`Location: ${about.place}`]),
    ...known,
    ...ad,
    ...lines.slice(criteriaAt, pageEnd),
  ]
    .join("\n")
    .trim();
}
