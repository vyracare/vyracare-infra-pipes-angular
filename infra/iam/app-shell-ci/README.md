# Shell CI CodeArtifact read role

This module defines a GitHub Actions OIDC role for the Native Federation shell CI. Its trust policy permits only pushes whose subject is `repo:vyracare/vyracare-app-shell:ref:refs/heads/native-five-route-loader-20261220`. It does not trust pull request events or other branches.

The inline policy grants only the CodeArtifact actions needed to authenticate npm and read the `vyracare-design-system` repository. It has no S3, CloudFront, IAM administration, or deployment permissions. The module references the account's GitHub OIDC provider; it does not create that provider.

## Administrative apply

1. An AWS administrator confirms the GitHub OIDC provider exists in account `510253726006` and uses the organization's protected Terraform state backend. This directory intentionally does not define a backend or store credentials/state.
2. Check whether the role name `vyracare-app-shell-ci-codeartifact-read` already exists. If it does, import it into the protected state before planning.
3. Run `terraform init`, review `terraform plan`, and apply through the approved administrator process. Confirm the plan contains only this role and its inline CodeArtifact read policy.
4. Copy the `shell_ci_codeartifact_role_arn` output into the `AWS_ROLE_ARN` Actions secret for `vyracare-app-shell`. If configured as an organization secret, grant access only to that repository.

The current shell validation workflow also runs on `pull_request`. This role intentionally cannot be assumed from that event; keep the pull request path from receiving AWS credentials. The PR-triggered check needs a separate safe validation path before it can pass. Do not broaden this trust to `pull_request` to make the check green.

If the trusted CI branch is renamed, update this exact subject and the shell workflow branch filter together, then review the policy change before applying it.
