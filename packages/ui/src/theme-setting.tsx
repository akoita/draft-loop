import { t } from "@lingui/core/macro";

import { themePreferenceLabel, themePreferences, useThemePreference } from "./theme.js";

/** The Theme setting in Settings: the three choices in one row, the current one pressed. */
export function ThemeSetting() {
  const [preference, choose] = useThemePreference();
  return (
    <section className="display-setting settings-row" aria-labelledby="theme-setting-heading">
      <h3 id="theme-setting-heading">{t`Theme`}</h3>
      <div className="display-setting-segments">
        {themePreferences.map((option) => (
          <button
            key={option}
            type="button"
            className="display-setting-segment"
            aria-pressed={option === preference}
            onClick={() => choose(option)}
          >
            {themePreferenceLabel(option)}
          </button>
        ))}
      </div>
    </section>
  );
}
