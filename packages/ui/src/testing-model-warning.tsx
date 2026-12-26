import { isTestingOnlyModel } from "@draft-loop/application/model-profile-catalog";
import { t } from "@lingui/core/macro";
import { modelDisplayName } from "./model-profile-presentation.js";

/**
 * What the screens say when a chosen writer or reviewer is a testing-only model (#4117): the run
 * may go ahead, but its CV is not one to send. `null` when neither model is.
 */
export function testingModelWarning(authorModel: string, criticModel: string): string | null {
  const weak = [...new Set([authorModel, criticModel])]
    .filter(isTestingOnlyModel)
    .map(modelDisplayName);
  const [first, second] = weak;
  if (first === undefined) return null;
  return second === undefined
    ? t`${first} is for testing only. It often leaves out important experience, so do not send a CV made with it. Choose a preset for a CV you will send.`
    : t`${first} and ${second} are for testing only. They often leave out important experience, so do not send a CV made with them. Choose a preset for a CV you will send.`;
}

export function TestingModelWarning({
  authorModel,
  criticModel,
}: {
  readonly authorModel: string;
  readonly criticModel: string;
}) {
  const warning = testingModelWarning(authorModel, criticModel);
  return warning === null ? null : (
    <p className="start-confirmation-warning" role="note">
      {warning}
    </p>
  );
}
