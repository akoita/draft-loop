import { t } from "@lingui/core/macro";

import { AdvancedOption, AdvancedOptions } from "./advanced-options.js";
import {
  rawJobDescriptionChoiceLabel,
  rawJobDescriptionChoiceNote,
  rawJobDescriptionOverDraftLabel,
} from "./start-requirements-model.js";

/** The choice to start from the raw job description while the brief is still a draft. */
export interface RawJobDescriptionOption {
  readonly chosen: boolean;
  readonly disabled?: boolean;
  readonly onChange: (chosen: boolean) => void;
}

export interface StartAdvancedOptionsProps {
  /** Absent when the run has reviewed requirements or no job description to fall back to. */
  readonly rawJobDescription?: RawJobDescriptionOption | null;
}

/** What is not at its default before a start, for the folded Advanced options line. */
export function startAdvancedNote(props: StartAdvancedOptionsProps): string | null {
  return props.rawJobDescription?.chosen === true ? t`raw job description` : null;
}

/**
 * The review step's one Advanced options section: the requirements a run starts from. Starting
 * from the raw job description is never a silent fallback, so the line under the fold states it
 * while it is chosen.
 */
export function StartAdvancedOptions(props: StartAdvancedOptionsProps) {
  const { rawJobDescription = null } = props;
  if (rawJobDescription === null) return null;
  return (
    <section aria-label={t`Advanced options for this run`}>
      <AdvancedOptions note={startAdvancedNote(props)}>
        {
          <AdvancedOption
            title={rawJobDescriptionChoiceLabel()}
            state={rawJobDescription.chosen ? t`On` : t`Off`}
            effect={rawJobDescriptionChoiceNote()}
          >
            <button
              className="button button-outline"
              type="button"
              aria-pressed={rawJobDescription.chosen}
              disabled={rawJobDescription.disabled ?? false}
              onClick={() => rawJobDescription.onChange(!rawJobDescription.chosen)}
            >
              {rawJobDescription.chosen
                ? t`Wait for the reviewed requirements`
                : t`Use the raw job description`}
            </button>
          </AdvancedOption>
        }
      </AdvancedOptions>
      {rawJobDescription.chosen ? (
        <p className="start-requirements-line" role="status">
          {rawJobDescriptionOverDraftLabel()}
        </p>
      ) : null}
    </section>
  );
}
