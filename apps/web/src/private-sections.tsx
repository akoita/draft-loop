import type { ApiClient, ApiSchemas } from "@draft-loop/client-core/api-client";
import { knowledgeBaseDisplayName } from "@draft-loop/ui/career-evidence";
import { t } from "@lingui/core/macro";
import { type FormEvent, type ReactNode, useEffect } from "react";
import { useSensitivityRules } from "./sensitivity.js";
import {
  pullRequestRepositoryOfRule,
  type RuleForm,
  ruleSentence,
  type SensitivityRule,
} from "./sensitivity-model.js";

type KnowledgeBase = ApiSchemas["KnowledgeBase"];

export interface PrivateSectionsPanelProps {
  /** The workspace's selected knowledge bases, or undefined until they are read. */
  readonly bases: readonly KnowledgeBase[] | undefined;
  /** One rules group for a base; the panel adds its heading when there are several bases. */
  readonly rulesFor: (base: KnowledgeBase) => ReactNode;
}

/** The private-section rules of the selected knowledge bases, one group per base. */
export function PrivateSectionsPanel({ bases, rulesFor }: PrivateSectionsPanelProps) {
  return (
    <section className="knowledge-section" aria-labelledby="private-sections-heading">
      <h3 id="private-sections-heading">{t`Private sections`}</h3>
      <p className="muted">{t`Keep parts of your documents, such as Salary or Health, away from the models. Mark Markdown sections by their heading. Never-send sections never reach a model; only-if-allowed sections stay out unless the workspace allows sensitive material.`}</p>
      {bases === undefined ? (
        <p role="status">{t`Reading your knowledge bases…`}</p>
      ) : bases.length === 0 ? (
        <p className="muted">{t`Rules apply once a knowledge base is chosen.`}</p>
      ) : (
        bases.map((base) => (
          <div key={base.id}>
            {bases.length > 1 ? <h4>{knowledgeBaseDisplayName(base.displayName)}</h4> : null}
            {rulesFor(base)}
          </div>
        ))
      )}
    </section>
  );
}

export interface BaseRulesProps {
  readonly rules: readonly SensitivityRule[] | undefined;
  readonly form: RuleForm;
  readonly problems: readonly string[];
  readonly busy: boolean;
  readonly knowledgeBaseId: string;
  readonly onChange: (form: RuleForm) => void;
  readonly onAdd: () => void;
  readonly onRemove: (ruleId: string) => void;
  /** Lowers an imported pull request repository's default; absent, no such button. */
  readonly onAllowRepository?: (rule: SensitivityRule) => void;
}

/** One base's rules as sentences, with a one-line form that adds another. */
export function BaseRules(props: BaseRulesProps) {
  const { rules, form, busy, knowledgeBaseId } = props;
  const set = (patch: Partial<RuleForm>) => props.onChange({ ...form, ...patch });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onAdd();
  }

  return (
    <div className="rules">
      {props.problems.map((problem) => (
        <p key={problem} className="problem" role="alert">
          {problem}
        </p>
      ))}
      {rules === undefined ? (
        <p role="status">{t`Reading the rules…`}</p>
      ) : rules.length === 0 ? (
        <p className="muted">{t`No rules: every section can be used.`}</p>
      ) : (
        <ul className="sources">
          {rules.map((rule) => (
            <li key={rule.id}>
              {ruleSentence(rule)}{" "}
              <button
                type="button"
                className="button button-outline"
                disabled={busy}
                aria-label={t`Remove rule: ${ruleSentence(rule)}`}
                onClick={() => props.onRemove(rule.id)}
              >{t`Remove`}</button>
              {props.onAllowRepository === undefined ||
              pullRequestRepositoryOfRule(rule) === undefined ? null : (
                <>
                  {" "}
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={busy}
                    aria-label={t`Allow pull requests from ${pullRequestRepositoryOfRule(rule) ?? ""}`}
                    onClick={() => props.onAllowRepository?.(rule)}
                  >{t`Allow this repository`}</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="rule-form">
        <select
          aria-label={t`What to do with matching sections`}
          value={form.tier}
          onChange={(event) => set({ tier: event.target.value as RuleForm["tier"] })}
        >
          <option value="never-share">{t`Never send`}</option>
          <option value="sensitive">{t`Send only if allowed`}</option>
        </select>{" "}
        <span>{t`sections whose heading`}</span>{" "}
        <select
          aria-label={t`How the heading matches`}
          value={form.kind}
          onChange={(event) => set({ kind: event.target.value as RuleForm["kind"] })}
        >
          <option value="heading-contains">{t`contains`}</option>
          <option value="heading-path">{t`is under`}</option>
        </select>{" "}
        <input
          id={`rule-heading-${knowledgeBaseId}`}
          aria-label={
            form.kind === "heading-contains"
              ? t`Heading text`
              : t`Headings, top level first, separated by >`
          }
          placeholder={form.kind === "heading-contains" ? t`Salary` : t`Health > Notes`}
          value={form.heading}
          onChange={(event) => set({ heading: event.target.value })}
        />{" "}
        <button className="button button-outline" type="submit" disabled={busy}>
          {t`Add rule`}
        </button>
      </form>
    </div>
  );
}

function LiveBaseRules({
  client,
  knowledgeBaseId,
  onCount,
}: {
  readonly client: ApiClient;
  readonly knowledgeBaseId: string;
  readonly onCount?: ((knowledgeBaseId: string, count: number) => void) | undefined;
}) {
  const state = useSensitivityRules(client, knowledgeBaseId);
  const count = state.rules?.length;
  useEffect(() => {
    if (count !== undefined) onCount?.(knowledgeBaseId, count);
  }, [count, knowledgeBaseId, onCount]);
  return (
    <BaseRules
      knowledgeBaseId={knowledgeBaseId}
      rules={state.rules}
      form={state.form}
      problems={state.problems}
      busy={state.busy}
      onChange={state.setForm}
      onAdd={() => void state.add()}
      onRemove={(ruleId) => void state.remove(ruleId)}
      onAllowRepository={(rule) => void state.allowRepository(rule)}
    />
  );
}

export interface PrivateSectionsProps {
  readonly client: ApiClient;
  readonly bases: readonly KnowledgeBase[] | undefined;
  /** Told each base's rule count once it is read, and again when it changes. */
  readonly onCount?: (knowledgeBaseId: string, count: number) => void;
}

/** The Career evidence page's private-section rules, read and changed through the API. */
export function PrivateSections({ client, bases, onCount }: PrivateSectionsProps) {
  return (
    <PrivateSectionsPanel
      bases={bases}
      rulesFor={(base) => (
        <LiveBaseRules client={client} knowledgeBaseId={base.id} onCount={onCount} />
      )}
    />
  );
}
