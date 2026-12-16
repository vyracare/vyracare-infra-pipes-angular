# OIDC subject used by the Native release IAM design

This note records an offline correction to `release-iam-design.cjs`. It does not create or update IAM roles, GitHub OIDC settings, environments, or deployments.

## Observed identity

The Dashboard repository's real OIDC subject used the immutable owner and repository identifiers:

```text
repo:vyracare@232079025/vyracare-app-dashboard-mfe@1455344612:environment:dev
```

The previous design generated the older display-name-only form (`repo:vyracare/vyracare-app-dashboard-mfe:environment:dev`), so its exact `sub` condition did not match that token. The design now uses the observed immutable repository segment for dev, hml, and production, retaining the environment suffix per role.

The design also keeps exact `aud`, `ref`, and pinned `job_workflow_ref` conditions. Because the default subject contains the environment context, the branch is checked separately in `ref`; the reusable workflow is checked separately at its immutable SHA. The real token's `sub` should be rechecked whenever GitHub OIDC settings, repository ownership, or workflow environment changes.

## GitHub and AWS documentation nuance

GitHub's AWS-specific guide says “Support for custom claims for OIDC is unavailable in AWS.” The current AWS IAM condition-key reference, however, explicitly lists GitHub condition keys for `ref`, `environment`, and `job_workflow_ref`; AWS's IAM document history also notes `job_workflow_ref` as an accepted identity-provider scoping claim. This design uses those GitHub-provided claims only, not repository custom-property claims (`repo_property_*`). The exact conditions still require validation against an actual issued token and AWS policy tooling before a real role is provisioned.

Sources:

- [GitHub: Configuring OpenID Connect in Amazon Web Services](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
- [GitHub: OpenID Connect reference](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims)
- [AWS: IAM and AWS STS condition context keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html#condition-keys-wif)
- [AWS: IAM document history](https://docs.aws.amazon.com/IAM/latest/UserGuide/document-history.html)

## Validation status and limits

The unit tests use synthetic signed JWTs to verify exact subject, audience, ref, environment, and reusable-workflow matching. They do not represent an independently captured live token. The previous Access Analyzer attempt was denied by IAM permissions, and no policy, role, GitHub repository OIDC configuration, or environment was changed as part of this correction.

Before provisioning a pilot role, obtain a fresh token from each intended GitHub Environment and confirm its `aud`, `sub`, `ref`, `environment`, `repository`, `job_workflow_ref`, and `job_workflow_sha` claims against the policy. Then run AWS Access Analyzer or an authorized IAM policy simulator, and only then follow the separately approved pilot provisioning process.
