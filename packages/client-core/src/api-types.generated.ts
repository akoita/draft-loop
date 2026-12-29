// Generated from the API's route schemas by `pnpm --filter @draft-loop/api api-types`. Do not edit.

export interface ApiSchemas {
  "AccomplishmentLedgerView": {
    readonly ledger?: {
      readonly schemaVersion: 1;
      readonly id: string;
      readonly version: number;
      readonly parentVersion?: number;
      readonly createdAt: string;
      readonly profile: {
        readonly id: string;
        readonly version: number;
        readonly checksum: string;
      };
      readonly entries: readonly ({
        readonly id: string;
        readonly subjectId: string;
        readonly roleFactIds: readonly (string)[];
        readonly action: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        };
        readonly part: {
          readonly basis: "quoted";
          readonly value: "owned" | "led" | "contributed";
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: "owned" | "led" | "contributed";
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: "owned" | "led" | "contributed";
          readonly statedAt: string;
        };
        readonly scale: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        } | null;
        readonly outcome: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        } | null;
        readonly consequence: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        } | null;
        readonly skills: readonly ({
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        })[];
        readonly strength: "measured-outcome" | "stated-outcome" | "activity-only";
        readonly review?: {
          readonly wrong: boolean;
          readonly usage?: "cv" | "interview-only" | "never-say";
          readonly reviewedAt: string;
        };
      })[];
      readonly patterns: readonly ({
        readonly id: string;
        readonly kind: "through-line" | "progression";
        readonly text: string;
        readonly entryIds: readonly (string)[];
      })[];
    };
    readonly repeatedEntryIds?: readonly (string)[];
    readonly stale: boolean;
    readonly reviewedVersion?: number;
    readonly build?: {
      readonly status: "pending";
    } | {
      readonly status: "done";
      readonly outcome: string;
    } | {
      readonly status: "failed";
    };
  };
  "AgentConnectionCap": {
    readonly client_id: string;
    readonly monthly_cap_usd?: number;
    readonly spent_this_month_usd: number;
    readonly updated_at: string;
  };
  "AgentLedgerView": {
    readonly ledger: {
      readonly schemaVersion: 1;
      readonly id: string;
      readonly version: number;
      readonly parentVersion?: number;
      readonly createdAt: string;
      readonly profile: {
        readonly id: string;
        readonly version: number;
        readonly checksum: string;
      };
      readonly entries: readonly ({
        readonly id: string;
        readonly subjectId: string;
        readonly roleFactIds: readonly (string)[];
        readonly action: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        };
        readonly part: {
          readonly basis: "quoted";
          readonly value: "owned" | "led" | "contributed";
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: "owned" | "led" | "contributed";
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: "owned" | "led" | "contributed";
          readonly statedAt: string;
        };
        readonly scale: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        } | null;
        readonly outcome: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        } | null;
        readonly consequence: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        } | null;
        readonly skills: readonly ({
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly source: {
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          };
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly readsFrom: {
            readonly entryIds: readonly (string)[];
            readonly factIds: readonly (string)[];
          };
        } | {
          readonly basis: "stated";
          readonly value: string;
          readonly statedAt: string;
        })[];
        readonly strength: "measured-outcome" | "stated-outcome" | "activity-only";
        readonly review?: {
          readonly wrong: boolean;
          readonly usage?: "cv" | "interview-only" | "never-say";
          readonly reviewedAt: string;
        };
      })[];
      readonly patterns: readonly ({
        readonly id: string;
        readonly kind: "through-line" | "progression";
        readonly text: string;
        readonly entryIds: readonly (string)[];
      })[];
    };
    readonly stale: boolean;
    readonly withheld: number;
  };
  "AgentProfileSuggestionList": {
    readonly suggestions: readonly ({
      readonly id: string;
      readonly factId?: string;
      readonly change: {
        readonly kind: "add";
        readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
        readonly subjectId?: string;
        readonly field: string;
        readonly value: string;
      } | {
        readonly kind: "correct";
        readonly value: string;
      } | {
        readonly kind: "retire";
      } | {
        readonly kind: "set-usage";
        readonly usage: "cv" | "interview-only" | "never-say";
      } | {
        readonly kind: "confirm";
      };
      readonly status: "pending" | "accepted" | "edited" | "rejected" | "stale";
      readonly createdAt: string;
    })[];
  };
  "AgentProfileSuggestionResult": {
    readonly suggestionId: string;
    readonly status: "pending" | "duplicate" | "previously_rejected";
    readonly message: string;
  };
  "AgentProfileView": {
    readonly profileId: string;
    readonly version: number;
    readonly reviewedAt?: string;
    readonly facts: readonly ({
      readonly id: string;
      readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
      readonly subjectId?: string;
      readonly field: string;
      readonly value: string;
      readonly usage: "cv" | "interview-only";
    })[];
    readonly withheld: number;
  };
  "AgentToken": {
    readonly id: string;
    readonly label: string;
    readonly scopes: readonly ("journal" | "applications:read" | "jobs:write" | "drafts:read" | "runs:start" | "evidence:write" | "profile:suggest" | "review:read" | "review:decide" | "cv:write")[];
    readonly created_at: string;
    readonly expires_at: string;
    readonly revoked_at?: string;
    readonly active: boolean;
    readonly monthly_cap_usd?: number;
    readonly spent_this_month_usd?: number;
  };
  "ApiError": {
    readonly error: {
      readonly code: string;
      readonly message: string;
      readonly issues?: readonly ({
        readonly path: string;
        readonly message: string;
      })[];
      readonly quarantined?: readonly (ApiSchemas["QuarantinedMaterial"])[];
      readonly unscreened?: readonly (ApiSchemas["UnscreenedMaterial"])[];
      readonly role?: "author" | "critic";
      readonly tier?: string;
      readonly cap?: "concurrent" | "per_day";
      readonly limit?: number | "seats" | "candidateRecords";
      readonly value?: number;
      readonly estimate?: number;
      readonly remaining?: number;
      readonly params?: Record<string, never>;
    };
  };
  "Application": {
    readonly id: string;
    readonly name: string;
    readonly nameChosen: boolean;
    readonly status: string;
    readonly isDefault: boolean;
    readonly jobMissing: boolean;
    readonly archivedAt: string | null;
    readonly folderId: string | null;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly briefs: readonly ({
      readonly briefId: string;
      readonly latestVersion: number;
      readonly status: string;
      readonly createdAt: string;
    })[];
    readonly runs: readonly ({
      readonly id: string;
      readonly state: string;
      readonly startedAt: string;
      readonly updatedAt: string;
    })[];
    readonly chosenRunId: string | null;
    readonly jobSourceKind: "pasted-text" | "approved-url" | "local-file";
    readonly suggestedName: string | null;
    readonly exportCount: number;
    readonly nextStage: "start-review" | "drafting" | "reviewing" | "review-ended" | "export" | "done";
    readonly modelProfiles: {
      readonly author: {
        readonly id: string;
        readonly version: number;
        readonly effort?: "low" | "medium" | "high" | "xhigh" | "max";
      };
      readonly critic: {
        readonly id: string;
        readonly version: number;
        readonly effort?: "low" | "medium" | "high" | "xhigh" | "max";
      };
    } | null;
    readonly language: string | null;
  };
  "ApplicationFolder": {
    readonly id: string;
    readonly name: string;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly applicationCount: number;
  };
  "ApplicationFolderList": {
    readonly folders: readonly (ApiSchemas["ApplicationFolder"])[];
  };
  "ApplicationJob": {
    readonly origin: "pasted-text" | "url" | "unavailable";
    readonly text: string | null;
    readonly url: string | null;
    readonly savedAt: string | null;
    readonly copySource: "page" | "pasted" | null;
    readonly earlier: {
      readonly text: string;
      readonly savedAt: string;
    } | null;
    readonly aiInstructions: ApiSchemas["JobAdInstructions"] | null;
    readonly jobReading?: {
      readonly sentences: readonly ({
        readonly id: string;
        readonly sourceId: string;
        readonly text: string;
        readonly class: "responsibility" | "must-have" | "nice-to-have" | "context" | "not-a-requirement";
      })[];
      readonly mission: {
        readonly basis: "quoted";
        readonly value: string;
        readonly excerpt: string;
        readonly sourceIds: readonly (string)[];
      } | {
        readonly basis: "inferred";
        readonly value: string;
        readonly sentenceIds: readonly (string)[];
      };
      readonly seniority: {
        readonly basis: "quoted";
        readonly value: string;
        readonly excerpt: string;
        readonly sourceIds: readonly (string)[];
      } | {
        readonly basis: "inferred";
        readonly value: string;
        readonly sentenceIds: readonly (string)[];
      } | null;
      readonly scope: {
        readonly basis: "quoted";
        readonly value: string;
        readonly excerpt: string;
        readonly sourceIds: readonly (string)[];
      } | {
        readonly basis: "inferred";
        readonly value: string;
        readonly sentenceIds: readonly (string)[];
      } | null;
      readonly domain: {
        readonly basis: "quoted";
        readonly value: string;
        readonly excerpt: string;
        readonly sourceIds: readonly (string)[];
      } | {
        readonly basis: "inferred";
        readonly value: string;
        readonly sentenceIds: readonly (string)[];
      } | null;
      readonly requirementReasons: readonly ({
        readonly requirementId: string;
        readonly excerpt: string;
        readonly sourceIds: readonly (string)[];
      })[];
      readonly impliedExpectations: readonly ({
        readonly id: string;
        readonly text: string;
        readonly sentenceIds: readonly (string)[];
      })[];
    } | null;
  };
  "ApplicationMaterialDraft": {
    readonly id?: string;
    readonly created_at?: string;
    readonly kind: "cover-letter" | "interview-questions" | "interview-guide" | "cover-letter-kit";
    readonly kit?: ApiSchemas["CoverLetterKit"];
    readonly guidance?: ApiSchemas["ApplicationMaterialGuidance"];
    readonly career_profile?: ApiSchemas["CareerProfileSource"];
    readonly interview_details?: ApiSchemas["InterviewDetails"];
    readonly items: readonly ({
      readonly question: string;
      readonly text: string;
      readonly section?: "read-first" | "interview" | "company" | "role" | "market" | "matrix" | "pitch" | "stories" | "defense" | "questions" | "ask" | "practical" | "topic" | "never-say" | "checklist" | "sources";
      readonly trap?: string;
      readonly edited?: boolean;
      readonly unsupported_numbers?: readonly (string)[];
      readonly citations: readonly ({
        readonly fact_id: string;
        readonly text: string;
      })[];
      readonly company_citations?: readonly ({
        readonly finding_id: string;
        readonly text: string;
      })[];
    })[];
    readonly research_brief_id?: string;
    readonly based_on?: string;
    readonly written_by?: "candidate";
    readonly drafted_for?: "annotated-draft";
    readonly model: {
      readonly provider: string;
      readonly model: string;
    };
    readonly critic_findings?: readonly ({
      readonly paragraph: number;
      readonly sentence: string;
      readonly reason: string;
    })[];
    readonly critic_model?: {
      readonly provider: string;
      readonly model: string;
    };
    readonly review?: {
      readonly status: "pending";
    };
    readonly tells?: readonly ({
      readonly code: "stock_phrase" | "heavy_dashes" | "list_of_three" | "mirrored_openings" | "word_count";
      readonly paragraph?: number;
      readonly sentence?: string;
      readonly match?: string;
    })[];
    readonly dropped_sentences?: readonly (string)[];
    readonly record_gaps?: readonly ("employer" | "dates")[];
    readonly unsourced_topics?: readonly ("company" | "news" | "role" | "field" | "process" | "salary")[];
    readonly prompt_version: string;
    readonly cost_usd: number;
  };
  "ApplicationMaterialDraftList": {
    readonly drafts: readonly (ApiSchemas["ApplicationMaterialDraft"])[];
  };
  "ApplicationMaterialEditInput": {
    readonly items: readonly ({
      readonly text: string;
    })[];
    readonly written_by?: "candidate";
  };
  "ApplicationMaterialGuidance": {
    readonly emphasis?: string;
    readonly tone?: "formal" | "warm" | "direct";
    readonly length?: "short" | "standard" | "long";
    readonly addressee?: string;
  };
  "ApplicationMaterialGuidanceInput": {
    readonly emphasis?: string;
    readonly tone?: "formal" | "warm" | "direct";
    readonly length?: "short" | "standard" | "long";
    readonly addressee?: string;
  };
  "ApplicationMaterialModels": {
    readonly models: readonly ({
      readonly model_id: "claude-sonnet-5-5" | "claude-haiku-5-5";
      readonly default: boolean;
      readonly estimated_cost_usd?: number;
    })[];
  };
  "ApplicationMaterialRequestInput": {
    readonly kind: "cover-letter" | "interview-questions";
    readonly model?: "claude-sonnet-5-5" | "claude-haiku-5-5";
    readonly guidance?: ApiSchemas["ApplicationMaterialGuidanceInput"];
    readonly drafted_for?: "annotated-draft";
  };
  "ApplicationMaterialReview": {
    readonly status: "none" | "pending" | "done" | "failed";
    readonly outcome?: "revised" | "clean" | "kept" | "missing" | "skipped" | "superseded" | "consent-required" | "record-erased" | "unavailable";
    readonly revision_id?: string;
  };
  "AssignedPlan": {
    readonly assignment: ApiSchemas["PlanAssignment"];
    readonly entitlements: {
      readonly creditsPerPeriod: number | null;
      readonly creditPeriodMonths: number;
      readonly modelTiers: readonly ("premium" | "standard" | "economy")[];
      readonly seats: number | null;
      readonly candidateRecords: number | null;
      readonly runsPerDay: number | null;
      readonly concurrentRuns: number | null;
      readonly modelCallsPerDay: number | null;
      readonly features: {
        readonly provenanceReport: boolean;
        readonly runComparison: boolean;
        readonly byok: boolean;
        readonly sso: boolean;
        readonly retentionControls: boolean;
      };
    };
  };
  "AuthConfig": {
    readonly mode: "owner";
  } | {
    readonly mode: "oidc";
    readonly issuer: string;
    readonly clientId: string;
    readonly desktopClientId?: string;
    readonly waitlist?: boolean;
  };
  "BetaInvite": {
    readonly inviteId: string;
    readonly email: string;
    readonly createdAt: string;
    readonly state: "open" | "revoked" | "redeemed";
    readonly organisationId?: string;
    readonly redeemedAt?: string;
    readonly revokedAt?: string;
    readonly termsVersion?: string;
  };
  "BetaSeats": {
    readonly redeemed: number;
    readonly open: number;
    readonly cap: number;
    readonly capSource: "operator" | "deployment";
    readonly deploymentCap: number;
  };
  "BetaWaitlistEntry": {
    readonly entryId: string;
    readonly email: string;
    readonly consentVersion: string;
    readonly joinedAt: string;
  };
  "CareerCertifications": {
    readonly certifications: readonly ({
      readonly id: string;
      readonly kind: "certification" | "course";
      readonly name: string;
      readonly issuer?: string;
      readonly issuedOn?: string;
      readonly expiresOn?: string;
      readonly url?: string;
      readonly credentialId?: string;
      readonly origin: "badge" | "linkedin" | "person";
      readonly importedAt: string;
      readonly held: "added" | "completed" | "listed";
      readonly profileText?: string;
      readonly disagrees: boolean;
      readonly inProfile: boolean;
      readonly expired: boolean;
    })[];
    readonly preview?: true;
  };
  "CareerCertificationsImport": {
    readonly certifications: readonly ({
      readonly id: string;
      readonly kind: "certification" | "course";
      readonly name: string;
      readonly issuer?: string;
      readonly issuedOn?: string;
      readonly expiresOn?: string;
      readonly url?: string;
      readonly credentialId?: string;
      readonly origin: "badge" | "linkedin" | "person";
      readonly importedAt: string;
      readonly held: "added" | "completed" | "listed";
      readonly profileText?: string;
      readonly disagrees: boolean;
      readonly inProfile: boolean;
      readonly expired: boolean;
    })[];
    readonly preview?: true;
    readonly imported: {
      readonly added: number;
      readonly completed: number;
      readonly unchanged: number;
      readonly skipped: number;
    };
  };
  "CareerInterviewActionInput": {
    readonly action: "accept";
    readonly topic_key: string;
    readonly language?: "fr" | "en";
  } | {
    readonly action: "decline";
    readonly topic_key: string;
  } | {
    readonly action: "own_subject";
    readonly subject: string;
    readonly language?: "fr" | "en";
  } | {
    readonly action: "answer";
    readonly topic_key: string;
    readonly text?: string;
    readonly mark?: "skipped" | "unknown";
    readonly language?: "fr" | "en";
  } | {
    readonly action: "confirm";
    readonly topic_key: string;
    readonly knowledge_base_id: string;
    readonly tier?: "normal" | "sensitive" | "never-share";
    readonly summary?: string;
  } | {
    readonly action: "set_aside";
    readonly topic_key: string;
  } | {
    readonly action: "pause";
  } | {
    readonly action: "close";
  };
  "CareerInterviewConflicts": {
    readonly conflicts: readonly ({
      readonly kind: "date";
      readonly summary_value: string;
      readonly fact_id: string;
      readonly fact_value: string;
    })[];
  };
  "CareerInterviewCurrentSession": {
    readonly current: ApiSchemas["CareerInterviewSessionView"] | null;
  };
  "CareerInterviewSessionView": {
    readonly session: {
      readonly id: string;
      readonly workspace_id: string;
      readonly status: "open" | "paused" | "closed";
      readonly topics: readonly ({
        readonly key: string;
        readonly kind: "role-gap" | "untold-period" | "untold-theme" | "application-relevance" | "candidate-subject" | "career-start";
        readonly reason: string;
        readonly title?: string;
        readonly missing?: readonly ("dates" | "outcome" | "scope")[];
        readonly status: "proposed" | "declined" | "open" | "summarised" | "closed";
        readonly fact_ids: readonly (string)[];
        readonly requirement_ids: readonly (string)[];
        readonly turns: readonly ({
          readonly role: "interviewer" | "candidate";
          readonly text: string;
          readonly mark?: "skipped" | "unknown";
          readonly at: string;
        })[];
        readonly summary?: string;
      })[];
      readonly model?: {
        readonly provider: string;
        readonly model: string;
      };
      readonly created_at: string;
      readonly updated_at: string;
    };
    readonly proposal: string;
    readonly published_source_id?: string;
    readonly interviewer_available: boolean;
    readonly live_voice_available: boolean;
  };
  "CareerProfile": {
    readonly workspaceId: string;
    readonly checksum: string;
    readonly profile: {
      readonly schemaVersion: 1;
      readonly id: string;
      readonly version: number;
      readonly parentVersion: number | null;
      readonly status: "draft" | "reviewed";
      readonly createdAt: string;
      readonly updatedAt: string;
      readonly reviewedAt?: string;
      readonly candidateKnowledgeSelection?: unknown;
      readonly extraction?: {
        readonly company: string;
        readonly modelId: string;
        readonly promptTemplateVersion: string;
        readonly extractionProfile?: {
          readonly id: string;
          readonly version: number;
        };
        readonly sensitivity?: {
          readonly excludedTiers: readonly ("normal" | "sensitive" | "never-share")[];
          readonly rules: readonly ({
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly rulesVersion: number;
            readonly rulesChecksum: string;
          })[];
        };
        readonly evidenceKinds?: readonly ({
          readonly storeId: string;
          readonly knowledgeBaseId: string;
          readonly sourceId: string;
          readonly versionId: string;
          readonly kind: "cv" | "linkedin-export" | "performance-review" | "notes" | "transcript" | "work-journal" | "project" | "other";
        })[];
      };
      readonly facts: readonly ({
        readonly id: string;
        readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
        readonly subjectId?: string;
        readonly field: string;
        readonly value: string;
        readonly provenance: readonly ({
          readonly storeId: string;
          readonly knowledgeBaseId: string;
          readonly sourceId: string;
          readonly versionId: string;
          readonly kind: "candidate-provided" | "public-corroboration";
          readonly quote?: string;
        })[];
      })[];
      readonly issues: readonly ({
        readonly id: string;
        readonly code: "conflict-date" | "conflict-title" | "conflict-duration" | "conflict-metric" | "conflict-value" | "duplicate" | "omission";
        readonly severity: "error" | "warning";
        readonly status: "open" | "acknowledged" | "resolved";
        readonly message: string;
        readonly factIds: readonly (string)[];
        readonly sourceRefs: readonly ({
          readonly storeId: string;
          readonly knowledgeBaseId: string;
          readonly sourceId: string;
          readonly versionId: string;
          readonly kind: "candidate-provided" | "public-corroboration";
        })[];
      })[];
    };
  };
  "CareerProfileCancel": {
    readonly cancelled: boolean;
  };
  "CareerProfileDerivation": {
    readonly status: "pending";
    readonly started: boolean;
    readonly completedCalls?: number;
    readonly plannedCalls?: number;
  } | {
    readonly status: "derived";
    readonly version: number;
    readonly usage?: ApiSchemas["CareerProfileDerivationUsage"];
    readonly reusedSourceCount?: number;
    readonly extractedSourceCount?: number;
  } | {
    readonly status: "cancelled";
    readonly usage?: ApiSchemas["CareerProfileDerivationUsage"];
  } | {
    readonly status: "failed";
    readonly reason: "failed" | "consent-required" | "record-erased";
    readonly message?: string;
    readonly usage?: ApiSchemas["CareerProfileDerivationUsage"];
  };
  "CareerProfileDerivationEstimate": {
    readonly reusedSourceCount: number;
    readonly extractedSourceCount: number;
    readonly extractedCharacters: number;
    readonly calls: number;
    readonly estimatedUsd: {
      readonly low: number;
      readonly high: number;
    } | null;
  };
  "CareerProfileDerivationUsage": {
    readonly calls: number;
    readonly failedCalls: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly estimatedUsd: number | null;
  };
  "CareerProfileFreshness": {
    readonly state: "not-generated";
  } | {
    readonly state: "up-to-date";
    readonly version: number;
  } | {
    readonly state: "update-available";
    readonly version: number;
    readonly newSourceCount: number;
    readonly changedSourceCount: number;
    readonly removedSourceCount: number;
  } | {
    readonly state: "review-pending";
    readonly version: number;
    readonly reviewedVersion?: number;
  } | {
    readonly state: "unavailable";
    readonly version: number;
  };
  "CareerProfileSource": {
    readonly version: number;
    readonly reviewed: boolean;
    readonly newer_draft_waiting: boolean;
  };
  "CareerProfileVersions": {
    readonly versions: readonly (ApiSchemas["CareerProfile"])[];
  };
  "CareerRepositories": {
    readonly enabled: boolean;
    readonly logins: readonly (string)[];
    readonly repositories: readonly ({
      readonly name: string;
      readonly origin: "evidence" | "account" | "person";
      readonly yours: boolean;
      readonly enabled: boolean;
      readonly fork?: boolean;
      readonly description?: string;
      readonly pushedAt?: string;
      readonly requestedAt?: string;
      readonly reading?: {
        readonly at: string;
        readonly step: "fetching" | "finding" | "saving";
        readonly part?: number;
        readonly parts?: number;
      };
      readonly lastRead?: {
        readonly at: string;
        readonly outcome: "added" | "nothing-new" | "unchanged" | "no-profile" | "no-contribution" | "fork" | "not-found" | "github-busy" | "github-unavailable" | "month-limit" | "too-large" | "consent-required" | "paused" | "failed";
        readonly commit?: string;
        readonly documents?: number;
        readonly pullRequests?: number;
        readonly leftOut?: number;
        readonly added?: number;
        readonly disagreements?: readonly ({
          readonly found: string;
          readonly profile: string;
        })[];
      };
      readonly newWorkAt?: string;
      readonly facts: readonly ({
        readonly text: string;
        readonly field: string;
      })[];
      readonly betterReading: boolean;
    })[];
    readonly maximumEnabled: number;
    readonly searchedAt: string | null;
    readonly monthLimitReached: boolean;
    readonly watched: boolean;
    readonly preview?: true;
  };
  "CatalogModel": {
    readonly id: string;
    readonly version: number;
    readonly company: "anthropic" | "openai";
    readonly model: string;
    readonly tier: "economy" | "standard" | "premium";
    readonly roles: readonly ("author" | "critic")[];
    readonly qualityStatus: "unvalidated";
    readonly testingOnly: boolean;
    readonly defaultEffort: "low" | "medium" | "high" | "xhigh" | "max" | "provider-default";
    readonly effortLevels: readonly ("low" | "medium" | "high" | "xhigh" | "max")[];
    readonly pricing: {
      readonly inputUsdPerMillion: number;
      readonly outputUsdPerMillion: number;
      readonly cacheReadUsdPerMillion: number | null;
      readonly cacheWriteUsdPerMillion: number | null;
      readonly maxInputTokens: number;
    };
  };
  "CatalogPreset": {
    readonly id: string;
    readonly label: string;
    readonly tier: "economy" | "standard" | "premium";
    readonly author: {
      readonly id: string;
      readonly version: number;
    };
    readonly critic: {
      readonly id: string;
      readonly version: number;
    };
  };
  "CertificatePdf": {
    readonly certificate: "yes" | "unclear" | "no";
    readonly guess: {
      readonly kind?: "certification" | "course";
      readonly name?: string;
      readonly issuer?: string;
      readonly issuedOn?: string;
      readonly expiresOn?: string;
      readonly url?: string;
      readonly credentialId?: string;
    };
    readonly fileDate?: string;
  };
  "ConsentEntry": {
    readonly id: string;
    readonly kind: "material-storage" | "provider-transmission";
    readonly action: "granted" | "withdrawn";
    readonly basis: "candidate-consent" | "contract" | "legitimate-interest";
    readonly recordedBy: {
      readonly kind: "owner";
    } | {
      readonly kind: "member";
      readonly memberId: string;
    };
    readonly providers: readonly (string)[];
    readonly note?: string;
    readonly recordedAt: string;
  };
  "Consents": {
    readonly current: {
      readonly "material-storage": ApiSchemas["ConsentEntry"] | null;
      readonly "provider-transmission": ApiSchemas["ConsentEntry"] | null;
    };
    readonly history: readonly (ApiSchemas["ConsentEntry"])[];
  };
  "CoverLetterCheck": {
    readonly claims: {
      readonly status: "checked" | "skipped";
      readonly reason?: "model_calls_paused" | "model_unavailable" | "consent_required" | "no_facts";
      readonly checked_sentences: number;
      readonly findings: readonly (ApiSchemas["CoverLetterClaimFinding"])[];
    };
    readonly requirements: {
      readonly source: "kit" | "brief" | "none";
      readonly kit_id?: string;
      readonly total: number;
      readonly unanswered: readonly ({
        readonly requirement_id: string;
        readonly text: string;
        readonly facts: readonly ({
          readonly fact_id: string;
          readonly text: string;
        })[];
      })[];
    };
    readonly wording: readonly ({
      readonly code: "job_ad_echo" | "empty_superlative" | "stock_phrase" | "heavy_dashes" | "list_of_three" | "mirrored_openings" | "word_count" | "planted_word";
      readonly paragraph?: number;
      readonly sentence?: string;
      readonly match?: string;
    })[];
    readonly model: {
      readonly provider: string;
      readonly model: string;
    } | null;
    readonly prompt_version: string | null;
    readonly cost_usd: number;
  };
  "CoverLetterCheckRequestInput": {
    readonly text: string;
  };
  "CoverLetterClaimFinding": {
    readonly paragraph: number;
    readonly sentence: string;
    readonly about: "candidate" | "employer";
    readonly reason: "no_supporting_fact" | "number_not_in_fact" | "joins_different_roles";
    readonly numbers?: readonly (string)[];
    readonly closest_fact: {
      readonly fact_id: string;
      readonly text: string;
    } | null;
  };
  "CoverLetterKit": {
    readonly requirements: readonly ({
      readonly requirement_id: string;
      readonly text: string;
      readonly facts: readonly (ApiSchemas["CoverLetterKitFact"])[];
    })[];
    readonly angles: readonly ({
      readonly note: string;
      readonly fact_ids: readonly (string)[];
      readonly finding_ids: readonly (string)[];
    })[];
    readonly employer_facts: readonly ({
      readonly finding_id: string;
      readonly text: string;
      readonly published_on: string;
    })[];
    readonly outline: readonly ({
      readonly paragraph: number;
      readonly purpose: string;
      readonly requirement_ids: readonly (string)[];
      readonly fact_ids: readonly (string)[];
      readonly finding_ids: readonly (string)[];
    })[];
    readonly avoid: readonly (string)[];
  };
  "CoverLetterKitFact": {
    readonly fact_id: string;
    readonly text: string;
  };
  "CreatedBetaInvite": {
    readonly invite: ApiSchemas["BetaInvite"];
    readonly code: string;
    readonly emailed: boolean;
  };
  "CreatedOrganisation": {
    readonly organisation: {
      readonly organisationId: string;
      readonly name: string;
      readonly createdAt: string;
    };
    readonly firstOwner: ApiSchemas["OrganisationMember"];
  };
  "CreditBalance": {
    readonly periodStart: string | null;
    readonly periodEnd: string | null;
    readonly allowance: number;
    readonly allowanceUsed: number;
    readonly reserved: number;
    readonly grantsRemaining: number;
    readonly remaining: number;
    readonly unlimited: boolean;
  };
  "CreditPackCheckout": {
    readonly pack: "pack-1" | "pack-5";
    readonly credits: number;
    readonly priceEurCents: number;
    readonly checkoutUrl: string;
  };
  "DeletedApplicationFolder": {
    readonly folderId: string;
    readonly movedApplications: number;
  };
  "FactSuggestionAcceptResult": {
    readonly applied: readonly (string)[];
    readonly stale: readonly (string)[];
    readonly profile?: {
      readonly version: number;
      readonly status: "draft" | "reviewed";
    };
  };
  "FactSuggestionList": {
    readonly suggestions: readonly ({
      readonly schemaVersion: 1;
      readonly id: string;
      readonly profileId: string;
      readonly baseVersionId: string;
      readonly change: {
        readonly kind: "add";
        readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
        readonly subjectId?: string;
        readonly field: string;
        readonly value: string;
      } | {
        readonly kind: "correct";
        readonly value: string;
      } | {
        readonly kind: "retire";
      } | {
        readonly kind: "set-usage";
        readonly usage: "cv" | "interview-only" | "never-say";
      } | {
        readonly kind: "confirm";
      };
      readonly target?: {
        readonly factId: string;
        readonly factKey: string;
      };
      readonly quote: string;
      readonly speaker: "candidate" | "coach" | "agent" | "system";
      readonly origin: {
        readonly kind: "review-edit" | "critic-question" | "unconfirmed-fact" | "agent" | "career-interview" | "project-naming";
        readonly applicationId?: string;
        readonly runId?: string;
        readonly round?: number;
        readonly blockId?: string;
        readonly agentClientId?: string;
        readonly careerInterviewId?: string;
      };
      readonly dedupeKey: string;
      readonly status: "pending" | "accepted" | "edited" | "rejected" | "stale";
      readonly createdAt: string;
      readonly decision?: {
        readonly role: "candidate" | "coach";
        readonly memberId: string;
        readonly decidedAt: string;
      };
      readonly appliedChange?: {
        readonly kind: "add";
        readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
        readonly subjectId?: string;
        readonly field: string;
        readonly value: string;
      } | {
        readonly kind: "correct";
        readonly value: string;
      } | {
        readonly kind: "retire";
      } | {
        readonly kind: "set-usage";
        readonly usage: "cv" | "interview-only" | "never-say";
      } | {
        readonly kind: "confirm";
      };
    })[];
    readonly pending: number;
  };
  "FactUsage": {
    readonly sections: Record<string, never>;
    readonly facts: Record<string, never>;
  };
  "FeedbackBrowser": {
    readonly family: string;
    readonly os: string;
    readonly viewport: string;
    readonly language: string;
    readonly theme: "light" | "dark";
  };
  "FeedbackBrowserInput": {
    readonly family: string;
    readonly os: string;
    readonly viewport: string;
    readonly language: string;
    readonly theme: "light" | "dark";
  };
  "FeedbackClientContextInput": {
    readonly route?: string;
    readonly webBuild?: string;
    readonly ids?: {
      readonly recordId?: string;
      readonly applicationId?: string;
      readonly runId?: string;
    };
    readonly recentErrors?: readonly (ApiSchemas["FeedbackRecentErrorInput"])[];
    readonly lastFailedRequestId?: string;
    readonly browser?: ApiSchemas["FeedbackBrowserInput"];
  };
  "FeedbackContext": {
    readonly route?: string;
    readonly webBuild?: string;
    readonly ids?: {
      readonly recordId?: string;
      readonly applicationId?: string;
      readonly runId?: string;
    };
    readonly recentErrors?: readonly (ApiSchemas["FeedbackRecentError"])[];
    readonly lastFailedRequestId?: string;
    readonly browser?: ApiSchemas["FeedbackBrowser"];
    readonly source: "web" | "agent";
    readonly serverRelease: string | null;
    readonly plan: string | null;
  };
  "FeedbackNote": {
    readonly noteId: string;
    readonly kind: "note" | "support";
    readonly organisationId: string;
    readonly memberId: string;
    readonly category: "bug" | "idea" | "other" | null;
    readonly screen: string;
    readonly text: string;
    readonly transcript: readonly ({
      readonly role: "member" | "assistant";
      readonly text: string;
    })[] | null;
    readonly context: ApiSchemas["FeedbackContext"] | null;
    readonly status: "new" | "triaged" | "issue" | "closed";
    readonly issueUrl: string | null;
    readonly triagedAt: string | null;
    readonly replies: readonly ({
      readonly text: string;
      readonly sentAt: string;
    })[];
    readonly sentAt: string;
  };
  "FeedbackRecentError": {
    readonly code: string;
    readonly message: string;
    readonly at: string;
  };
  "FeedbackRecentErrorInput": {
    readonly code: string;
    readonly message: string;
    readonly at: string;
  };
  "FeedbackTriageInput": {
    readonly status: "new" | "triaged" | "issue" | "closed";
    readonly issueUrl?: string | null;
  };
  "FindingsReport": {
    readonly version: 1;
    readonly runId: string;
    readonly generatedAt: string;
    readonly run: {
      readonly state: string;
      readonly round: number;
      readonly updatedAt: string;
    };
    readonly models: {
      readonly author: {
        readonly company: string;
        readonly modelId: string;
      };
      readonly critic: {
        readonly company: string;
        readonly modelId: string;
      };
    } | null;
    readonly promptVersions: {
      readonly author: string;
      readonly critic: string;
    } | null;
    readonly summary: {
      readonly findings: number;
      readonly blocking: number;
      readonly warnings: number;
      readonly open: number;
      readonly decisions: Record<string, never>;
      readonly categories: Record<string, never>;
      readonly coverage?: {
        readonly requirements: {
          readonly covered: number;
          readonly total: number;
        };
        readonly responsibilities?: {
          readonly covered: number;
          readonly total: number;
        };
      };
    };
    readonly coverage: readonly ({
      readonly requirementId: string;
      readonly text?: string;
      readonly kind?: string;
      readonly status?: string;
      readonly rationale?: string;
      readonly evidence: readonly ({
        readonly source?: string;
        readonly lineStart?: number;
        readonly lineEnd?: number;
        readonly grade?: string;
      })[];
    })[];
    readonly rounds: readonly ({
      readonly number: number;
      readonly state: string;
      readonly findings: number;
      readonly blocking: number;
      readonly gone: number;
      readonly goneTextUnchanged?: number;
    })[];
    readonly findings: readonly ({
      readonly round: number;
      readonly id: string;
      readonly severity: string;
      readonly category: string;
      readonly code: string;
      readonly message: string;
      readonly decision: "pending" | "accepted" | "rejected" | "deferred" | "overridden";
      readonly requirementId?: string;
      readonly sectionId?: string;
      readonly claimId?: string;
      readonly change: "new" | "carried";
      readonly followUp?: "raised-again" | "text-changed" | "text-unchanged" | "not-raised";
    })[];
    readonly cvSelection?: {
      readonly status: "selected";
      readonly ledger: {
        readonly id: string;
        readonly version: number;
      };
      readonly roleOrder: readonly (string)[];
      readonly items: readonly ({
        readonly entryId: string;
        readonly subjectId: string;
        readonly tier: "must-include" | "should-include" | "cut";
        readonly supports: readonly (string)[];
        readonly partlySupports: readonly (string)[];
        readonly reason: string;
      })[];
      readonly unansweredRequirementIds: readonly (string)[];
    } | {
      readonly status: "none";
      readonly reason: "no-profile" | "no-requirements" | "no-ledger" | "stale-ledger" | "storage-unavailable" | "failed";
    };
  };
  "GrantedCredits": {
    readonly grant: {
      readonly sequence: number;
      readonly credits: number;
      readonly reason: string;
      readonly expiresAt: string;
    };
    readonly balance: ApiSchemas["CreditBalance"];
  };
  "Health": {
    readonly status: "ok";
    readonly version?: string;
    readonly releasedOn?: string;
  };
  "HelpGuide": {
    readonly language: "en" | "fr";
    readonly intro: string;
    readonly query: string | null;
    readonly sections: readonly (ApiSchemas["HelpGuideSection"])[];
  };
  "HelpGuideSection": {
    readonly id: string;
    readonly title: string;
    readonly paragraphs: readonly (string)[];
  };
  "InterviewDetails": {
    readonly stage: "screen" | "technical" | "manager" | "case" | "combined" | "final";
    readonly depth: "essential" | "extensive";
    readonly scheduled_at?: string;
    readonly length_minutes?: number;
    readonly format?: "video" | "phone" | "onsite";
    readonly interviewer_role?: string;
    readonly language?: string;
    readonly topics?: readonly ("salary" | "availability" | "remote-and-travel" | "language" | "career-gap" | "departure" | "management" | "unused-technology")[];
    readonly other_topics?: readonly (string)[];
    readonly notes?: string;
    readonly never_say?: readonly (string)[];
  };
  "InterviewDetailsInput": {
    readonly stage: "screen" | "technical" | "manager" | "case" | "combined" | "final";
    readonly depth: "essential" | "extensive";
    readonly scheduled_at?: string;
    readonly length_minutes?: number;
    readonly format?: "video" | "phone" | "onsite";
    readonly interviewer_role?: string;
    readonly language?: string;
    readonly topics?: readonly ("salary" | "availability" | "remote-and-travel" | "language" | "career-gap" | "departure" | "management" | "unused-technology")[];
    readonly other_topics?: readonly (string)[];
    readonly notes?: string;
    readonly never_say?: readonly (string)[];
  };
  "InterviewGuideRequestInput": {
    readonly details: ApiSchemas["InterviewDetailsInput"];
    readonly model?: "claude-sonnet-5-5" | "claude-haiku-5-5";
    readonly research: "approved" | "skip";
    readonly parts?: readonly ("context" | "story" | "practice")[];
    readonly based_on?: string;
  };
  "InterviewGuideResearching": {
    readonly status: "researching";
    readonly research: {
      readonly status: "pending";
    };
  };
  "IssuedAgentToken": {
    readonly id: string;
    readonly label: string;
    readonly scopes: readonly ("journal" | "applications:read" | "jobs:write" | "drafts:read" | "runs:start" | "evidence:write" | "profile:suggest" | "review:read" | "review:decide" | "cv:write")[];
    readonly created_at: string;
    readonly expires_at: string;
    readonly revoked_at?: string;
    readonly active: boolean;
    readonly monthly_cap_usd?: number;
    readonly spent_this_month_usd?: number;
    readonly token: string;
  };
  "JobAdInstructions": {
    readonly instructions: readonly ({
      readonly text: string;
      readonly words: readonly (string)[];
      readonly hidden: boolean;
    })[];
  };
  "KnowledgeBase": {
    readonly id: string;
    readonly displayName: string;
    readonly description: string;
    readonly state: string;
    readonly createdAt: string;
    readonly archivedAt: string | null;
  };
  "KnowledgeSource": {
    readonly id: string;
    readonly knowledgeBaseId: string;
    readonly displayName: string;
    readonly kind: string;
    readonly versionId: string;
    readonly mediaType: string;
    readonly sizeBytes: number;
    readonly checksum: string;
    readonly createdAt: string;
    readonly previousVersions?: readonly ({
      readonly versionId: string;
      readonly sizeBytes: number;
      readonly createdAt: string;
    })[];
    readonly screening?: ApiSchemas["ScreeningOutcome"];
  };
  "Me": {
    readonly kind: "owner";
  } | {
    readonly kind: "member";
    readonly organisationId: string;
    readonly memberId: string;
    readonly role: "owner" | "admin" | "member";
    readonly email?: string;
    readonly operator?: true;
    readonly operatorRole?: true;
    readonly organisationName?: string;
    readonly plan?: {
      readonly candidateRecords: number | null;
      readonly seats: number | null;
    };
  };
  "MemberApprovalEmail": {
    readonly enabled: boolean;
  };
  "MemberCredits": {
    readonly organisationId: string;
    readonly planId: string;
    readonly entitlements: {
      readonly modelTiers: readonly ("premium" | "standard" | "economy")[];
      readonly runsPerDay: number | null;
      readonly concurrentRuns: number | null;
      readonly modelCallsPerDay: number | null;
      readonly seats: number | null;
      readonly candidateRecords: number | null;
    };
    readonly periodStart: string | null;
    readonly periodEnd: string | null;
    readonly unlimited: boolean;
    readonly allowance: number | null;
    readonly used: number;
    readonly reserved: number;
    readonly grantsRemaining: number;
    readonly remaining: number | null;
    readonly warning: boolean;
    readonly creditPacks: readonly ({
      readonly id: "pack-1" | "pack-5";
      readonly credits: number;
      readonly priceEurCents: number;
    })[];
  };
  "MemberDisplayPreference": {
    readonly mode: "guided" | "standard" | "everything" | null;
    readonly guideHidden: boolean;
  };
  "MemberScreenLanguage": {
    readonly language: "en" | "fr" | null;
  };
  "ModelCatalog": {
    readonly models: readonly (ApiSchemas["CatalogModel"])[];
    readonly presets: readonly (ApiSchemas["CatalogPreset"])[];
    readonly defaultPresetId: string;
    readonly localModels: readonly (string)[];
  };
  "MonthUsage": {
    readonly calls: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly estimatedUsd: number;
    readonly unpricedCalls: number;
    readonly lines: readonly (ApiSchemas["UsageLine"])[];
    readonly month: string;
  };
  "OpenedSharedReview": {
    readonly review: ApiSchemas["SharedReview"];
    readonly copiedAt: string;
    readonly expiresAt: string;
  };
  "OperatorRunTrace": {
    readonly organisation_id: string;
    readonly run_id: string;
    readonly workspace_id: string;
    readonly request_id: string | null;
    readonly spans: readonly (ApiSchemas["RunSpan"])[];
  };
  "Opportunity": {
    readonly workspaceId: string;
    readonly checksum: string;
    readonly brief: {
      readonly schemaVersion: 1;
      readonly id: string;
      readonly version: number;
      readonly priorVersion: number | null;
      readonly status: "draft" | "reviewed";
      readonly createdAt: string;
      readonly reviewedAt: string | null;
      readonly sources: readonly ({
        readonly id: string;
        readonly classification: "job-posting" | "social-announcement" | "company-context" | "candidate-instruction" | "candidate-provided-fact";
        readonly status: "available" | "inaccessible" | "unsupported" | "failed" | "partial" | "stale";
        readonly provenance: {
          readonly kind: "approved-url";
          readonly originalUrl: string;
          readonly finalUrl?: string;
          readonly capturedAt: string;
          readonly contentChecksum: string | null;
          readonly textOrigin?: "job-posting-json-ld";
        } | {
          readonly kind: "local-file";
          readonly displayName: string;
          readonly capturedAt: string;
          readonly checksum: string | null;
          readonly textOrigin?: "job-posting-json-ld";
        } | {
          readonly kind: "pasted-content";
          readonly capturedAt: string;
          readonly checksum: string | null;
        } | {
          readonly kind: "candidate-input";
          readonly capturedAt: string;
          readonly checksum: string | null;
        };
      })[];
      readonly role: {
        readonly value: string;
        readonly sourceIds: readonly (string)[];
      } | null;
      readonly employer: {
        readonly value: string;
        readonly sourceIds: readonly (string)[];
      } | null;
      readonly location?: {
        readonly value: string;
        readonly sourceIds: readonly (string)[];
      } | null;
      readonly responsibilities: readonly ({
        readonly id: string;
        readonly text: string;
        readonly sourceIds: readonly (string)[];
        readonly excerpt?: string;
      })[];
      readonly requirements: readonly ({
        readonly id: string;
        readonly text: string;
        readonly priority: "critical" | "high" | "medium" | "low";
        readonly sourceIds: readonly (string)[];
        readonly excerpt?: string;
      })[];
      readonly priorities: readonly ({
        readonly id: string;
        readonly text: string;
        readonly sourceIds: readonly (string)[];
      })[];
      readonly candidateInstructions: {
        readonly tone: {
          readonly value: string;
          readonly sourceIds: readonly (string)[];
        } | null;
        readonly applicationGoal: {
          readonly value: string;
          readonly sourceIds: readonly (string)[];
        } | null;
        readonly forbiddenLanguage: readonly ({
          readonly value: string;
          readonly sourceIds: readonly (string)[];
        })[];
        readonly focusAreas: readonly ({
          readonly value: string;
          readonly sourceIds: readonly (string)[];
        })[];
      };
      readonly issues: readonly ({
        readonly id: string;
        readonly code: "inaccessible-source" | "unsupported-source" | "fetch-failure" | "extraction-failure" | "duplicate-source" | "contradiction" | "stale-source" | "partial-fetch";
        readonly status: "open" | "acknowledged" | "resolved";
        readonly severity: "error" | "warning";
        readonly message: string;
        readonly sourceIds: readonly (string)[];
      })[];
      readonly jobReading?: {
        readonly sentences: readonly ({
          readonly id: string;
          readonly sourceId: string;
          readonly text: string;
          readonly class: "responsibility" | "must-have" | "nice-to-have" | "context" | "not-a-requirement";
        })[];
        readonly mission: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly sourceIds: readonly (string)[];
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly sentenceIds: readonly (string)[];
        };
        readonly seniority: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly sourceIds: readonly (string)[];
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly sentenceIds: readonly (string)[];
        } | null;
        readonly scope: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly sourceIds: readonly (string)[];
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly sentenceIds: readonly (string)[];
        } | null;
        readonly domain: {
          readonly basis: "quoted";
          readonly value: string;
          readonly excerpt: string;
          readonly sourceIds: readonly (string)[];
        } | {
          readonly basis: "inferred";
          readonly value: string;
          readonly sentenceIds: readonly (string)[];
        } | null;
        readonly requirementReasons: readonly ({
          readonly requirementId: string;
          readonly excerpt: string;
          readonly sourceIds: readonly (string)[];
        })[];
        readonly impliedExpectations: readonly ({
          readonly id: string;
          readonly text: string;
          readonly sentenceIds: readonly (string)[];
        })[];
      };
    };
    readonly screening?: ApiSchemas["OpportunityScreening"];
    readonly extraction?: "pending" | "failed" | "limited";
  };
  "OpportunityScreening": {
    readonly verdict: "clear" | "flagged" | "unscreened";
    readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
    readonly sources: readonly ({
      readonly resultId: string;
      readonly verdict: "clear" | "flagged" | "unscreened";
      readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
      readonly sourceId: string;
    })[];
  };
  "OpportunityVersions": {
    readonly versions: readonly ({
      readonly version: number;
      readonly status: string;
      readonly createdAt: string;
      readonly reviewedAt: string | null;
    })[];
  };
  "OrganisationCredits": {
    readonly organisationId: string;
    readonly assignment: ApiSchemas["PlanAssignment"] | null;
    readonly entitlements: {
      readonly creditsPerPeriod: number | null;
      readonly creditPeriodMonths: number;
      readonly modelTiers: readonly ("premium" | "standard" | "economy")[];
      readonly seats: number | null;
      readonly candidateRecords: number | null;
      readonly runsPerDay: number | null;
      readonly concurrentRuns: number | null;
      readonly modelCallsPerDay: number | null;
      readonly features: {
        readonly provenanceReport: boolean;
        readonly runComparison: boolean;
        readonly byok: boolean;
        readonly sso: boolean;
        readonly retentionControls: boolean;
      };
    } | null;
    readonly balance: ApiSchemas["CreditBalance"];
  };
  "OrganisationMember": {
    readonly memberId: string;
    readonly email: string;
    readonly role: "owner" | "admin" | "member";
    readonly status: "invited" | "active";
    readonly invitedAt: string;
    readonly activatedAt?: string;
  };
  "OrganisationMembers": {
    readonly organisationId: string;
    readonly members: readonly (ApiSchemas["OrganisationMember"])[];
  };
  "OwnerTokenProof": {
    readonly proof: string;
  };
  "OwnerTokenProofRequestInput": {
    readonly challenge: string;
  };
  "PaymentEventReceipt": {
    readonly received: true;
    readonly outcome: "granted" | "already_granted" | "refunded" | "already_refunded" | "ignored";
  };
  "PlanAssignment": {
    readonly planId: string;
    readonly catalogVersion: number;
    readonly overrides: {
      readonly creditsPerPeriod?: number | null;
      readonly creditPeriodMonths?: number;
      readonly modelTiers?: readonly ("premium" | "standard" | "economy")[];
      readonly seats?: number | null;
      readonly candidateRecords?: number | null;
      readonly runsPerDay?: number | null;
      readonly concurrentRuns?: number | null;
      readonly modelCallsPerDay?: number | null;
      readonly features?: {
        readonly provenanceReport?: boolean;
        readonly runComparison?: boolean;
        readonly byok?: boolean;
        readonly sso?: boolean;
        readonly retentionControls?: boolean;
      };
    };
    readonly seats: number | null;
    readonly periodStart: string;
    readonly assignedAt: string;
  };
  "PreferenceSuggestion": {
    readonly id: string;
    readonly kind: "forbidden-term" | "section-order";
    readonly term?: string;
    readonly sectionOrder?: readonly (string)[];
    readonly occurrences: number;
    readonly applications: number;
    readonly reason: string;
  };
  "PreparedInviteSignIns": {
    readonly passwordEmails: number;
    readonly existing: number;
    readonly failed: number;
  };
  "ProjectCardResult": {
    readonly card_id?: string;
    readonly status: "pending" | "duplicate" | "previously_discarded" | "validated";
    readonly duplicate_of?: string;
    readonly possible_duplicate_of: readonly (string)[];
    readonly screening?: "clear" | "flagged" | "unscreened";
    readonly review_url?: string;
    readonly message: string;
  };
  "QuarantinedMaterial": {
    readonly resultId: string;
    readonly verdict: "clear" | "flagged" | "unscreened";
    readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
    readonly kind: "job-source";
    readonly briefId: string;
    readonly sourceId: string;
  } | {
    readonly resultId: string;
    readonly verdict: "clear" | "flagged" | "unscreened";
    readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
    readonly kind: "knowledge-source-version";
    readonly knowledgeBaseId: string;
    readonly sourceId: string;
    readonly sourceVersionId: string;
  };
  "RecordAssignment": {
    readonly memberId: string;
    readonly email: string;
    readonly role: "owner" | "admin" | "member";
    readonly status: "invited" | "active";
    readonly assignedAt: string;
    readonly workspaceId: string;
  };
  "RecordMember": {
    readonly memberId: string;
    readonly email: string;
    readonly role: "owner" | "admin" | "member";
    readonly status: "invited" | "active";
    readonly assignedAt: string;
  };
  "RecordMembers": {
    readonly workspaceId: string;
    readonly members: readonly (ApiSchemas["RecordMember"])[];
  };
  "RecordName": {
    readonly id: string;
    readonly name: string;
  };
  "ResearchBrief": {
    readonly id: string;
    readonly application_id: string;
    readonly queries: readonly (string)[];
    readonly from_date: string;
    readonly sources: readonly (ApiSchemas["ResearchSource"])[];
    readonly findings: readonly (ApiSchemas["ResearchFinding"])[];
    readonly dropped: {
      readonly flagged: number;
      readonly outdated: number;
    };
    readonly search_provider: string;
    readonly model: {
      readonly provider: string;
      readonly model: string;
    };
    readonly cost_usd: number;
    readonly created_at: string;
  };
  "ResearchBriefList": {
    readonly briefs: readonly (ApiSchemas["ResearchBrief"])[];
  };
  "ResearchFinding": {
    readonly id: string;
    readonly text: string;
    readonly source_ids: readonly (string)[];
  };
  "ResearchRunState": {
    readonly status: "none" | "pending" | "done" | "failed";
    readonly outcome?: "researched" | "missing" | "no-employer" | "consent-required" | "record-erased" | "unavailable";
    readonly brief_id?: string;
  };
  "ResearchSource": {
    readonly id: string;
    readonly kind: "upload" | "company-page" | "web-result";
    readonly url?: string;
    readonly title: string;
    readonly excerpt: string;
    readonly published_on?: string;
    readonly topic?: "company" | "news" | "role" | "field" | "process" | "salary";
    readonly reliability?: "primary" | "press" | "weak";
  };
  "ResearchStartInput": {
    readonly approved: true;
    readonly window_months?: number;
  };
  "ReviewDraft": {
    readonly id: string;
    readonly version: number;
    readonly createdAt: string;
    readonly sections: readonly ({
      readonly id: string;
      readonly title: string;
      readonly kind: string;
      readonly blocks: readonly ({
        readonly id: string;
        readonly type: string;
        readonly text: string;
        readonly edited: boolean;
        readonly claimIds: readonly (string)[];
        readonly added?: {
          readonly additionId: string;
          readonly afterBlockId?: string;
          readonly profileId?: string;
          readonly entryId?: string;
        };
      })[];
    })[];
    readonly claims: readonly ({
      readonly id: string;
      readonly text: string;
      readonly status: string;
      readonly substantive: boolean;
      readonly evidence: readonly ({
        readonly sourcePath: string;
        readonly locator?: string;
        readonly excerpt: string;
      })[];
    })[];
  };
  "ReviewFinding": {
    readonly id: string;
    readonly code: string;
    readonly category: string;
    readonly severity: string;
    readonly message: string;
    readonly decision: "pending" | "accepted" | "rejected" | "deferred" | "overridden";
    readonly claimId?: string;
    readonly sectionId?: string;
    readonly requirement?: {
      readonly id: string;
      readonly text?: string;
    };
  };
  "ReviewShare": {
    readonly token: string;
    readonly audience: "selected" | "all";
    readonly emails: readonly (string)[];
    readonly options: {
      readonly contactDetails: boolean;
      readonly evidenceQuotes: boolean;
      readonly decisions: boolean;
    };
    readonly version: number;
    readonly copiedAt: string;
    readonly expiresAt: string;
  };
  "ReviewShareState": {
    readonly share: ApiSchemas["ReviewShare"] | null;
    readonly currentVersion: number | null;
  };
  "ReviewState": {
    readonly workspaceId: string;
    readonly runId: string;
    readonly state: string;
  };
  "Run": {
    readonly runId: string;
    readonly workspaceId: string;
    readonly state: string;
    readonly round: number;
    readonly currentStep: "author" | "critic" | "revision" | null;
    readonly approval: "pending" | "approved" | "rejected";
    readonly totalCostUsd: number;
    readonly routes: readonly ({
      readonly step: "author" | "critic" | "revision";
      readonly route: string;
      readonly fallback?: {
        readonly from: string;
        readonly cause: string;
      };
    })[];
    readonly findingCount: number;
    readonly blockingFindingCount: number;
    readonly reviewFindingCount: number;
    readonly hasDraft: boolean;
    readonly startedAt: string;
    readonly updatedAt: string;
    readonly lastError: {
      readonly code: string;
      readonly retryable: boolean;
      readonly usageLimitResetsAt: string | null;
      readonly failedCall?: {
        readonly role: "author" | "critic";
        readonly company: string;
        readonly model: string;
        readonly route: string | null;
        readonly status: number | null;
        readonly providerErrorType: string | null;
        readonly providerErrorCode: string | null;
        readonly rateLimit: string | null;
        readonly retryAfterSeconds: number | null;
      };
      readonly failureStage: "transport-parsing" | "response-schema-validation" | "artifact-schema-validation" | "factual-invariant-rejection" | "output-token-budget-exceeded" | null;
      readonly diagnostics: readonly ({
        readonly code: string;
        readonly path: string;
      })[];
      readonly diagnosticCounts: readonly ({
        readonly code: string;
        readonly count: number;
      })[];
    } | null;
  };
  "RunEstimate": {
    readonly credits: number;
    readonly estimateVersion: number;
    readonly basis: {
      readonly base: number;
      readonly premium: boolean;
      readonly highReasoning: boolean;
      readonly roundBlocks: number;
    };
    readonly maxRounds: number;
    readonly authorTier: "premium" | "standard" | "economy";
    readonly criticTier: "premium" | "standard" | "economy";
    readonly plan?: {
      readonly allowed: boolean;
      readonly code: "plan_required" | "model_tier_not_in_plan" | null;
      readonly role?: "author" | "critic";
      readonly tier?: "premium" | "standard" | "economy";
    };
    readonly runsToday?: {
      readonly used: number;
      readonly limit: number | null;
      readonly resetsAt: string;
    };
    readonly writerRecall?: {
      readonly authorModelId: string;
      readonly criticModelId: string;
      readonly rounds: number;
      readonly authorPromptVersion?: string;
      readonly criticPromptVersion?: string;
      readonly date: string;
      readonly recalled: number;
      readonly total: number;
      readonly recallPercent: number;
      readonly barPercent: number;
      readonly differs: readonly ("critic" | "rounds")[];
      readonly alternativeAuthorModelIds: readonly (string)[];
    };
    readonly forecast?: {
      readonly revisionLikely: boolean;
      readonly lowUsd?: number;
      readonly highUsd?: number;
    };
    readonly careerProfile?: {
      readonly version: number;
      readonly used: boolean;
      readonly newSourceCount: number;
      readonly changedSourceCount: number;
      readonly removedSourceCount: number;
    };
    readonly balance?: {
      readonly unlimited: boolean;
      readonly remaining: number | null;
      readonly sufficient: boolean;
    };
    readonly agentSpend?: {
      readonly monthlyCapUsd: number;
      readonly spentThisMonthUsd: number;
      readonly remainingUsd: number;
      readonly runReservesUsd: number;
      readonly draftReservesUsd: number;
    };
  };
  "RunExport": {
    readonly id: string;
    readonly runId: string;
    readonly format: string;
    readonly mimeType: string;
    readonly createdAt: string;
    readonly checksum: string;
    readonly sizeBytes: number;
    readonly artifactVersion?: number;
    readonly templateId?: string;
    readonly fileName: string;
  };
  "RunExports": {
    readonly exports: readonly (ApiSchemas["RunExport"])[];
  };
  "RunRecord": {
    readonly runId: string;
    readonly applicationPlan: {
      readonly plan: {
        readonly themes: readonly ({
          readonly title: string;
          readonly rationale: string;
          readonly requirementIds: readonly (string)[];
          readonly evidenceChunkIds: readonly (string)[];
          readonly gap: boolean;
        })[];
        readonly leads: {
          readonly summaryAngle: string;
          readonly coreAreas: readonly ({
            readonly text: string;
            readonly themeRank: number;
          })[];
        };
        readonly cuts: readonly ({
          readonly action: "drop" | "compress";
          readonly target: string;
          readonly reason: string;
        })[];
      };
      readonly review: {
        readonly verdict: "accept" | "revise";
        readonly points: readonly ({
          readonly text: string;
          readonly themeRank: number | null;
        })[];
      } | null;
      readonly revised: boolean;
    } | null;
    readonly rounds: readonly ({
      readonly number: number;
      readonly state: string;
      readonly findings: readonly ({
        readonly id: string;
        readonly code: string;
        readonly category: string;
        readonly severity: string;
        readonly message: string;
        readonly decision: "pending" | "accepted" | "rejected" | "deferred" | "overridden";
        readonly requirementId?: string;
        readonly sectionId?: string;
        readonly claimId?: string;
      })[];
    })[];
    readonly promptVersions: {
      readonly author: string;
      readonly critic: string;
    } | null;
    readonly writerCalls: readonly ({
      readonly round: number;
      readonly step: "author" | "revision";
      readonly status: string;
      readonly attempt?: number;
      readonly revisionMode?: string;
      readonly draftSizes?: {
        readonly proposedSections: number;
        readonly proposedBlocks: number;
        readonly keptSections: number;
        readonly keptBlocks: number;
        readonly removedBlocks: number;
        readonly shortenedBlocks: number;
        readonly omittedRequiredSections: number;
        readonly revisedRejectedProposal: boolean;
      };
      readonly diagnosticCounts?: readonly ({
        readonly code: string;
        readonly count: number;
      })[];
    })[];
    readonly cvSelection?: {
      readonly status: "selected";
      readonly selection: {
        readonly schemaVersion: 1;
        readonly createdAt: string;
        readonly ledger: {
          readonly id: string;
          readonly version: number;
        };
        readonly roles: readonly ({
          readonly subjectId: string;
          readonly role?: string;
          readonly employer?: string;
          readonly dates?: string;
          readonly undated: boolean;
        })[];
        readonly items: readonly ({
          readonly entryId: string;
          readonly subjectId: string;
          readonly tier: "must-include" | "should-include" | "cut";
          readonly answers: readonly ({
            readonly requirementId: string;
            readonly support: "supports" | "partly-supports";
          })[];
          readonly reason: string;
        })[];
        readonly unansweredRequirementIds: readonly (string)[];
        readonly uncheckedEntryIds?: readonly (string)[];
      };
    } | {
      readonly status: "none";
      readonly reason: "no-profile" | "no-requirements" | "no-ledger" | "stale-ledger" | "storage-unavailable" | "failed";
      readonly failure?: {
        readonly step: "reading" | "grading" | "choosing";
        readonly error: string;
      };
    };
    readonly inputFingerprint?: {
      readonly context: Record<string, never>;
      readonly models: {
        readonly author: {
          readonly modelId: string;
          readonly promptTemplateVersion: string;
          readonly profileId?: string;
          readonly profileVersion?: number;
          readonly effort?: string;
          readonly thinking?: string;
          readonly maxOutputTokens?: number;
        };
        readonly critic: {
          readonly modelId: string;
          readonly promptTemplateVersion: string;
          readonly profileId?: string;
          readonly profileVersion?: number;
          readonly effort?: string;
          readonly thinking?: string;
          readonly maxOutputTokens?: number;
        };
      };
      readonly calls: readonly ({
        readonly round: number;
        readonly step: string;
        readonly status: string;
        readonly attempt?: number;
        readonly inputTokens: number;
        readonly outputTokens: number;
        readonly cachedInputTokens?: number;
        readonly evidenceChunks?: number;
        readonly evidence?: string;
      })[];
    };
  };
  "RunRequirementEvidence": {
    readonly runId: string;
    readonly mode: "semantic" | "keyword";
    readonly reason?: string;
    readonly modelId?: string;
    readonly chunkCount: number;
    readonly grading?: "graded" | "failed";
    readonly requirements: readonly ({
      readonly requirementId: string;
      readonly text?: string;
      readonly candidates: readonly ({
        readonly chunkId: string;
        readonly origin: "semantic" | "keyword" | "both";
        readonly score?: number;
        readonly source?: string;
        readonly lineStart?: number;
        readonly lineEnd?: number;
        readonly grade?: "supports" | "partly-supports" | "does-not-support";
      })[];
    })[];
  };
  "RunReview": {
    readonly run: ApiSchemas["Run"];
    readonly draft: ApiSchemas["ReviewDraft"] | null;
    readonly findings: readonly (ApiSchemas["ReviewFinding"])[];
    readonly independentReview: {
      readonly authorLineage: string;
      readonly criticLineage: string;
      readonly lineagesDistinct: boolean;
      readonly required: boolean;
      readonly overrideRationale?: string;
    } | null;
    readonly readiness: {
      readonly status: string;
      readonly ready: boolean;
      readonly stopReason: string;
      readonly scores: readonly ({
        readonly dimension: string;
        readonly score: number;
        readonly threshold: number;
        readonly meets: boolean;
      })[];
    } | null;
    readonly approvalCheck: {
      readonly applicationReady: boolean;
      readonly blockers: readonly (string)[];
    } | null;
    readonly candidateDirection: string | null;
    readonly extraRound?: {
      readonly credits: number;
    } | null;
  };
  "RunSpan": {
    readonly span_id: string;
    readonly parent_span_id: string | null;
    readonly name: "invoke_workflow" | "invoke_agent" | "retrieve_evidence" | "evaluate_run" | "call_model" | "run_phase";
    readonly started_at: string;
    readonly ended_at: string | null;
    readonly status: "ok" | "error" | null;
    readonly attributes: Record<string, never>;
  };
  "RunUsage": {
    readonly calls: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly estimatedUsd: number;
    readonly unpricedCalls: number;
    readonly lines: readonly (ApiSchemas["UsageLine"])[];
    readonly runId: string;
    readonly workspaceId: string;
  };
  "ScreeningOutcome": {
    readonly resultId: string;
    readonly verdict: "clear" | "flagged" | "unscreened";
    readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
  };
  "ScreeningRelease": {
    readonly resultId: string;
    readonly memberId: string;
    readonly reason: string;
    readonly releasedAt: string;
  };
  "ScreeningStatus": {
    readonly resultId: string;
    readonly verdict: "clear" | "flagged" | "unscreened";
    readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
    readonly kind: "job-source";
    readonly briefId: string;
    readonly sourceId: string;
    readonly quarantined: boolean;
    readonly release?: {
      readonly memberId: string;
      readonly releasedAt: string;
      readonly reason?: string;
    };
  } | {
    readonly resultId: string;
    readonly verdict: "clear" | "flagged" | "unscreened";
    readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
    readonly kind: "knowledge-source-version";
    readonly knowledgeBaseId: string;
    readonly sourceId: string;
    readonly sourceVersionId: string;
    readonly quarantined: boolean;
    readonly release?: {
      readonly memberId: string;
      readonly releasedAt: string;
      readonly reason?: string;
    };
  };
  "ScreeningStatusList": {
    readonly statuses: readonly (ApiSchemas["ScreeningStatus"])[];
  };
  "SensitivityRule": {
    readonly id: string;
    readonly tier: "normal" | "sensitive" | "never-share";
    readonly match: ApiSchemas["SensitivityRuleMatch"];
  };
  "SensitivityRuleMatch": {
    readonly kind: "heading-contains";
    readonly text: string;
  } | {
    readonly kind: "heading-path";
    readonly path: readonly (string)[];
  };
  "SensitivityRuleMatchInput": {
    readonly kind: "heading-contains";
    readonly text: string;
  } | {
    readonly kind: "heading-path";
    readonly path: readonly (string)[];
  };
  "SensitivityRules": {
    readonly knowledgeBaseId: string;
    readonly version: number;
    readonly createdAt: string | null;
    readonly rules: readonly (ApiSchemas["SensitivityRule"])[];
  };
  "ServiceNotice": {
    readonly kind: "maintenance";
    readonly startsAt: string;
    readonly endsAt: string;
    readonly readOnly: boolean;
    readonly state: "upcoming" | "ongoing" | "overrunning";
  };
  "ServiceNoticeResponse": {
    readonly notice: ApiSchemas["ServiceNotice"] | null;
  };
  "SharedReview": {
    readonly candidateName: string | null;
    readonly job: string | null;
    readonly version: number;
    readonly shows: {
      readonly contactDetails: boolean;
      readonly evidenceQuotes: boolean;
      readonly decisions: boolean;
    };
    readonly sections: readonly ({
      readonly id: string;
      readonly title: string;
      readonly kind: string;
      readonly blocks: readonly ({
        readonly id: string;
        readonly type: string;
        readonly text: string;
        readonly quotes?: readonly (string)[];
      })[];
    })[];
    readonly findings: readonly ({
      readonly id: string;
      readonly code: string;
      readonly severity: string;
      readonly message: string;
      readonly sectionId?: string;
      readonly requirement?: string;
      readonly decision?: string;
      readonly reason?: string;
    })[];
  };
  "SignedUp": {
    readonly organisationId: string;
    readonly memberId: string;
    readonly role: "owner";
  };
  "SpeechModelManifest": {
    readonly available: boolean;
    readonly model: string;
    readonly revision: string;
    readonly dtype: string;
    readonly license: string;
    readonly base: string;
    readonly files: readonly ({
      readonly path: string;
      readonly sizeBytes: number;
      readonly sha256: string;
    })[];
  };
  "SupportReply": {
    readonly conversation_id: string;
    readonly mode: "assistant" | "guide_search";
    readonly outcome: "answered" | "refused" | "needs_person" | null;
    readonly reason: "disabled" | "member_rate" | "member_limit" | "cost_cap" | "question_too_long" | "model_failed" | "no_answer" | null;
    readonly text: string | null;
    readonly sections: readonly ({
      readonly id: "evidence" | "job" | "draft" | "review" | "prepare" | "display" | "agents" | "assistant-apps" | "credits" | "privacy" | "problems" | "connect-agent" | "agent-permissions" | "agent-notices" | "how-it-works" | "private-sections" | "data-download" | "self-hosted";
      readonly title: string;
      readonly paragraphs: readonly (string)[];
    })[];
    readonly ticket_id: string | null;
  };
  "UnscreenedMaterial": {
    readonly kind: "job-source";
    readonly briefId: string;
    readonly sourceId: string;
  } | {
    readonly kind: "knowledge-source-version";
    readonly knowledgeBaseId: string;
    readonly sourceId: string;
    readonly sourceVersionId: string;
  };
  "UsageFunnel": {
    readonly weeks: readonly ({
      readonly weekStart: string;
      readonly signUps: number;
      readonly firsts: {
        readonly signedIn: number;
        readonly evidence: number;
        readonly briefReviewed: number;
        readonly draftFinished: number;
        readonly approved: number;
        readonly exported: number;
        readonly prepared: number;
      };
      readonly activeOrganisations: number;
    })[];
    readonly cohort: readonly ({
      readonly step: "signedIn" | "evidence" | "briefReviewed" | "draftFinished" | "approved" | "exported" | "prepared";
      readonly reached: number;
      readonly fromPrevious: number | null;
    })[];
    readonly organisations: number;
  };
  "UsageLine": {
    readonly company: string;
    readonly model: string;
    readonly route: string | null;
    readonly calls: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly estimatedUsd: number;
    readonly unpricedCalls: number;
  };
  "WorkJournalIntake": {
    readonly enabled: boolean;
    readonly accepts_without_pull_request: boolean;
    readonly changed_at?: string;
    readonly agent_tokens: boolean;
  };
  "WorkJournalNoteList": {
    readonly notes?: readonly ({
      readonly id: string;
      readonly title: string;
      readonly period: {
        readonly start: string;
        readonly end?: string;
      };
      readonly project: string;
      readonly technologies: readonly (string)[];
      readonly category: "feature" | "integration" | "payments" | "infrastructure" | "data" | "security" | "performance" | "migration" | "release" | "incident" | "design" | "other";
      readonly status: "pending" | "approved" | "merged" | "discarded";
      readonly kind?: "note" | "project";
      readonly created_at: string;
    })[];
    readonly full?: readonly ({
      readonly id: string;
      readonly tenant_id: string;
      readonly workspace_id: string;
      readonly status: "pending" | "approved" | "merged" | "discarded";
      readonly content: {
        readonly title: string;
        readonly summary: string;
        readonly period: {
          readonly start: string;
          readonly end?: string;
        };
        readonly project: {
          readonly name: string;
          readonly visibility: "public" | "private" | "unknown";
          readonly repository?: string;
        };
        readonly technologies: readonly (string)[];
        readonly category: "feature" | "integration" | "payments" | "infrastructure" | "data" | "security" | "performance" | "migration" | "release" | "incident" | "design" | "other";
        readonly candidate_role: readonly ("designed" | "implemented" | "directed" | "reviewed")[];
        readonly links: readonly ({
          readonly kind: "pull-request" | "commit" | "issue" | "release" | "document" | "repository" | "website";
          readonly url: string;
        })[];
        readonly metrics: readonly ({
          readonly description: string;
          readonly how_measured?: string;
        })[];
        readonly outcome?: "shipped" | "fixed" | "diagnosed" | "configured" | "decided";
        readonly verified_by?: string;
      };
      readonly dedupe_key: string;
      readonly possible_duplicate_of: readonly (string)[];
      readonly merged_into?: string;
      readonly project_card?: {
        readonly purpose: string;
        readonly role: "sole-author" | "lead" | "contributor";
        readonly contribution: {
          readonly own_commits: number;
          readonly total_commits: number;
          readonly first_commit: string;
          readonly last_commit: string;
          readonly merged_pull_requests?: number;
          readonly other_contributors: number;
        };
        readonly scale: {
          readonly releases?: number;
          readonly stars?: number;
          readonly continuous_integration?: boolean;
          readonly automated_tests?: boolean;
        };
        readonly highlights: readonly ({
          readonly text: string;
          readonly source: string;
        })[];
      };
      readonly approval?: {
        readonly knowledge_base_id: string;
        readonly tier: "normal" | "sensitive" | "never-share";
        readonly source_id?: string;
        readonly approved_at: string;
      };
      readonly screening: {
        readonly verdict: "clear" | "flagged" | "unscreened";
        readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
        readonly screened_at: string;
      };
      readonly edit_count: number;
      readonly agent_token_id?: string;
      readonly amended_by_agent_token_ids?: readonly (string)[];
      readonly created_at: string;
      readonly updated_at: string;
    })[];
    readonly repositories_read?: readonly (string)[];
  };
  "WorkJournalRecordResult": {
    readonly note_id?: string;
    readonly status: "pending" | "amended" | "duplicate" | "previously_discarded" | "validated";
    readonly duplicate_of?: string;
    readonly possible_duplicate_of: readonly (string)[];
    readonly screening?: "clear" | "flagged" | "unscreened";
    readonly review_url?: string;
    readonly message: string;
  };
  "WorkJournalReviewInput": {
    readonly action: "approve";
    readonly knowledge_base_id: string;
    readonly tier?: "normal" | "sensitive" | "never-share";
  } | {
    readonly action: "edit";
    readonly content: {
      readonly title: string;
      readonly summary: string;
      readonly period: {
        readonly start: string;
        readonly end?: string;
      };
      readonly project: {
        readonly name: string;
        readonly visibility: "public" | "private" | "unknown";
        readonly repository?: string;
      };
      readonly technologies: readonly (string)[];
      readonly category: "feature" | "integration" | "payments" | "infrastructure" | "data" | "security" | "performance" | "migration" | "release" | "incident" | "design" | "other";
      readonly candidate_role: readonly ("designed" | "implemented" | "directed" | "reviewed")[];
      readonly links?: readonly ({
        readonly kind: "pull-request" | "commit" | "issue" | "release" | "document" | "repository" | "website";
        readonly url: string;
      })[];
      readonly metrics?: readonly ({
        readonly description: string;
        readonly how_measured?: string;
      })[];
      readonly outcome?: "shipped" | "fixed" | "diagnosed" | "configured" | "decided";
      readonly verified_by?: string;
    };
  } | {
    readonly action: "merge";
    readonly into: string;
    readonly keep_summary?: "into" | "this";
  } | {
    readonly action: "discard";
  };
  "WorkJournalReviewResult": {
    readonly id: string;
    readonly tenant_id: string;
    readonly workspace_id: string;
    readonly status: "pending" | "approved" | "merged" | "discarded";
    readonly content: {
      readonly title: string;
      readonly summary: string;
      readonly period: {
        readonly start: string;
        readonly end?: string;
      };
      readonly project: {
        readonly name: string;
        readonly visibility: "public" | "private" | "unknown";
        readonly repository?: string;
      };
      readonly technologies: readonly (string)[];
      readonly category: "feature" | "integration" | "payments" | "infrastructure" | "data" | "security" | "performance" | "migration" | "release" | "incident" | "design" | "other";
      readonly candidate_role: readonly ("designed" | "implemented" | "directed" | "reviewed")[];
      readonly links: readonly ({
        readonly kind: "pull-request" | "commit" | "issue" | "release" | "document" | "repository" | "website";
        readonly url: string;
      })[];
      readonly metrics: readonly ({
        readonly description: string;
        readonly how_measured?: string;
      })[];
      readonly outcome?: "shipped" | "fixed" | "diagnosed" | "configured" | "decided";
      readonly verified_by?: string;
    };
    readonly dedupe_key: string;
    readonly possible_duplicate_of: readonly (string)[];
    readonly merged_into?: string;
    readonly project_card?: {
      readonly purpose: string;
      readonly role: "sole-author" | "lead" | "contributor";
      readonly contribution: {
        readonly own_commits: number;
        readonly total_commits: number;
        readonly first_commit: string;
        readonly last_commit: string;
        readonly merged_pull_requests?: number;
        readonly other_contributors: number;
      };
      readonly scale: {
        readonly releases?: number;
        readonly stars?: number;
        readonly continuous_integration?: boolean;
        readonly automated_tests?: boolean;
      };
      readonly highlights: readonly ({
        readonly text: string;
        readonly source: string;
      })[];
    };
    readonly approval?: {
      readonly knowledge_base_id: string;
      readonly tier: "normal" | "sensitive" | "never-share";
      readonly source_id?: string;
      readonly approved_at: string;
    };
    readonly screening: {
      readonly verdict: "clear" | "flagged" | "unscreened";
      readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
      readonly screened_at: string;
    };
    readonly edit_count: number;
    readonly agent_token_id?: string;
    readonly amended_by_agent_token_ids?: readonly (string)[];
    readonly created_at: string;
    readonly updated_at: string;
    readonly profile?: {
      readonly status: "added" | "nothing-new" | "no-profile" | "withheld";
      readonly added?: number;
      readonly disagreements?: readonly ({
        readonly found: string;
        readonly profile: string;
      })[];
    };
  };
  "Workspace": {
    readonly id: string;
    readonly language: string;
    readonly requiredSections: readonly (string)[];
    readonly maxRounds: number;
    readonly maxCostUsd?: number;
    readonly maxDurationMs?: number;
    readonly author: {
      readonly company: string;
      readonly model: string;
    };
    readonly critic: {
      readonly company: string;
      readonly model: string;
    };
    readonly fixtureMode: boolean;
    readonly autopilot: boolean;
    readonly knowledgeBaseIds: readonly (string)[];
  };
  "WorkspaceActivityEvent": {
    readonly sequence: number;
    readonly kind: "run_started" | "run_revision_requested" | "run_paused" | "run_resumed" | "run_stopped" | "findings_decided" | "draft_edited" | "run_awaiting_approval" | "run_failed" | "application_added" | "material_drafted";
    readonly actor: {
      readonly kind: "agent" | "service" | "person";
      readonly client_id: string | null;
    };
    readonly run_id: string | null;
    readonly application_id: string | null;
    readonly created_at: string;
  };
  "WorkspaceList": {
    readonly workspaces: readonly ({
      readonly id: string;
      readonly name?: string;
    })[];
  };
  "WritingPolicy": {
    readonly checksum: string;
    readonly version: string;
    readonly createdAt: string;
    readonly priorChecksum: string | null;
    readonly content: string;
  };
  "WritingPolicyTemplate": {
    readonly content: string;
  };
  "WritingPolicyVersion": {
    readonly checksum: string;
    readonly version: string;
    readonly createdAt: string;
    readonly priorChecksum: string | null;
  };
  "WritingSamples": {
    readonly samples: readonly (string)[];
  };
}

