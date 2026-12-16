package com.redakloop.keycloak;

import java.util.List;

import org.keycloak.Config;
import org.keycloak.authentication.Authenticator;
import org.keycloak.authentication.AuthenticatorFactory;
import org.keycloak.models.AuthenticationExecutionModel.Requirement;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;
import org.keycloak.provider.ProviderConfigProperty;

/** Registers {@link IdpHintAuthenticator} as "Redakloop idp_hint redirector" in the flow editor. */
public class IdpHintAuthenticatorFactory implements AuthenticatorFactory {
    public static final String ID = "redakloop-idp-hint";
    public static final String ALLOWED = "allowedProviders";
    public static final String DEFAULT_ALLOWED = "claude";

    private static final Requirement[] REQUIREMENTS = {Requirement.ALTERNATIVE, Requirement.DISABLED};
    private static final IdpHintAuthenticator SINGLETON = new IdpHintAuthenticator();

    @Override
    public String getId() {
        return ID;
    }

    @Override
    public String getDisplayType() {
        return "Redakloop idp_hint redirector";
    }

    @Override
    public String getHelpText() {
        return "Sends the person to the identity provider that the request's idp_hint names, once, when it is on the allowed list.";
    }

    @Override
    public String getReferenceCategory() {
        return null;
    }

    @Override
    public boolean isConfigurable() {
        return true;
    }

    @Override
    public Requirement[] getRequirementChoices() {
        return REQUIREMENTS;
    }

    @Override
    public boolean isUserSetupAllowed() {
        return false;
    }

    @Override
    public List<ProviderConfigProperty> getConfigProperties() {
        ProviderConfigProperty allowed = new ProviderConfigProperty(
                ALLOWED, "Allowed providers", "Comma-separated identity provider aliases an idp_hint may name.",
                ProviderConfigProperty.STRING_TYPE, DEFAULT_ALLOWED);
        return List.of(allowed);
    }

    @Override
    public Authenticator create(KeycloakSession session) {
        return SINGLETON;
    }

    @Override
    public void init(Config.Scope config) {}

    @Override
    public void postInit(KeycloakSessionFactory factory) {}

    @Override
    public void close() {}
}
