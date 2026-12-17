/**
 * The email for a person who joins the waitlist with an address that already holds an open or
 * redeemed invite. The screen answers them like everyone else, so it reveals nobody; only the
 * mailbox learns that the address already has access, with a link that goes straight to sign-in.
 */

import type { MailMessage } from "@draft-loop/mail";

import type { ApiMail } from "./api-mail.js";
import type { WaitlistMailLocale } from "./waitlist-confirm-mail.js";

/** Emails one access note; resolves whether the provider accepted it, and never rejects. */
export type WaitlistAccessMailer = (input: {
  readonly email: string;
  readonly locale?: WaitlistMailLocale;
}) => Promise<boolean>;

/** The link that opens the provider's sign-in directly (the same return as an invite's). */
export function waitlistAccessLink(serviceUrl: string): string {
  return `${serviceUrl}/#welcome`;
}

function english(link: string): string[] {
  return [
    "Hello,",
    "",
    "Someone, probably you, asked to join the Redakloop beta waitlist with this address. You do not need to wait: this address already has access.",
    "",
    "Sign in here:",
    "",
    link,
    "",
    "Never chose a password? Use the link in your invitation email, or choose Forgot password on the sign-in page.",
    "",
    "If it was not you, ignore this email. Nothing was changed.",
    "",
    "The Redakloop team",
  ];
}

function french(link: string): string[] {
  return [
    "Bonjour,",
    "",
    "Quelqu'un, sans doute vous, a demandé à rejoindre la liste d'attente de la beta de Redakloop avec cette adresse. Inutile d'attendre : cette adresse a déjà accès.",
    "",
    "Connectez-vous ici :",
    "",
    link,
    "",
    "Pas encore de mot de passe ? Utilisez le lien de votre email d'invitation, ou choisissez Mot de passe oublié sur la page de connexion.",
    "",
    "Si ce n'était pas vous, ignorez cet email. Rien n'a été modifié.",
    "",
    "L'équipe Redakloop",
  ];
}

/** The note in the visitor's language, or French then English when unknown. */
export function waitlistAccessMessage(input: {
  readonly serviceUrl: string;
  readonly locale?: WaitlistMailLocale;
}): Pick<MailMessage, "subject" | "text"> {
  const link = waitlistAccessLink(input.serviceUrl);
  if (input.locale === "en") {
    return { subject: "You already have access to Redakloop", text: english(link).join("\n") };
  }
  if (input.locale === "fr") {
    return { subject: "Vous avez déjà accès à Redakloop", text: french(link).join("\n") };
  }
  return {
    subject: "Vous avez déjà accès / You already have access: Redakloop",
    text: [...french(link), "", "----", "", ...english(link)].join("\n"),
  };
}

export function createWaitlistAccessMailer(mail: ApiMail): WaitlistAccessMailer {
  return ({ email, locale }) =>
    mail.send("waitlist_access", {
      to: email,
      ...waitlistAccessMessage({
        serviceUrl: mail.serviceUrl,
        ...(locale === undefined ? {} : { locale }),
      }),
    });
}
