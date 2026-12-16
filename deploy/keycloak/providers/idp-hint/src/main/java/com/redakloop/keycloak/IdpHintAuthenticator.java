package com.redakloop.keycloak;

import org.keycloak.authentication.AuthenticationFlowContext;
import org.keycloak.authentication.authenticators.browser.IdentityProviderAuthenticator;
import org.keycloak.models.AuthenticatorConfigModel;
import org.keycloak.sessions.AuthenticationSessionModel;

/**
 * Sends a person straight to the identity provider that the request's {@code idp_hint} names, once
 * per saved request. Without a hint, a hint for a provider not on the list, or on the second pass,
 * it steps aside and the sign-in page shows as usual. The redirect itself is Keycloak's own, from
 * the Identity Provider Redirector, so a disabled or missing provider also steps aside.
 */
public class IdpHintAuthenticator extends IdentityProviderAuthenticator {

    @Override
    public void authenticate(AuthenticationFlowContext context) {
        AuthenticationSessionModel session = context.getAuthenticationSession();
        AuthenticatorConfigModel config = context.getAuthenticatorConfig();
        String allowed = config == null ? null : config.getConfig().get(IdpHintAuthenticatorFactory.ALLOWED);
        String target = IdpHint.target(
                session.getClientNote(IdpHint.NOTE),
                IdpHint.parseAllowed(allowed),
                session.getAuthNote(IdpHint.USED) != null);
        if (target == null || context.getForwardedErrorMessage() != null) {
            context.attempted();
            return;
        }
        session.setAuthNote(IdpHint.USED, "true");
        redirect(context, target);
    }
}
