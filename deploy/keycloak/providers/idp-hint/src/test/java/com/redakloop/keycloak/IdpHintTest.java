package com.redakloop.keycloak;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.Set;

import org.junit.jupiter.api.Test;

class IdpHintTest {
    private static final Set<String> CLAUDE = Set.of("claude");

    @Test
    void followsAnAllowedHintOnce() {
        assertEquals("claude", IdpHint.target("claude", CLAUDE, false));
        assertNull(IdpHint.target("claude", CLAUDE, true));
    }

    @Test
    void ignoresMissingOrUnknownHints() {
        assertNull(IdpHint.target(null, CLAUDE, false));
        assertNull(IdpHint.target("", CLAUDE, false));
        assertNull(IdpHint.target("google", CLAUDE, false));
        assertNull(IdpHint.target("Claude", CLAUDE, false));
    }

    @Test
    void parsesTheAllowedList() {
        assertEquals(CLAUDE, IdpHint.parseAllowed(null));
        assertEquals(CLAUDE, IdpHint.parseAllowed(" "));
        assertEquals(Set.of("claude", "google"), IdpHint.parseAllowed("claude, google,,claude"));
    }
}
