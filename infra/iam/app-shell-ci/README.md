# Shell CI CodeArtifact read role

This module defines a GitHub Actions OIDC role for the Native Federation shell CI. Its trust policy permits only the existing pinned branch `native-five-route-loader-20261220` and versioned release branches matching `release/v*` in `vyracare-app-shell`. It does not trust pull request events, other repositories, or other branches.

The release-branch subject lets the shell's push-triggered release CI authenticate to CodeArtifact when it validates the release branch before opening a PR to `main`. The role remains read-only: it grants only the CodeArtifact actions needed to authenticate npm and read the `vyracare-design-system` repository. It has no S3, CloudFront, IAM administration, or deployment permissions. Deployment continues through the separate deployment credential path. The module references the account's GitHub OIDC provider; it does not create that provider.

## Administrative apply

1. An AWS administrator confirms the GitHub OIDC provider exists in account `510253726006` and uses the organization's protected Terraform state backend. This directory intentionally does not define a backend or store credentials/state.
2. Check whether the role name `vyracare-app-shell-ci-codeartifact-read` already exists. If it does, import it into the protected state before planning.
3. Run `terraform init`, review `terraform plan`, and apply through the approved administrator process. Confirm the plan contains only the trust-policy update on this role and its unchanged inline CodeArtifact read policy.
4. Confirm the `AWS_ROLE_ARN` Actions secret in `vyracare-app-shell` still points to this role. If configured as an organization secret, grant access only to that repository.

The CI role intentionally cannot be assumed from `pull_request` events. Keep PR-triggered checks from receiving AWS credentials; do not add `pull_request` or an unscoped wildcard to this trust.

If the CI release naming convention changes, update the exact release pattern and the shell workflow branch filter together, then review the policy change before applying it.