export interface ApiOperations {
  "GET /v1/health": {
    readonly response: ApiSchemas["Health"];
  };
  "GET /v1/auth/config": {
    readonly response: ApiSchemas["AuthConfig"];
  };
  "GET /v1/service-notice": {
    readonly response: ApiSchemas["ServiceNoticeResponse"];
  };
  "POST /v1/client-errors": {
    readonly body: {
      readonly kind: "error" | "unhandled_rejection";
      readonly message: string;
      readonly stack?: readonly (string)[];
      readonly route: string;
      readonly build: string;
    };
    readonly response: void;
  };
  "POST /v1/auth/proof": {
    readonly body: ApiSchemas["OwnerTokenProofRequestInput"];
    readonly response: ApiSchemas["OwnerTokenProof"];
  };
  "GET /v1/workspaces": {
    readonly response: ApiSchemas["WorkspaceList"];
  };
  "PUT /v1/workspaces/{workspaceId}/name": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly name: string;
    };
    readonly response: ApiSchemas["RecordName"];
  };
  "GET /v1/workspaces/{workspaceId}/members": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["RecordMembers"];
  };
  "PUT /v1/workspaces/{workspaceId}/members/{memberId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly memberId: string;
    };
    readonly response: ApiSchemas["RecordAssignment"];
  };
  "DELETE /v1/workspaces/{workspaceId}/members/{memberId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly memberId: string;
    };
    readonly response: void;
  };
  "DELETE /v1/workspaces/{workspaceId}": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly confirm: string;
    };
    readonly response: void;
  };
  "PUT /v1/workspaces/{workspaceId}": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly language?: string;
      readonly instructions?: string;
      readonly truthfulnessPolicy?: string;
      readonly author?: {
        readonly company: "anthropic" | "openai" | "local";
        readonly model: string;
      };
      readonly critic?: {
        readonly company: "anthropic" | "openai" | "local";
        readonly model: string;
      };
      readonly maxRounds?: number;
      readonly maxCostUsd?: number;
      readonly maxDurationMs?: number;
      readonly maxWords?: number;
      readonly maxCharacters?: number;
      readonly requiredSections?: readonly (string)[];
      readonly fixtureMode?: boolean;
      readonly autopilot?: boolean;
    };
    readonly response: ApiSchemas["Workspace"];
  };
  "GET /v1/workspaces/{workspaceId}": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["Workspace"];
  };
  "GET /v1/workspaces/{workspaceId}/screening": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["ScreeningStatusList"];
  };
  "POST /v1/workspaces/{workspaceId}/screening/{resultId}/release": {
    readonly path: {
      readonly workspaceId: string;
      readonly resultId: string;
    };
    readonly body: {
      readonly reason: string;
    };
    readonly response: ApiSchemas["ScreeningRelease"];
  };
  "PATCH /v1/workspaces/{workspaceId}/models": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly author: {
        readonly company: "anthropic" | "openai" | "local";
        readonly model: string;
      };
      readonly critic: {
        readonly company: "anthropic" | "openai" | "local";
        readonly model: string;
      };
      readonly independenceOverrideRationale?: string;
    };
    readonly response: ApiSchemas["Workspace"];
  };
  "PUT /v1/workspaces/{workspaceId}/autopilot": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly enabled: boolean;
    };
    readonly response: ApiSchemas["Workspace"];
  };
  "PUT /v1/workspaces/{workspaceId}/budget": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly maxRounds?: number;
      readonly maxCostUsd?: number;
      readonly maxDurationMs?: number;
    };
    readonly response: ApiSchemas["Workspace"];
  };
  "PUT /v1/workspaces/{workspaceId}/knowledge-selection": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly knowledgeBaseIds: readonly (string)[];
      readonly combinationApproved?: boolean;
    };
    readonly response: ApiSchemas["Workspace"];
  };
  "PUT /v1/workspaces/{workspaceId}/writing-policy": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly content: string;
    };
    readonly response: ApiSchemas["WritingPolicy"];
  };
  "GET /v1/workspaces/{workspaceId}/writing-policy": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["WritingPolicy"];
  };
  "GET /v1/writing-policy-template": {
    readonly response: ApiSchemas["WritingPolicyTemplate"];
  };
  "GET /v1/workspaces/{workspaceId}/writing-policy/versions": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: {
      readonly versions: readonly (ApiSchemas["WritingPolicyVersion"])[];
    };
  };
  "GET /v1/workspaces/{workspaceId}/writing-policy/versions/{checksum}": {
    readonly path: {
      readonly workspaceId: string;
      readonly checksum: string;
    };
    readonly response: ApiSchemas["WritingPolicy"];
  };
  "GET /v1/workspaces/{workspaceId}/preference-suggestions": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: {
      readonly suggestions: readonly (ApiSchemas["PreferenceSuggestion"])[];
    };
  };
  "POST /v1/workspaces/{workspaceId}/preference-suggestions/{suggestionId}/accept": {
    readonly path: {
      readonly workspaceId: string;
      readonly suggestionId: string;
    };
    readonly response: {
      readonly accepted: ApiSchemas["PreferenceSuggestion"];
    };
  };
  "POST /v1/workspaces/{workspaceId}/preference-suggestions/{suggestionId}/dismiss": {
    readonly path: {
      readonly workspaceId: string;
      readonly suggestionId: string;
    };
    readonly response: {
      readonly dismissed: string;
    };
  };
  "GET /v1/workspaces/{workspaceId}/writing-samples": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["WritingSamples"];
  };
  "PUT /v1/workspaces/{workspaceId}/writing-samples": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly samples: readonly (string)[];
    };
    readonly response: ApiSchemas["WritingSamples"];
  };
  "GET /v1/workspaces/{workspaceId}/fact-usage": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: {
      readonly usage: ApiSchemas["FactUsage"];
    };
  };
  "PUT /v1/workspaces/{workspaceId}/fact-usage": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly kind: "section";
      readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
      readonly level: "cv" | "interview-only" | "never-say" | null;
    } | {
      readonly kind: "fact";
      readonly key: string;
      readonly level: "cv" | "interview-only" | "never-say" | null;
    };
    readonly response: {
      readonly usage: ApiSchemas["FactUsage"];
    };
  };
  "POST /v1/workspaces/{workspaceId}/career-repositories/reads": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly name: string;
    } | {
      readonly names: readonly (string)[];
    };
    readonly response: ApiSchemas["CareerRepositories"];
  };
  "POST /v1/workspaces/{workspaceId}/career-repositories/facts-removal": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly name: string;
    };
    readonly response: ApiSchemas["CareerRepositories"];
  };
  "GET /v1/workspaces/{workspaceId}/career-repositories": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["CareerRepositories"];
  };
  "PUT /v1/workspaces/{workspaceId}/career-repositories": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly kind: "switch";
      readonly enabled: boolean;
    } | {
      readonly kind: "repository";
      readonly name: string;
      readonly enabled: boolean;
    } | {
      readonly kind: "add";
      readonly address: string;
    };
    readonly response: ApiSchemas["CareerRepositories"];
  };
  "POST /v1/workspaces/{workspaceId}/career-repositories/search": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["CareerRepositories"];
  };
  "GET /v1/workspaces/{workspaceId}/career-certifications": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["CareerCertifications"];
  };
  "PUT /v1/workspaces/{workspaceId}/career-certifications": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly id: string;
      readonly included: boolean;
    };
    readonly response: ApiSchemas["CareerCertifications"];
  };
  "POST /v1/workspaces/{workspaceId}/career-certifications": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: Blob;
    readonly contentType: "application/octet-stream";
    readonly response: ApiSchemas["CareerCertificationsImport"];
  };
  "POST /v1/workspaces/{workspaceId}/career-certifications/entries": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly certifications: readonly ({
        readonly kind: "certification" | "course";
        readonly name: string;
        readonly issuer?: string;
        readonly issuedOn?: string;
        readonly expiresOn?: string;
        readonly url?: string;
        readonly credentialId?: string;
      })[];
    };
    readonly response: ApiSchemas["CareerCertificationsImport"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/suggestions": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly query?: {
      readonly status?: "pending" | "accepted" | "edited" | "rejected" | "stale";
      readonly limit?: number;
    };
    readonly response: ApiSchemas["FactSuggestionList"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/suggestions/accept": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly items: readonly ({
        readonly id: string;
        readonly edit?: {
          readonly kind: "add";
          readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
          readonly subjectId?: string;
          readonly field: string;
          readonly value: string;
        } | {
          readonly kind: "correct";
          readonly value: string;
        } | {
          readonly kind: "retire";
        } | {
          readonly kind: "set-usage";
          readonly usage: "cv" | "interview-only" | "never-say";
        } | {
          readonly kind: "confirm";
        };
      })[];
    };
    readonly response: ApiSchemas["FactSuggestionAcceptResult"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/suggestions/{suggestionId}/reject": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
      readonly suggestionId: string;
    };
    readonly response: void;
  };
  "GET /v1/workspaces/{workspaceId}/agent-profile": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["AgentProfileView"];
  };
  "POST /v1/workspaces/{workspaceId}/agent-profile/suggestions": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly factId?: string;
      readonly change: {
        readonly kind: "add";
        readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
        readonly subjectId?: string;
        readonly field: string;
        readonly value: string;
      } | {
        readonly kind: "correct";
        readonly value: string;
      } | {
        readonly kind: "retire";
      } | {
        readonly kind: "set-usage";
        readonly usage: "cv" | "interview-only" | "never-say";
      } | {
        readonly kind: "confirm";
      };
      readonly quote: string;
      readonly speaker: "agent" | "candidate";
    };
    readonly response: ApiSchemas["AgentProfileSuggestionResult"];
  };
  "GET /v1/workspaces/{workspaceId}/agent-profile/suggestions": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query?: {
      readonly limit?: number;
    };
    readonly response: ApiSchemas["AgentProfileSuggestionList"];
  };
  "GET /v1/workspaces/{workspaceId}/agent-profile/ledger": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["AgentLedgerView"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/requirement-evidence": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["RunRequirementEvidence"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/record": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["RunRecord"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/findings-report": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly query?: {
      readonly format?: "json" | "markdown" | "csv";
    };
    readonly response: ApiSchemas["FindingsReport"] | string;
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/analysis": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: Blob;
  };
  "GET /v1/workspaces/{workspaceId}/runs/estimate": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query?: {
      readonly applicationId?: string;
      readonly author?: string;
      readonly critic?: string;
    };
    readonly response: ApiSchemas["RunEstimate"];
  };
  "POST /v1/workspaces/{workspaceId}/opportunities": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly sources: readonly ({
        readonly id: string;
        readonly kind: "approved-url";
        readonly classification: "job-posting";
        readonly capturedAt?: string;
        readonly url: string;
        readonly approved: true;
      } | {
        readonly id: string;
        readonly kind: "pasted-content";
        readonly classification: "job-posting" | "social-announcement" | "company-context";
        readonly capturedAt?: string;
        readonly content: string;
      } | {
        readonly id: string;
        readonly kind: "candidate-input";
        readonly classification: "candidate-instruction";
        readonly capturedAt?: string;
        readonly content: string;
        readonly instructions?: {
          readonly tone?: string;
          readonly applicationGoal?: string;
          readonly forbiddenLanguage?: readonly (string)[];
          readonly focusAreas?: readonly (string)[];
        };
      })[];
      readonly applicationId?: string;
    };
    readonly response: ApiSchemas["Opportunity"];
  };
  "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly briefId: string;
    };
    readonly query?: {
      readonly version?: number;
    };
    readonly response: ApiSchemas["Opportunity"];
  };
  "PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly briefId: string;
    };
    readonly body: {
      readonly expectedVersion: number;
      readonly patch: {
        readonly role?: {
          readonly value: string;
          readonly sourceIds: readonly (string)[];
        } | null;
        readonly employer?: {
          readonly value: string;
          readonly sourceIds: readonly (string)[];
        } | null;
        readonly candidateEmployer?: string;
        readonly responsibilities?: readonly ({
          readonly id: string;
          readonly text: string;
          readonly sourceIds: readonly (string)[];
          readonly excerpt?: string;
        })[];
        readonly requirements?: readonly ({
          readonly id: string;
          readonly text: string;
          readonly priority: "critical" | "high" | "medium" | "low";
          readonly sourceIds: readonly (string)[];
          readonly excerpt?: string;
        })[];
        readonly priorities?: readonly ({
          readonly id: string;
          readonly text: string;
          readonly sourceIds: readonly (string)[];
        })[];
        readonly candidateInstructions?: {
          readonly tone: {
            readonly value: string;
            readonly sourceIds: readonly (string)[];
          } | null;
          readonly applicationGoal: {
            readonly value: string;
            readonly sourceIds: readonly (string)[];
          } | null;
          readonly forbiddenLanguage: readonly ({
            readonly value: string;
            readonly sourceIds: readonly (string)[];
          })[];
          readonly focusAreas: readonly ({
            readonly value: string;
            readonly sourceIds: readonly (string)[];
          })[];
        };
        readonly issues?: readonly ({
          readonly id: string;
          readonly code: "inaccessible-source" | "unsupported-source" | "fetch-failure" | "extraction-failure" | "duplicate-source" | "contradiction" | "stale-source" | "partial-fetch";
          readonly status: "open" | "acknowledged" | "resolved";
          readonly severity: "error" | "warning";
          readonly message: string;
          readonly sourceIds: readonly (string)[];
        })[];
        readonly jobReading?: {
          readonly sentences: readonly ({
            readonly id: string;
            readonly sourceId: string;
            readonly text: string;
            readonly class: "responsibility" | "must-have" | "nice-to-have" | "context" | "not-a-requirement";
          })[];
          readonly mission: {
            readonly basis: "quoted";
            readonly value: string;
            readonly excerpt: string;
            readonly sourceIds: readonly (string)[];
          } | {
            readonly basis: "inferred";
            readonly value: string;
            readonly sentenceIds: readonly (string)[];
          };
          readonly seniority: {
            readonly basis: "quoted";
            readonly value: string;
            readonly excerpt: string;
            readonly sourceIds: readonly (string)[];
          } | {
            readonly basis: "inferred";
            readonly value: string;
            readonly sentenceIds: readonly (string)[];
          } | null;
          readonly scope: {
            readonly basis: "quoted";
            readonly value: string;
            readonly excerpt: string;
            readonly sourceIds: readonly (string)[];
          } | {
            readonly basis: "inferred";
            readonly value: string;
            readonly sentenceIds: readonly (string)[];
          } | null;
          readonly domain: {
            readonly basis: "quoted";
            readonly value: string;
            readonly excerpt: string;
            readonly sourceIds: readonly (string)[];
          } | {
            readonly basis: "inferred";
            readonly value: string;
            readonly sentenceIds: readonly (string)[];
          } | null;
          readonly requirementReasons: readonly ({
            readonly requirementId: string;
            readonly excerpt: string;
            readonly sourceIds: readonly (string)[];
          })[];
          readonly impliedExpectations: readonly ({
            readonly id: string;
            readonly text: string;
            readonly sentenceIds: readonly (string)[];
          })[];
        };
      };
    };
    readonly response: ApiSchemas["Opportunity"];
  };
  "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}/versions": {
    readonly path: {
      readonly workspaceId: string;
      readonly briefId: string;
    };
    readonly response: ApiSchemas["OpportunityVersions"];
  };
  "POST /v1/workspaces/{workspaceId}/opportunities/{briefId}/review": {
    readonly path: {
      readonly workspaceId: string;
      readonly briefId: string;
    };
    readonly body: {
      readonly expectedVersion: number;
    };
    readonly response: ApiSchemas["Opportunity"];
  };
  "GET /v1/workspaces/{workspaceId}/applications": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: {
      readonly applications: readonly (ApiSchemas["Application"])[];
    };
  };
  "POST /v1/workspaces/{workspaceId}/applications": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly name: string;
      readonly jobText?: string;
      readonly jobUrl?: string;
      readonly jobUrlApproved?: true;
      readonly folderId?: string | null;
      readonly language?: string;
    };
    readonly response: ApiSchemas["Application"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly response: ApiSchemas["Application"];
  };
  "PATCH /v1/workspaces/{workspaceId}/applications/{applicationId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: {
      readonly name?: string;
      readonly archived?: boolean;
      readonly folderId?: string | null;
    };
    readonly response: ApiSchemas["Application"];
  };
  "POST /v1/workspaces/{workspaceId}/runs": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly header: {
      readonly "idempotency-key": string;
    };
    readonly body: {
      readonly applicationId?: string;
      readonly opportunityBrief?: {
        readonly briefId: string;
        readonly version: number;
      };
      readonly modelProfiles?: {
        readonly author: {
          readonly id: string;
          readonly version: number;
          readonly effort?: "low" | "medium" | "high" | "xhigh" | "max";
        };
        readonly critic: {
          readonly id: string;
          readonly version: number;
          readonly effort?: "low" | "medium" | "high" | "xhigh" | "max";
        };
      };
      readonly candidateProfile?: {
        readonly profileId: string;
        readonly version: number;
      };
    };
    readonly response: ApiSchemas["Run"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["Run"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["CareerProfileVersions"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles/{profileId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly query?: {
      readonly version?: number;
    };
    readonly response: ApiSchemas["CareerProfile"];
  };
  "PATCH /v1/workspaces/{workspaceId}/profiles/{profileId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly expectedVersion: number;
      readonly patch: {
        readonly facts?: readonly ({
          readonly id: string;
          readonly category: "identity" | "contact" | "role" | "employer" | "date" | "employment-detail" | "achievement" | "project" | "skill" | "certification" | "education" | "language" | "approved-link";
          readonly subjectId?: string;
          readonly field: string;
          readonly value: string;
          readonly provenance: readonly ({
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
            readonly quote?: string;
          })[];
        })[];
        readonly issues?: readonly ({
          readonly id: string;
          readonly code: "conflict-date" | "conflict-title" | "conflict-duration" | "conflict-metric" | "conflict-value" | "duplicate" | "omission";
          readonly severity: "error" | "warning";
          readonly status: "open" | "acknowledged" | "resolved";
          readonly message: string;
          readonly factIds?: readonly (string)[];
          readonly sourceRefs?: readonly ({
            readonly storeId: string;
            readonly knowledgeBaseId: string;
            readonly sourceId: string;
            readonly versionId: string;
            readonly kind: "candidate-provided" | "public-corroboration";
          })[];
        })[];
      };
    };
    readonly response: ApiSchemas["CareerProfile"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/versions": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly response: ApiSchemas["CareerProfileVersions"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/review": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly expectedVersion: number;
    };
    readonly response: ApiSchemas["CareerProfile"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/freshness": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly response: ApiSchemas["CareerProfileFreshness"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation-estimate": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly query?: {
      readonly fullExtraction?: "true" | "false";
    };
    readonly response: ApiSchemas["CareerProfileDerivationEstimate"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly providerDataApproved: boolean;
      readonly fullExtraction?: boolean;
    };
    readonly response: ApiSchemas["CareerProfileDerivation"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly response: ApiSchemas["CareerProfileDerivation"];
  };
  "DELETE /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly response: ApiSchemas["CareerProfileCancel"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly extend?: boolean;
    } | null;
    readonly response: ApiSchemas["AccomplishmentLedgerView"];
  };
  "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly response: ApiSchemas["AccomplishmentLedgerView"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/corrections": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly baseVersion: number;
      readonly corrections: readonly ({
        readonly kind: "correct";
        readonly entryId: string;
        readonly field: "action" | "scale" | "outcome" | "consequence";
        readonly value: string;
      } | {
        readonly kind: "part";
        readonly entryId: string;
        readonly part: "owned" | "led" | "contributed";
      } | {
        readonly kind: "wrong";
        readonly entryId: string;
        readonly wrong: boolean;
      } | {
        readonly kind: "usage";
        readonly entryId: string;
        readonly usage: "cv" | "interview-only" | "never-say" | null;
      })[];
    };
    readonly response: ApiSchemas["AccomplishmentLedgerView"];
  };
  "GET /v1/model-catalog": {
    readonly response: ApiSchemas["ModelCatalog"];
  };
  "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/models": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: {
      readonly modelProfiles: {
        readonly author: {
          readonly id: string;
          readonly version: number;
          readonly effort?: "low" | "medium" | "high" | "xhigh" | "max";
        };
        readonly critic: {
          readonly id: string;
          readonly version: number;
          readonly effort?: "low" | "medium" | "high" | "xhigh" | "max";
        };
      } | null;
    };
    readonly response: ApiSchemas["Application"];
  };
  "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/language": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: {
      readonly language: string | null;
    };
    readonly response: ApiSchemas["Application"];
  };
  "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/chosen-run": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: {
      readonly runId: string;
      readonly reason?: string;
    };
    readonly response: ApiSchemas["Application"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly response: ApiSchemas["ApplicationJob"];
  };
  "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: {
      readonly jobText?: string;
      readonly jobUrl?: string;
      readonly jobUrlApproved?: true;
    };
    readonly response: ApiSchemas["ApplicationJob"];
  };
  "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/job/copy": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: {
      readonly text?: string;
    };
    readonly response: ApiSchemas["ApplicationJob"];
  };
  "GET /v1/workspaces/{workspaceId}/application-folders": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["ApplicationFolderList"];
  };
  "POST /v1/workspaces/{workspaceId}/application-folders": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly name: string;
    };
    readonly response: ApiSchemas["ApplicationFolder"];
  };
  "PATCH /v1/workspaces/{workspaceId}/application-folders/{folderId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly folderId: string;
    };
    readonly body: {
      readonly name: string;
    };
    readonly response: ApiSchemas["ApplicationFolder"];
  };
  "DELETE /v1/workspaces/{workspaceId}/application-folders/{folderId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly folderId: string;
    };
    readonly response: ApiSchemas["DeletedApplicationFolder"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/review": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["RunReview"];
  };
  "PUT /v1/workspaces/{workspaceId}/runs/{runId}/findings/{findingId}/decision": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
      readonly findingId: string;
    };
    readonly body: {
      readonly decision: "pending" | "accepted" | "rejected" | "deferred" | "overridden";
      readonly rationale?: string;
    };
    readonly response: ApiSchemas["RunReview"];
  };
  "PUT /v1/workspaces/{workspaceId}/runs/{runId}/findings/decisions": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly body: {
      readonly decisions: readonly ({
        readonly findingId: string;
        readonly decision: "pending" | "accepted" | "rejected" | "deferred" | "overridden";
        readonly rationale?: string;
      })[];
    };
    readonly response: ApiSchemas["RunReview"];
  };
  "PUT /v1/workspaces/{workspaceId}/runs/{runId}/edits/{blockId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
      readonly blockId: string;
    };
    readonly body: {
      readonly text: string;
    };
    readonly response: ApiSchemas["RunReview"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/approve": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly body: {
      readonly readinessOverrideRationale?: string;
    };
    readonly response: ApiSchemas["Run"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/stop": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["Run"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/return-to-checked": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["Run"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/set-aside": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly body: {
      readonly aside: boolean;
    };
    readonly response: ApiSchemas["Run"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/revision": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly header: {
      readonly "idempotency-key": string;
    };
    readonly body: {
      readonly candidateDirection?: string;
      readonly extraRound?: true;
    };
    readonly response: ApiSchemas["Run"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/pause": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["Run"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/resume": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly header: {
      readonly "idempotency-key": string;
    };
    readonly response: ApiSchemas["Run"];
  };
  "GET /v1/workspaces/{workspaceId}/review-state": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query?: {
      readonly applicationId?: string;
      readonly runId?: string;
    };
    readonly response: ApiSchemas["ReviewState"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/share": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["ReviewShareState"];
  };
  "PUT /v1/workspaces/{workspaceId}/runs/{runId}/share": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly body: {
      readonly version: number;
      readonly audience: "selected" | "all";
      readonly emails: readonly (string)[];
      readonly options: {
        readonly contactDetails: boolean;
        readonly evidenceQuotes: boolean;
        readonly decisions: boolean;
      };
      readonly days?: 7 | 30 | 90;
    };
    readonly response: ApiSchemas["ReviewShare"];
  };
  "PATCH /v1/workspaces/{workspaceId}/runs/{runId}/share": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly body: {
      readonly audience?: "selected" | "all";
      readonly emails?: readonly (string)[];
      readonly days?: 7 | 30 | 90;
    };
    readonly response: ApiSchemas["ReviewShare"];
  };
  "DELETE /v1/workspaces/{workspaceId}/runs/{runId}/share": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: void;
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/share/preview": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly body: {
      readonly options: {
        readonly contactDetails: boolean;
        readonly evidenceQuotes: boolean;
        readonly decisions: boolean;
      };
    };
    readonly response: ApiSchemas["SharedReview"];
  };
  "POST /v1/shared-reviews/open": {
    readonly body: {
      readonly token: string;
    };
    readonly response: ApiSchemas["OpenedSharedReview"];
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/exports": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly header: {
      readonly "idempotency-key": string;
    };
    readonly body: {
      readonly format: "markdown" | "docx" | "pdf";
      readonly templateId?: string;
    };
    readonly response: ApiSchemas["RunExport"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/exports": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["RunExports"];
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/exports/{exportId}/content": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
      readonly exportId: string;
    };
    readonly response: Blob;
  };
  "POST /v1/workspaces/{workspaceId}/runs/{runId}/export-preview": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly body: {
      readonly format: "markdown" | "docx" | "pdf";
      readonly templateId?: string;
    };
    readonly response: Blob;
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/usage": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["RunUsage"];
  };
  "GET /v1/usage": {
    readonly query: {
      readonly month: string;
    };
    readonly response: ApiSchemas["MonthUsage"];
  };
  "POST /v1/knowledge-bases": {
    readonly body: {
      readonly displayName: string;
      readonly description?: string;
      readonly workspaceId?: string;
    };
    readonly response: ApiSchemas["KnowledgeBase"];
  };
  "GET /v1/knowledge-bases": {
    readonly query?: {
      readonly workspaceId?: string;
    };
    readonly response: {
      readonly knowledgeBases: readonly (ApiSchemas["KnowledgeBase"])[];
    };
  };
  "GET /v1/knowledge-bases/{knowledgeBaseId}/sources": {
    readonly path: {
      readonly knowledgeBaseId: string;
    };
    readonly response: {
      readonly sources: readonly (ApiSchemas["KnowledgeSource"])[];
    };
  };
  "POST /v1/knowledge-bases/{knowledgeBaseId}/sources": {
    readonly path: {
      readonly knowledgeBaseId: string;
    };
    readonly query: {
      readonly name: string;
      readonly replaceSameName?: "true" | "false";
    };
    readonly body: Blob;
    readonly contentType: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document" | "text/markdown" | "text/plain" | "application/json" | "text/csv";
    readonly response: ApiSchemas["KnowledgeSource"];
  };
  "GET /v1/knowledge-bases/{knowledgeBaseId}/sources/{sourceId}/file": {
    readonly path: {
      readonly knowledgeBaseId: string;
      readonly sourceId: string;
    };
    readonly query?: {
      readonly versionId?: string;
    };
    readonly response: Blob;
  };
  "GET /v1/knowledge-bases/{knowledgeBaseId}/sensitivity-rules": {
    readonly path: {
      readonly knowledgeBaseId: string;
    };
    readonly response: ApiSchemas["SensitivityRules"];
  };
  "POST /v1/knowledge-bases/{knowledgeBaseId}/sensitivity-rules": {
    readonly path: {
      readonly knowledgeBaseId: string;
    };
    readonly body: {
      readonly tier: "normal" | "sensitive" | "never-share";
      readonly match: ApiSchemas["SensitivityRuleMatchInput"];
      readonly id?: string;
    };
    readonly response: ApiSchemas["SensitivityRules"];
  };
  "DELETE /v1/knowledge-bases/{knowledgeBaseId}/sensitivity-rules/{ruleId}": {
    readonly path: {
      readonly knowledgeBaseId: string;
      readonly ruleId: string;
    };
    readonly response: ApiSchemas["SensitivityRules"];
  };
  "GET /v1/workspaces/{workspaceId}/consents": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["Consents"];
  };
  "POST /v1/workspaces/{workspaceId}/consents": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly kind: "material-storage" | "provider-transmission";
      readonly action: "granted" | "withdrawn";
      readonly basis: "candidate-consent" | "contract" | "legitimate-interest";
      readonly providers?: readonly ("anthropic" | "openai" | "google")[];
      readonly note?: string;
    };
    readonly response: ApiSchemas["ConsentEntry"];
  };
  "POST /v1/workspaces/{workspaceId}/work-journal/notes": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly header?: {
      readonly "idempotency-key"?: string;
    };
    readonly body: {
      readonly title: string;
      readonly summary: string;
      readonly period: {
        readonly start: string;
        readonly end?: string;
      };
      readonly project: {
        readonly name: string;
        readonly visibility: "public" | "private" | "unknown";
        readonly repository?: string;
      };
      readonly technologies: readonly (string)[];
      readonly category: "feature" | "integration" | "payments" | "infrastructure" | "data" | "security" | "performance" | "migration" | "release" | "incident" | "design" | "other";
      readonly candidate_role: readonly ("designed" | "implemented" | "directed" | "reviewed")[];
      readonly links?: readonly ({
        readonly kind: "pull-request" | "commit" | "issue" | "release" | "document" | "repository" | "website";
        readonly url: string;
      })[];
      readonly metrics?: readonly ({
        readonly description: string;
        readonly how_measured?: string;
      })[];
      readonly outcome?: "shipped" | "fixed" | "diagnosed" | "configured" | "decided";
      readonly verified_by?: string;
      readonly dedupe_key?: string;
      readonly amends?: string;
      readonly dry_run?: boolean;
    };
    readonly response: ApiSchemas["WorkJournalRecordResult"];
  };
  "GET /v1/workspaces/{workspaceId}/work-journal/notes": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query?: {
      readonly status?: "pending" | "approved" | "merged" | "discarded";
      readonly project?: string;
      readonly since?: string;
      readonly limit?: number;
      readonly agent_token_id?: string;
      readonly fields?: "titles" | "summary";
    };
    readonly response: ApiSchemas["WorkJournalNoteList"];
  };
  "POST /v1/workspaces/{workspaceId}/work-journal/projects": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly header?: {
      readonly "idempotency-key"?: string;
    };
    readonly body: {
      readonly name: string;
      readonly purpose: string;
      readonly summary: string;
      readonly role: "sole-author" | "lead" | "contributor";
      readonly visibility: "public" | "private";
      readonly stack: readonly (string)[];
      readonly contribution: {
        readonly own_commits: number;
        readonly total_commits: number;
        readonly first_commit: string;
        readonly last_commit: string;
        readonly merged_pull_requests?: number;
        readonly other_contributors: number;
      };
      readonly scale?: {
        readonly releases?: number;
        readonly stars?: number;
        readonly continuous_integration?: boolean;
        readonly automated_tests?: boolean;
      };
      readonly highlights?: readonly ({
        readonly text: string;
        readonly source: string;
      })[];
      readonly repository_url?: string;
      readonly live_url?: string;
      readonly release_url?: string;
      readonly dedupe_key?: string;
      readonly dry_run?: boolean;
    };
    readonly response: ApiSchemas["ProjectCardResult"];
  };
  "GET /v1/workspaces/{workspaceId}/work-journal/notes/{noteId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly noteId: string;
    };
    readonly response: {
      readonly id: string;
      readonly tenant_id: string;
      readonly workspace_id: string;
      readonly status: "pending" | "approved" | "merged" | "discarded";
      readonly content: {
        readonly title: string;
        readonly summary: string;
        readonly period: {
          readonly start: string;
          readonly end?: string;
        };
        readonly project: {
          readonly name: string;
          readonly visibility: "public" | "private" | "unknown";
          readonly repository?: string;
        };
        readonly technologies: readonly (string)[];
        readonly category: "feature" | "integration" | "payments" | "infrastructure" | "data" | "security" | "performance" | "migration" | "release" | "incident" | "design" | "other";
        readonly candidate_role: readonly ("designed" | "implemented" | "directed" | "reviewed")[];
        readonly links: readonly ({
          readonly kind: "pull-request" | "commit" | "issue" | "release" | "document" | "repository" | "website";
          readonly url: string;
        })[];
        readonly metrics: readonly ({
          readonly description: string;
          readonly how_measured?: string;
        })[];
        readonly outcome?: "shipped" | "fixed" | "diagnosed" | "configured" | "decided";
        readonly verified_by?: string;
      };
      readonly dedupe_key: string;
      readonly possible_duplicate_of: readonly (string)[];
      readonly merged_into?: string;
      readonly project_card?: {
        readonly purpose: string;
        readonly role: "sole-author" | "lead" | "contributor";
        readonly contribution: {
          readonly own_commits: number;
          readonly total_commits: number;
          readonly first_commit: string;
          readonly last_commit: string;
          readonly merged_pull_requests?: number;
          readonly other_contributors: number;
        };
        readonly scale: {
          readonly releases?: number;
          readonly stars?: number;
          readonly continuous_integration?: boolean;
          readonly automated_tests?: boolean;
        };
        readonly highlights: readonly ({
          readonly text: string;
          readonly source: string;
        })[];
      };
      readonly approval?: {
        readonly knowledge_base_id: string;
        readonly tier: "normal" | "sensitive" | "never-share";
        readonly source_id?: string;
        readonly approved_at: string;
      };
      readonly screening: {
        readonly verdict: "clear" | "flagged" | "unscreened";
        readonly signals: readonly ("exfiltration-link" | "hidden-text" | "instruction-override" | "role-change" | "screener-unavailable")[];
        readonly screened_at: string;
      };
      readonly edit_count: number;
      readonly agent_token_id?: string;
      readonly amended_by_agent_token_ids?: readonly (string)[];
      readonly created_at: string;
      readonly updated_at: string;
    };
  };
  "POST /v1/workspaces/{workspaceId}/work-journal/notes/{noteId}/review": {
    readonly path: {
      readonly workspaceId: string;
      readonly noteId: string;
    };
    readonly body: ApiSchemas["WorkJournalReviewInput"];
    readonly response: ApiSchemas["WorkJournalReviewResult"];
  };
  "GET /v1/workspaces/{workspaceId}/work-journal/intake": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["WorkJournalIntake"];
  };
  "PUT /v1/workspaces/{workspaceId}/work-journal/intake": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly enabled?: boolean;
      readonly accepts_without_pull_request?: boolean;
    };
    readonly response: ApiSchemas["WorkJournalIntake"];
  };
  "POST /v1/workspaces/{workspaceId}/career-interview/sessions": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["CareerInterviewSessionView"];
  };
  "GET /v1/workspaces/{workspaceId}/career-interview/sessions/current": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: ApiSchemas["CareerInterviewCurrentSession"];
  };
  "GET /v1/workspaces/{workspaceId}/career-interview/sessions/{sessionId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly sessionId: string;
    };
    readonly response: ApiSchemas["CareerInterviewSessionView"];
  };
  "GET /v1/workspaces/{workspaceId}/career-interview/sessions/{sessionId}/conflicts": {
    readonly path: {
      readonly workspaceId: string;
      readonly sessionId: string;
    };
    readonly query: {
      readonly topic_key: string;
    };
    readonly response: ApiSchemas["CareerInterviewConflicts"];
  };
  "POST /v1/workspaces/{workspaceId}/career-interview/sessions/{sessionId}/actions": {
    readonly path: {
      readonly workspaceId: string;
      readonly sessionId: string;
    };
    readonly body: ApiSchemas["CareerInterviewActionInput"];
    readonly response: ApiSchemas["CareerInterviewSessionView"];
  };
  "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/material": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: ApiSchemas["ApplicationMaterialRequestInput"];
    readonly response: ApiSchemas["ApplicationMaterialDraft"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/material": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly query?: {
      readonly kind?: "cover-letter" | "interview-questions" | "interview-guide" | "cover-letter-kit";
    };
    readonly response: ApiSchemas["ApplicationMaterialDraftList"];
  };
  "GET /v1/application-material/models": {
    readonly response: ApiSchemas["ApplicationMaterialModels"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/material/{materialId}/review": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
      readonly materialId: string;
    };
    readonly response: ApiSchemas["ApplicationMaterialReview"];
  };
  "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/material/{materialId}/versions": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
      readonly materialId: string;
    };
    readonly body: ApiSchemas["ApplicationMaterialEditInput"];
    readonly response: ApiSchemas["ApplicationMaterialDraft"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/material/{materialId}/document": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
      readonly materialId: string;
    };
    readonly query: {
      readonly format: "docx" | "pdf";
      readonly template?: "classic" | "compact" | "modern";
    };
    readonly response: Blob;
  };
  "DELETE /v1/workspaces/{workspaceId}/applications/{applicationId}/material/{materialId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
      readonly materialId: string;
    };
    readonly response: void;
  };
  "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/cover-letter-kit": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly response: ApiSchemas["ApplicationMaterialDraft"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/project-names/answers": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly subjectId: string;
      readonly name: string;
    };
    readonly response: {
      readonly suggestionId: string;
    };
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/project-names": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly response: {
      readonly profileVersion: number;
      readonly unnamedProjects: number;
      readonly readProjects: number;
      readonly suggested: number;
      readonly alreadySuggested: number;
      readonly model: {
        readonly provider: string;
        readonly model: string;
      } | null;
      readonly promptVersion: string | null;
      readonly costUsd: number;
    };
  };
  "PUT /v1/workspaces/{workspaceId}/runs/{runId}/additions/{additionId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
      readonly additionId: string;
    };
    readonly body: {
      readonly profileId: string;
      readonly entryId: string;
      readonly afterBlockId: string;
      readonly text: string;
    };
    readonly response: ApiSchemas["RunReview"];
  };
  "DELETE /v1/workspaces/{workspaceId}/runs/{runId}/additions/{additionId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
      readonly additionId: string;
    };
    readonly response: ApiSchemas["RunReview"];
  };
  "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/contradictions": {
    readonly path: {
      readonly workspaceId: string;
      readonly profileId: string;
    };
    readonly body: {
      readonly asked?: readonly (readonly (string)[])[];
      readonly focus?: string;
    } | null;
    readonly response: {
      readonly ledgerVersion: number;
      readonly checkedEntries: number;
      readonly contradictions: readonly ({
        readonly entryIds: readonly (string)[];
        readonly kinds: readonly ("part" | "figure" | "date" | "extent")[];
        readonly question: string;
      })[];
      readonly model: {
        readonly provider: string;
        readonly model: string;
      } | null;
      readonly promptVersion: string | null;
      readonly costUsd: number;
    };
  };
  "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/cover-letter-check": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: ApiSchemas["CoverLetterCheckRequestInput"];
    readonly response: ApiSchemas["CoverLetterCheck"];
  };
  "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/interview-guide": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: ApiSchemas["InterviewGuideRequestInput"];
    readonly response: ApiSchemas["ApplicationMaterialDraft"] | ApiSchemas["InterviewGuideResearching"];
  };
  "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/research": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly body: ApiSchemas["ResearchStartInput"];
    readonly response: ApiSchemas["ResearchRunState"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/research": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly response: ApiSchemas["ResearchRunState"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/research-briefs": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly response: ApiSchemas["ResearchBriefList"];
  };
  "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/research-briefs/{briefId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
      readonly briefId: string;
    };
    readonly response: ApiSchemas["ResearchBrief"];
  };
  "DELETE /v1/workspaces/{workspaceId}/applications/{applicationId}/research-briefs/{briefId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
      readonly briefId: string;
    };
    readonly response: void;
  };
  "POST /v1/workspaces/{workspaceId}/agent-tokens": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly label: string;
      readonly expires_in_days?: number;
      readonly scopes?: readonly ("journal" | "applications:read" | "jobs:write" | "drafts:read" | "runs:start" | "evidence:write" | "profile:suggest" | "review:read" | "review:decide" | "cv:write")[];
      readonly monthly_cap_usd?: number;
    };
    readonly response: ApiSchemas["IssuedAgentToken"];
  };
  "GET /v1/workspaces/{workspaceId}/agent-tokens": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: {
      readonly tokens: readonly (ApiSchemas["AgentToken"])[];
    };
  };
  "DELETE /v1/workspaces/{workspaceId}/agent-tokens/{tokenId}": {
    readonly path: {
      readonly workspaceId: string;
      readonly tokenId: string;
    };
    readonly response: void;
  };
  "GET /v1/workspaces/{workspaceId}/activity": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query?: {
      readonly after?: number;
    };
    readonly response: {
      readonly events: readonly (ApiSchemas["WorkspaceActivityEvent"])[];
      readonly cursor: number;
    };
  };
  "GET /v1/workspaces/{workspaceId}/runs/{runId}/trace": {
    readonly path: {
      readonly workspaceId: string;
      readonly runId: string;
    };
    readonly response: {
      readonly spans: readonly (ApiSchemas["RunSpan"])[];
    };
  };
  "GET /v1/workspaces/{workspaceId}/agent-connections": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: {
      readonly connections: readonly (ApiSchemas["AgentConnectionCap"])[];
    };
  };
  "PUT /v1/workspaces/{workspaceId}/agent-connections": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly client_id: string;
      readonly monthly_cap_usd: number;
    };
    readonly response: ApiSchemas["AgentConnectionCap"];
  };
  "DELETE /v1/workspaces/{workspaceId}/agent-connections": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query: {
      readonly client_id: string;
    };
    readonly response: void;
  };
  "GET /v1/workspaces/{workspaceId}/archive": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: Blob;
  };
  "GET /v1/workspaces/{workspaceId}/export": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: Blob;
  };
  "GET /v1/me/display-preference": {
    readonly response: ApiSchemas["MemberDisplayPreference"];
  };
  "PUT /v1/me/display-preference": {
    readonly body: {
      readonly mode: "guided" | "standard" | "everything" | null;
      readonly guideHidden: boolean;
    };
    readonly response: ApiSchemas["MemberDisplayPreference"];
  };
  "GET /v1/me/approval-email": {
    readonly response: ApiSchemas["MemberApprovalEmail"];
  };
  "PUT /v1/me/approval-email": {
    readonly body: {
      readonly enabled: boolean;
    };
    readonly response: ApiSchemas["MemberApprovalEmail"];
  };
  "GET /v1/me/screen-language": {
    readonly response: ApiSchemas["MemberScreenLanguage"];
  };
  "PUT /v1/me/screen-language": {
    readonly body: {
      readonly language: "en" | "fr";
    };
    readonly response: ApiSchemas["MemberScreenLanguage"];
  };
  "GET /v1/me": {
    readonly response: ApiSchemas["Me"];
  };
  "GET /v1/organisation/members": {
    readonly response: ApiSchemas["OrganisationMembers"];
  };
  "POST /v1/organisation/members": {
    readonly body: {
      readonly email: string;
      readonly role: "owner" | "admin" | "member";
    };
    readonly response: ApiSchemas["OrganisationMember"];
  };
  "PATCH /v1/organisation/members/{memberId}": {
    readonly path: {
      readonly memberId: string;
    };
    readonly body: {
      readonly role: "owner" | "admin" | "member";
    };
    readonly response: ApiSchemas["OrganisationMember"];
  };
  "DELETE /v1/organisation/members/{memberId}": {
    readonly path: {
      readonly memberId: string;
    };
    readonly response: void;
  };
  "POST /v1/operator/organisations": {
    readonly body: {
      readonly organisationId: string;
      readonly name: string;
      readonly firstOwnerEmail: string;
    };
    readonly response: ApiSchemas["CreatedOrganisation"];
  };
  "GET /v1/organisation/credits": {
    readonly response: ApiSchemas["MemberCredits"];
  };
  "POST /v1/organisation/credit-purchases": {
    readonly body: {
      readonly pack: "pack-1" | "pack-5";
    };
    readonly response: ApiSchemas["CreditPackCheckout"];
  };
  "DELETE /v1/account": {
    readonly body: {
      readonly confirm: string;
    };
    readonly response: {
      readonly identity: "deleted" | "kept";
    };
  };
  "DELETE /v1/organisation": {
    readonly body: {
      readonly confirm: string;
    };
    readonly response: void;
  };
  "DELETE /v1/operator/organisations/{organisationId}": {
    readonly path: {
      readonly organisationId: string;
    };
    readonly body: {
      readonly confirm: string;
    };
    readonly response: void;
  };
  "PUT /v1/operator/organisations/{organisationId}/plan": {
    readonly path: {
      readonly organisationId: string;
    };
    readonly body: {
      readonly planId: string;
      readonly overrides?: {
        readonly creditsPerPeriod?: number | null;
        readonly creditPeriodMonths?: number;
        readonly modelTiers?: readonly ("premium" | "standard" | "economy")[];
        readonly seats?: number | null;
        readonly candidateRecords?: number | null;
        readonly runsPerDay?: number | null;
        readonly concurrentRuns?: number | null;
        readonly modelCallsPerDay?: number | null;
        readonly features?: {
          readonly provenanceReport?: boolean;
          readonly runComparison?: boolean;
          readonly byok?: boolean;
          readonly sso?: boolean;
          readonly retentionControls?: boolean;
        };
      };
      readonly seats?: number;
      readonly periodStart?: string;
    };
    readonly response: ApiSchemas["AssignedPlan"];
  };
  "POST /v1/operator/organisations/{organisationId}/credit-grants": {
    readonly path: {
      readonly organisationId: string;
    };
    readonly header: {
      readonly "idempotency-key": string;
    };
    readonly body: {
      readonly credits: number;
      readonly reason: string;
    };
    readonly response: ApiSchemas["GrantedCredits"];
  };
  "GET /v1/operator/organisations/{organisationId}/credits": {
    readonly path: {
      readonly organisationId: string;
    };
    readonly response: ApiSchemas["OrganisationCredits"];
  };
  "GET /v1/operator/organisations/{organisationId}/runs/{runId}/trace": {
    readonly path: {
      readonly organisationId: string;
      readonly runId: string;
    };
    readonly response: ApiSchemas["OperatorRunTrace"];
  };
  "POST /v1/operator/beta-invites/sign-ins": {
    readonly response: ApiSchemas["PreparedInviteSignIns"];
  };
  "POST /v1/operator/beta-invites": {
    readonly body: {
      readonly email: string;
    };
    readonly response: ApiSchemas["CreatedBetaInvite"];
  };
  "GET /v1/operator/beta-invites": {
    readonly query?: {
      readonly limit?: number;
      readonly offset?: number;
      readonly q?: string;
      readonly state?: "open" | "revoked" | "redeemed";
    };
    readonly response: {
      readonly redeemed: number;
      readonly open: number;
      readonly cap: number;
      readonly capSource: "operator" | "deployment";
      readonly deploymentCap: number;
      readonly invites: readonly (ApiSchemas["BetaInvite"])[];
      readonly total: number;
      readonly counts: {
        readonly open: number;
        readonly revoked: number;
        readonly redeemed: number;
      };
    };
  };
  "PUT /v1/operator/beta-invites/cap": {
    readonly body: {
      readonly cap: number;
    };
    readonly response: ApiSchemas["BetaSeats"];
  };
  "DELETE /v1/operator/beta-invites/{inviteId}": {
    readonly path: {
      readonly inviteId: string;
    };
    readonly response: void;
  };
  "POST /v1/sign-up": {
    readonly body: {
      readonly code?: string;
      readonly accepted_terms?: string;
    };
    readonly response: ApiSchemas["SignedUp"];
  };
  "POST /v1/waitlist": {
    readonly body: {
      readonly email: string;
      readonly consent: true;
      readonly locale?: "en" | "fr";
    };
    readonly response: {
      readonly listed: true;
      readonly confirm: boolean;
    };
  };
  "POST /v1/waitlist/confirm": {
    readonly body: {
      readonly token: string;
    };
    readonly response: {
      readonly confirmed: true;
    };
  };
  "GET /v1/operator/waitlist": {
    readonly query?: {
      readonly limit?: number;
      readonly offset?: number;
      readonly q?: string;
    };
    readonly response: {
      readonly entries: readonly (ApiSchemas["BetaWaitlistEntry"])[];
      readonly total: number;
    };
  };
  "POST /v1/operator/waitlist/{entryId}/invite": {
    readonly path: {
      readonly entryId: string;
    };
    readonly response: {
      readonly invite: {
        readonly inviteId: string;
        readonly email: string;
        readonly createdAt: string;
        readonly state: "open" | "revoked" | "redeemed";
      };
      readonly code: string;
      readonly emailed: boolean;
    };
  };
  "POST /v1/feedback": {
    readonly body: {
      readonly text: string;
      readonly category?: "bug" | "idea" | "other";
      readonly screen: string;
      readonly context?: ApiSchemas["FeedbackClientContextInput"];
    };
    readonly response: ApiSchemas["FeedbackNote"];
  };
  "POST /v1/workspaces/{workspaceId}/feedback": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: {
      readonly text: string;
      readonly category?: "bug" | "idea" | "other";
      readonly screen: string;
      readonly context?: ApiSchemas["FeedbackClientContextInput"];
    };
    readonly response: ApiSchemas["FeedbackNote"];
  };
  "GET /v1/operator/feedback": {
    readonly query?: {
      readonly limit?: number;
      readonly offset?: number;
      readonly q?: string;
      readonly status?: "new" | "triaged" | "issue" | "closed";
    };
    readonly response: {
      readonly notes: readonly (ApiSchemas["FeedbackNote"])[];
      readonly total: number;
      readonly counts: {
        readonly new: number;
        readonly triaged: number;
        readonly issue: number;
        readonly closed: number;
      };
    };
  };
  "GET /v1/operator/feedback/{noteId}": {
    readonly path: {
      readonly noteId: string;
    };
    readonly response: ApiSchemas["FeedbackNote"];
  };
  "PATCH /v1/operator/feedback/{noteId}": {
    readonly path: {
      readonly noteId: string;
    };
    readonly body: ApiSchemas["FeedbackTriageInput"];
    readonly response: ApiSchemas["FeedbackNote"];
  };
  "POST /v1/operator/feedback/{noteId}/reply": {
    readonly path: {
      readonly noteId: string;
    };
    readonly body: {
      readonly text: string;
    };
    readonly response: ApiSchemas["FeedbackNote"];
  };
  "GET /v1/operator/usage-funnel": {
    readonly query?: {
      readonly weeks?: number;
    };
    readonly response: ApiSchemas["UsageFunnel"];
  };
  "GET /v1/help": {
    readonly query?: {
      readonly language?: "en" | "fr";
      readonly q?: string;
    };
    readonly response: ApiSchemas["HelpGuide"];
  };
  "GET /v1/workspaces/{workspaceId}/help": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query?: {
      readonly language?: "en" | "fr";
      readonly q?: string;
    };
    readonly response: ApiSchemas["HelpGuide"];
  };
  "POST /v1/workspaces/{workspaceId}/support/conversations": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly response: {
      readonly conversation_id: string;
      readonly assistant_available: boolean;
    };
  };
  "POST /v1/workspaces/{workspaceId}/support/conversations/{conversationId}/messages": {
    readonly path: {
      readonly workspaceId: string;
      readonly conversationId: string;
    };
    readonly body: {
      readonly question: string;
      readonly language: "en" | "fr";
      readonly history?: readonly ({
        readonly role: "member" | "assistant";
        readonly text: string;
      })[];
    };
    readonly response: ApiSchemas["SupportReply"];
  };
  "POST /v1/workspaces/{workspaceId}/support/conversations/{conversationId}/handoff": {
    readonly path: {
      readonly workspaceId: string;
      readonly conversationId: string;
    };
    readonly body: {
      readonly consent: true;
      readonly transcript: readonly ({
        readonly role: "member" | "assistant";
        readonly text: string;
      })[];
    };
    readonly response: {
      readonly ticket_id: string;
    };
  };
  "GET /speech-models/manifest.json": {
    readonly response: ApiSchemas["SpeechModelManifest"];
  };
  "POST /v1/workspaces/{workspaceId}/career-certifications/pdf": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly body: Blob;
    readonly contentType: "application/octet-stream";
    readonly response: ApiSchemas["CertificatePdf"];
  };
  "POST /v1/workspaces/{workspaceId}/applications/from-file": {
    readonly path: {
      readonly workspaceId: string;
    };
    readonly query: {
      readonly name: string;
      readonly fileName: string;
    };
    readonly body: Blob;
    readonly contentType: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document" | "text/markdown" | "text/plain";
    readonly response: ApiSchemas["Application"];
  };
  "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job/from-file": {
    readonly path: {
      readonly workspaceId: string;
      readonly applicationId: string;
    };
    readonly query: {
      readonly fileName: string;
    };
    readonly body: Blob;
    readonly contentType: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document" | "text/markdown" | "text/plain";
    readonly response: ApiSchemas["ApplicationJob"];
  };
  "GET /v1/approval-email/unsubscribe": {
    readonly query: {
      readonly organisation: string;
      readonly member: string;
      readonly secret: string;
    };
    readonly response: void;
  };
  "POST /v1/approval-email/unsubscribe": {
    readonly query: {
      readonly organisation: string;
      readonly member: string;
      readonly secret: string;
    };
    readonly response: void;
  };
  "POST /v1/payments/events": {
    readonly body: Record<string, never>;
    readonly response: ApiSchemas["PaymentEventReceipt"];
  };
}
