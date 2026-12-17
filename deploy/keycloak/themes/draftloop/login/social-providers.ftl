<#-- Keycloak 26.8.3's social-providers.ftl, with Claude's and Google's buttons in place of the generic one. -->
<#import "divider.ftl" as divider>
<#macro show social>
  <#assign useGrid = (social.providers?size gt 3)>
  <@divider.or text=msg(useGrid?then("identity-provider-login-label-divider", "orLabel")) />
  <div id="kc-social-providers" class="${properties.kcFormSocialAccountSectionClass!}">
      <ul class="${properties.kcFormSocialAccountListClass!} <#if useGrid>${properties.kcFormSocialAccountListGridClass!}</#if>">
          <#list social.providers as p>
              <li class="<#if useGrid>${properties.kcFormSocialAccountGridItem!}<#else>${properties.kcFormSocialAccountListItemClass!}</#if>">
                  <#-- Claude's own button, as Anthropic's sign-in button rules require (README.md, Sign in with Claude). -->
                  <#if p.alias == "claude">
                    <a data-once-link id="social-claude" class="claude-button" type="button" href="${p.loginUrl}">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                        <path fill="#D97757" d="M11.376 24L10.776 23.544L10.44 22.8L10.776 21.312L11.16 19.392L11.472 17.856L11.76 15.96L11.928 15.336L11.904 15.288L11.784 15.312L10.344 17.28L8.16 20.232L6.432 22.056L6.024 22.224L5.304 21.864L5.376 21.192L5.784 20.616L8.16 17.568L9.6 15.672L10.536 14.592L10.512 14.448H10.464L4.128 18.576L3 18.72L2.496 18.264L2.568 17.52L2.808 17.28L4.704 15.96L9.432 13.32L9.504 13.08L9.432 12.96H9.192L8.4 12.912L5.712 12.84L3.384 12.744L1.104 12.624L0.528 12.504L0 11.784L0.048 11.424L0.528 11.112L1.224 11.16L2.736 11.28L5.016 11.424L6.672 11.52L9.12 11.784H9.504L9.552 11.616L9.432 11.52L9.336 11.424L6.96 9.84L4.416 8.16L3.072 7.176L2.352 6.672L1.992 6.216L1.848 5.208L2.496 4.488L3.384 4.56L3.6 4.608L4.488 5.304L6.384 6.768L8.88 8.616L9.24 8.904L9.408 8.808V8.736L9.24 8.472L7.896 6.024L6.456 3.528L5.808 2.496L5.64 1.872C5.576 1.656 5.544 1.416 5.544 1.152L6.288 0.144001L6.696 0L7.704 0.144001L8.112 0.504001L8.736 1.92L9.72 4.152L11.28 7.176L11.736 8.088L11.976 8.904L12.072 9.168H12.24V9.024L12.36 7.296L12.6 5.208L12.84 2.52L12.912 1.752L13.296 0.840001L14.04 0.360001L14.616 0.624001L15.096 1.32L15.024 1.752L14.76 3.6L14.184 6.504L13.824 8.472H14.04L14.28 8.208L15.264 6.912L16.92 4.848L17.64 4.032L18.504 3.12L19.056 2.688H20.088L20.832 3.816L20.496 4.992L19.44 6.336L18.552 7.464L17.28 9.168L16.512 10.536L16.584 10.632H16.752L19.608 10.008L21.168 9.744L22.992 9.432L23.832 9.816L23.928 10.2L23.592 11.016L21.624 11.496L19.32 11.952L15.888 12.768L15.84 12.792L15.888 12.864L17.424 13.008L18.096 13.056H19.728L22.752 13.272L23.544 13.8L24 14.424L23.928 14.928L22.704 15.528L21.072 15.144L17.232 14.232L15.936 13.92H15.744V14.016L16.848 15.096L18.84 16.896L21.36 19.224L21.48 19.8L21.168 20.28L20.832 20.232L18.624 18.552L17.76 17.808L15.84 16.2H15.72V16.368L16.152 17.016L18.504 20.544L18.624 21.624L18.456 21.96L17.832 22.176L17.184 22.056L15.792 20.136L14.376 17.952L13.224 16.008L13.104 16.104L12.408 23.352L12.096 23.712L11.376 24Z"/>
                      </svg>
                      ${msg("draftloopContinueWithClaude")}
                    </a>
                  <#-- Google's own button, as Google's sign-in branding rules require (README.md, Sign in with Google). -->
                  <#elseif p.alias == "google">
                    <a data-once-link id="social-google" class="google-button" type="button" href="${p.loginUrl}">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
                        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                      </svg>
                      ${msg("draftloopContinueWithGoogle")}
                    </a>
                  <#else>
                  <a data-once-link data-disabled-class="${properties.kcFormSocialAccountListButtonDisabledClass!}" id="social-${p.alias}"
                          class="${properties.kcFormSocialAccountListButtonClass!}" aria-label="<#if useGrid>${p.displayName!}<#else>${msg("signInWithProvider", p.displayName!)}</#if>"
                          type="button" href="${p.loginUrl}">
                        <#if p.iconClasses?has_content>
                            <span class="${p.iconClasses!}">
                                <#if useGrid>
                                    ${p.displayName!}
                                <#else>
                                    ${msg("signInWithProvider", p.displayName!)}
                                </#if>
                            </span>
                        <#else>
                        <#switch p.providerId>
                            <#case "github">
                            <#case "instagram">
                            <#case "twitter">
                                <#if darkMode>
                                    <picture>
                                        <source srcset="${url.resourcesPath}/img/social/${p.providerId}-light.svg" media="(prefers-color-scheme: dark)">
                                        <img src="${url.resourcesPath}/img/social/${p.providerId}.svg" aria-hidden="true" alt="">
                                    </picture>
                                <#else>
                                    <img src="${url.resourcesPath}/img/social/${p.providerId}.svg" aria-hidden="true" alt="">
                                </#if>
                                <#break>
                            <#case "google">
                            <#case "facebook">
                            <#case "gitlab">
                            <#case "linkedin-openid-connect">
                            <#case "microsoft">
                            <#case "bitbucket">
                            <#case "stackoverflow">
                            <#case "paypal">
                            <#case "openshift-v4">
                                <img src="${url.resourcesPath}/img/social/${p.providerId}.svg" aria-hidden="true" alt="">
                                <#break>
                            <#default>
                                <#if darkMode>
                                    <picture>
                                        <source srcset="${url.resourcesPath}/img/social/default-light.svg" media="(prefers-color-scheme: dark)">
                                        <img src="${url.resourcesPath}/img/social/default.svg" aria-hidden="true" alt="">
                                    </picture>
                                <#else>
                                    <img src="${url.resourcesPath}/img/social/default.svg" aria-hidden="true" alt="">
                                </#if>
                        </#switch>
                            <span class="${properties.kcFormSocialAccountNameClass!}"><#if useGrid>${p.displayName!}<#else>${msg("signInWithProvider", p.displayName!)}</#if></span>
                        </#if>
                  </a>
                  </#if>
              </li>
          </#list>
      </ul>
  </div>
  <#-- Sign-up is closed during the invite-only beta, so newcomers are pointed to the web waitlist.
       draftloopWebUrl comes from the Keycloak service's REDAKLOOP_WEB_URL (theme.properties). -->
  <#if (properties.draftloopWebUrl!"")?has_content>
    <p id="draftloop-join" class="draftloop-join">${msg("draftloopNewHere")} <a href="${properties.draftloopWebUrl}">${msg("draftloopJoinWaitlist")}</a></p>
  </#if>
</#macro>
