import { t } from "@lingui/core/macro";
import { type ReactNode, useState } from "react";

import { useDisplayPreference } from "./display-preference.js";
import { takesSimplePath } from "./simple-path.js";

export interface ChosenForYouProps {
  /** What Redakloop chose, each in a few words, such as "One page" or "English". */
  readonly choices: readonly string[];
  /** The detailed controls, shown in place when the person selects Change. */
  readonly children?: ReactNode;
}

/**
 * The one line that says what Redakloop decided on the simple path (#3597). Change opens the
 * detailed controls in place, so no choice is hidden for good. Show everything shows the controls
 * themselves and no line.
 */
export function ChosenForYou({ choices, children }: ChosenForYouProps) {
  const { preference } = useDisplayPreference();
  const [changing, setChanging] = useState(false);
  if (!takesSimplePath(preference.mode)) return <>{children}</>;
  if (choices.length === 0 && children === undefined) return null;
  return (
    <div className="chosen-for-you">
      <p className="chosen-for-you-line">
        <span className="chosen-for-you-label">{t`Chosen for you:`}</span> {choices.join(" · ")}
        {children === undefined || changing ? null : (
          <>
            {" · "}
            <button
              className="chosen-for-you-change"
              type="button"
              onClick={() => setChanging(true)}
            >{t`Change`}</button>
          </>
        )}
      </p>
      {changing ? <div className="chosen-for-you-controls">{children}</div> : null}
    </div>
  );
}
