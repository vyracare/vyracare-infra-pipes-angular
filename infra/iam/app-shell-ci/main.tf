terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

locals {
  account_id = "510253726006"
  role_name  = "vyracare-app-shell-ci-codeartifact-read"
  github_subjects = [
    "repo:vyracare/vyracare-app-shell:ref:refs/heads/native-five-route-loader-20261220",
    "repo:vyracare/vyracare-app-shell:ref:refs/heads/release/v*"
  ]
}

resource "aws_iam_role" "shell_ci_codeartifact_read" {
  name                 = local.role_name
  description          = "Native Federation shell CI: read-only access to the Vyracare Design System CodeArtifact repository"
  max_session_duration = 3600

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "GitHubActionsTrustedBranchesOnly"
      Effect = "Allow"
      Principal = {
        Federated = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com"
      }
      Action = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        }
        StringLike = {
          "token.actions.githubusercontent.com:sub" = local.github_subjects
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "shell_ci_codeartifact_read" {
  name = "CodeArtifactReadOnly"
  role = aws_iam_role.shell_ci_codeartifact_read.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadDesignSystemRepository"
        Effect   = "Allow"
        Action   = ["codeartifact:GetAuthorizationToken"]
        Resource = "arn:aws:codeartifact:us-east-1:${local.account_id}:domain/vyracare-design-system"
      },
      {
        Sid      = "ReadDesignSystemPackages"
        Effect   = "Allow"
        Action   = ["codeartifact:GetRepositoryEndpoint", "codeartifact:ReadFromRepository"]
        Resource = "arn:aws:codeartifact:us-east-1:${local.account_id}:repository/vyracare-design-system/vyracare-design-system"
      },
      {
        Sid      = "RequestCodeArtifactBearerToken"
        Effect   = "Allow"
        Action   = ["sts:GetServiceBearerToken"]
        Resource = "*"
        Condition = {
          StringEquals = {
            "sts:AWSServiceName" = "codeartifact.amazonaws.com"
          }
        }
      }
    ]
  })
}

output "shell_ci_codeartifact_role_arn" {
  description = "Configure as the AWS_ROLE_ARN Actions secret in vyracare-app-shell."
  value       = aws_iam_role.shell_ci_codeartifact_read.arn
}
