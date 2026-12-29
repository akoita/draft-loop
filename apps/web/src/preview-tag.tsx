import { t } from "@lingui/core/macro";

/** Tells a person that other people do not see this part yet; nothing once everyone does. */
export function PreviewTag({ preview }: { readonly preview: true | undefined }) {
  if (preview === undefined) return null;
  return (
    <p>
      <span className="evidence-file-tag">
        {t({ context: "label of a feature few accounts see yet", message: "Preview" })}
      </span>{" "}
      {t`Your account sees this before everyone else.`}
    </p>
  );
}
