package com.redakloop.keycloak;

import java.util.Set;

/**
 * Decides which identity provider an authorization request's {@code idp_hint} asks for. Keycloak
 * reads only its own {@code kc_idp_hint}; Claude sends {@code idp_hint=claude} when a person picks
 * "Continue with Claude" while connecting a connector. Keycloak keeps a parameter it does not know
 * as the client note {@code client_request_param_<name>}.
 */
final class IdpHint {
    static final String NOTE = "client_request_param_idp_hint";
    /** Set once the hint has sent the person to the provider, so a return to the form never loops. */
    static final String USED = "redakloop.idp_hint.used";

    private IdpHint() {}

    /**
     * The provider alias to send the person to, or null to show the sign-in page.
     *
     * @param hint the request's idp_hint, or null
     * @param allowed the aliases a hint may name
     * @param alreadyUsed whether this saved request already followed its hint
     */
    static String target(String hint, Set<String> allowed, boolean alreadyUsed) {
        if (alreadyUsed || hint == null) return null;
        String alias = hint.trim();
        return allowed.contains(alias) ? alias : null;
    }

    /** Parses the authenticator's comma-separated list of aliases. */
    static Set<String> parseAllowed(String value) {
        if (value == null || value.isBlank()) return Set.of(IdpHintAuthenticatorFactory.DEFAULT_ALLOWED);
        return Set.of(java.util.Arrays.stream(value.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .distinct()
                .toArray(String[]::new));
    }
}
