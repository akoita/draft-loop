/** An on or off setting whose name and effect are texts elsewhere on the page. */
export function SettingSwitch({
  labelledBy,
  describedBy,
  on,
  disabled,
  onChange,
}: {
  readonly labelledBy: string;
  readonly describedBy?: string;
  readonly on: boolean;
  readonly disabled: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="review-share-switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}
