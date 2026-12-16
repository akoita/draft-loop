# The hosted service's Keycloak, with its build options baked in so it starts with
# `start --optimized` instead of rebuilding itself at every start. Built from the repository
# root: `docker build -f deploy/keycloak/Dockerfile .`. It holds no realm, secret or setting:
# the deployment supplies those at run time.
#
# A cold start of the stock image runs Keycloak's build step before anything else, which on one
# vCPU adds tens of seconds to the first sign-in after the service scaled to zero.

# Redakloop's provider (providers/idp-hint): follows the idp_hint that Claude sends when a person
# picks "Continue with Claude" while connecting our connector. Its tests run here.
FROM docker.io/library/maven:3.9.11-eclipse-temurin-21 AS provider
WORKDIR /src
COPY deploy/keycloak/providers/idp-hint/ ./
RUN mvn --batch-mode --no-transfer-progress package

FROM docker.io/keycloak/keycloak:26.8.3@sha256:d4b6ba7b426d96b94d4b47d631d6eaa435c86a4857785491522aec92c51bc222 AS build
COPY --from=provider /src/target/keycloak-idp-hint.jar /opt/keycloak/providers/

# Build options only. Run-time options (database URL, credentials, hostname, proxy headers) stay
# with the deployment. A deployment that sets a different value for one of these must rebuild.
ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_CACHE=local
RUN /opt/keycloak/bin/kc.sh build

FROM docker.io/keycloak/keycloak:26.8.3@sha256:d4b6ba7b426d96b94d4b47d631d6eaa435c86a4857785491522aec92c51bc222
COPY --from=build /opt/keycloak/ /opt/keycloak/
# Redakloop's email and sign-in theme (README.md); the realm picks it with emailTheme and
# loginTheme, which the deployment sets.
COPY --chown=1000:0 deploy/keycloak/themes/ /opt/keycloak/themes/
ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_CACHE=local
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
CMD ["start", "--optimized"]
