# Dashboard OIDC subject and AWS condition-key evidence

This is an offline evidence note. It does not create or update IAM roles, GitHub OIDC settings, environments, or deployments.

## Subject format to use

The Dashboard repository was created on 2025-09-13. GitHub REST reports repository ID `1056181908`, owner ID `232079025`, and OIDC customization `use_default: true` with `include_claim_keys: null`. The real dev subject used by the authenticated check is therefore the default environment form:

```text
repo:vyracare/vyracare-app-dashboard-mfe:environment:dev
```

Do not put the owner and repository IDs into `sub` while the repository uses the default template. Those IDs are separate claims (`repository_owner_id` and `repository_id`). The immutable subject form would be `repo:vyracare@232079025/vyracare-app-dashboard-mfe@1056181908:environment:dev`, but it requires the repository to use immutable subject claims; that is not the current configuration. A prior design used the wrong repository ID `1455344612` (the Finance MFE ID) and must not be used.

The live AWS `AssumeRoleWithWebIdentity` check in [run #49328813525](https://github.com/vyracare/vyracare-infra-pipes-angular/actions/runs/49328813525) succeeded with the reusable workflow pinned at `a8d8376edfe61d2b5a49c070cc749549dd5f1c1a`. Its verifier compared the token subject to the default, name-based value above. This corroborates keeping the existing default subject in the design.

## AWS condition keys and GitHub documentation

The trust design retains exact `aud`, `sub`, `ref`, and pinned `job_workflow_ref` conditions. The current AWS IAM condition-key reference lists GitHub mappings for `ref`, `environment`, and `job_workflow_ref`; AWS's IAM document history records `job_workflow_ref` as an accepted identity-provider scoping claim. The GitHub AWS guide still has a general note that support for custom OIDC claims is unavailable in AWS. For this design, use the AWS provider's explicitly documented condition keys for GitHub-provided claims, and do not rely on GitHub repository custom-property claims such as `repo_property_*`.

Access Analyzer was run read-only against the generated uploader/promoter permissions and trust policies for all three synthetic pilot environments. It returned no `ERROR` or `SECURITY_WARNING`; the findings were the existing S3 wildcard warning and audience-type suggestion. This validation does not modify AWS and does not prove that an actual pilot IAM role or environment exists.

## Optional immutable-ID defense

The AWS condition-key reference supports the GitHub `repository_id` and `repository_owner_id` claims. Adding exact conditions for `1056181908` and `232079025` could provide an extra immutable identity guard while retaining the current `sub`. That guard is deliberately not added yet: the existing real-token verifier and successful STS run did not assert those two claims. Before adding it to a trust policy, update the verifier to require them, capture and validate a fresh token in the intended GitHub Environment, and rerun the live STS check. No IAM configuration was changed here.

## Sources

- [GitHub: Configuring OpenID Connect in Amazon Web Services](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
- [GitHub: OpenID Connect reference](https://docs.github.com/en/actions/reference/security/oidc)
- [AWS: IAM and AWS STS condition context keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html#condition-keys-wif)
- [AWS: IAM document history](https://docs.aws.amazon.com/IAM/latest/UserGuide/document-history.html)
