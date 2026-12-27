/**
 * The development pseudo-locale (ADR 0012): the English catalog with every letter accented, so a
 * string that bypasses the catalogs stands out. It is worked out when a development host asks for
 * it, so no catalog is kept or shipped for it.
 */
import type { Messages } from "@lingui/core";

const plain = "ABCDEFGHIJKLMNOPQRSTUWYZabcdefghijklmnopqrstuwyz";
const accented = "ÀßĆĎĒƑĜĤĨĴĶĹḾŃŌƤǪŔŚŢŨŴŶŹàƀćďēƒĝĥĩĵķĺḿńōƥǫŕśţũŵŷź";
const accents = new Map([...plain].map((letter, index) => [letter, accented[index] ?? letter]));

/** Accents a message's own words and leaves its element tags, such as `<0>`, as they are. */
function accent(text: string): string {
  return text
    .split(/(<\/?\d+\/?>)/u)
    .map((part, index) =>
      index % 2 === 1 ? part : [...part].map((letter) => accents.get(letter) ?? letter).join(""),
    )
    .join("");
}

/** A compiled message: text, or parts where a list is a value such as `[name, "plural", forms]`. */
function accentMessage(message: unknown): unknown {
  if (typeof message === "string") return accent(message);
  if (!Array.isArray(message)) return message;
  return message.map((part: unknown) => {
    if (!Array.isArray(part)) return accentMessage(part);
    const [name, type, forms] = part as readonly unknown[];
    if (typeof forms !== "object" || forms === null) return part;
    return [
      name,
      type,
      Object.fromEntries(
        Object.entries(forms).map(([form, value]) => [
          form,
          form === "offset" ? value : accentMessage(value),
        ]),
      ),
    ];
  });
}

export function pseudoMessages(english: Messages): Messages {
  return Object.fromEntries(
    Object.entries(english).map(([id, message]) => [id, accentMessage(message)]),
  ) as Messages;
}
