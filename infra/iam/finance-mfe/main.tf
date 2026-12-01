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
  subject    = "repo:vyracare@232079025/vyracare-app-finance-mfe@1455344612:ref:refs/heads"
}

resource "aws_iam_role" "finance_ci" {
  name        = "vyracare-finance-mfe-ci-codeartifact"
  description = "CI financeiro: leitura CodeArtifact via GitHub OIDC"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com" }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike = { "token.actions.githubusercontent.com:sub" = [
          "${local.subject}/feat/*", "${local.subject}/fix/*", "${local.subject}/feature/*", "${local.subject}/release/*"
        ] }
      }
    }]
  })
}

resource "aws_iam_role_policy" "finance_ci_read" {
  name = "CodeArtifactRead"
  role = aws_iam_role.finance_ci.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["codeartifact:GetAuthorizationToken"], Resource = "arn:aws:codeartifact:us-east-1:${local.account_id}:domain/vyracare-design-system" },
      { Effect = "Allow", Action = ["codeartifact:GetRepositoryEndpoint", "codeartifact:ReadFromRepository"], Resource = "arn:aws:codeartifact:us-east-1:${local.account_id}:repository/vyracare-design-system/vyracare-design-system" },
      { Effect = "Allow", Action = "sts:GetServiceBearerToken", Resource = "*", Condition = { StringEquals = { "sts:AWSServiceName" = "codeartifact.amazonaws.com" } } }
    ]
  })
}
