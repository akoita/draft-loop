import { factUsageKey } from "@draft-loop/domain/fact-usage";
import type { CareerRepositoryEvidence, CareerRepositoryFact } from "./career-repositories.js";
import type { HostedKnowledgeIntake } from "./hosted-knowledge-intake.js";
import type { ApplicationService } from "./index.js";

/** The newest sources a search reads, and the most of each, so a large record stays quick. */
const maximumSources = 60;
const maximumSourceBytes = 1024 * 1024;

export interface CareerRepositoryEvidenceReaders {
  readonly service: Pick<
    ApplicationService,
    "readWorkspace" | "listCanonicalCandidateProfileVersions"
  >;
  readonly intake: Pick<HostedKnowledgeIntake, "listSources" | "readSourceFile">;
}

/**
 * The text a search for repositories reads (#4200): every career profile's newest facts with
 * their quotes, and the Markdown and plain text sources. PDF and Word files are read through
 * their facts, since the API never parses an uploaded one (ADR 0011, D11).
 */
export async function careerRepositoryEvidence(
  { service, intake }: CareerRepositoryEvidenceReaders,
  root: string,
): Promise<CareerRepositoryEvidence> {
  const [workspace, versions] = await Promise.all([
    service.readWorkspace(root),
    service.listCanonicalCandidateProfileVersions({ root }),
  ]);
  const newest = new Map<string, (typeof versions)[number]>();
  for (const record of versions) {
    const held = newest.get(record.profile.id);
    if (held === undefined || held.profile.version < record.profile.version) {
      newest.set(record.profile.id, record);
    }
  }
  const contacts: string[] = [];
  const texts: string[] = [];
  const facts = new Map<string, CareerRepositoryFact>();
  for (const { profile } of newest.values()) {
    for (const fact of profile.facts) {
      if (fact.category === "project") {
        facts.set(factUsageKey(fact), { text: fact.value, field: fact.field });
      }
      const own = fact.category === "contact" || fact.category === "approved-link";
      (own ? contacts : texts).push(fact.value);
      for (const { quote } of fact.provenance) if (quote !== undefined) texts.push(quote);
    }
  }
  const bases = new Set(
    workspace.candidateKnowledgeSelection?.map(({ knowledgeBaseId }) => knowledgeBaseId),
  );
  for (const base of bases) {
    const sources = (await intake.listSources(base))
      .filter(
        ({ latestVersion }) =>
          latestVersion.mediaType.startsWith("text/") &&
          latestVersion.sizeBytes <= maximumSourceBytes,
      )
      .sort((left, right) =>
        left.latestVersion.createdAt < right.latestVersion.createdAt ? 1 : -1,
      )
      .slice(0, maximumSources);
    for (const { source } of sources) {
      // A file that cannot be read now names nothing; the search goes on with the others.
      const file = await intake.readSourceFile(base, source.id).catch(() => undefined);
      if (file !== undefined) texts.push(new TextDecoder().decode(file.bytes));
    }
  }
  return { contacts, texts: [...new Set(texts)], facts };
}
