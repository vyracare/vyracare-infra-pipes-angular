resource "aws_iam_role" "finance_deploy_hml" {
  name        = "vyracare-finance-mfe-hml-deploy"
  description = "Deploy de homologacao financeiro via GitHub OIDC"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com" }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike   = { "token.actions.githubusercontent.com:sub" = "${local.subject}/release/*" }
      }
    }]
  })
}

resource "aws_iam_role_policy" "finance_deploy_hml" {
  name = "FinanceHmlDeploy"
  role = aws_iam_role.finance_deploy_hml.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["codeartifact:GetAuthorizationToken"], Resource = "arn:aws:codeartifact:us-east-1:${local.account_id}:domain/vyracare-design-system" },
      { Effect = "Allow", Action = ["codeartifact:GetRepositoryEndpoint", "codeartifact:ReadFromRepository"], Resource = "arn:aws:codeartifact:us-east-1:${local.account_id}:repository/vyracare-design-system/vyracare-design-system" },
      { Effect = "Allow", Action = "sts:GetServiceBearerToken", Resource = "*", Condition = { StringEquals = { "sts:AWSServiceName" = "codeartifact.amazonaws.com" } } },
      { Effect = "Allow", Action = ["s3:ListBucket", "s3:GetBucketLocation"], Resource = "arn:aws:s3:::vyracare-app-finance-mfe-hml" },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "arn:aws:s3:::vyracare-app-finance-mfe-hml/*" },
      { Effect = "Allow", Action = "cloudfront:ListDistributions", Resource = "*" },
      { Effect = "Allow", Action = ["cloudfront:GetDistribution", "cloudfront:GetDistributionConfig", "cloudfront:UpdateDistribution", "cloudfront:CreateInvalidation"], Resource = "arn:aws:cloudfront::${local.account_id}:distribution/E3BWRXES4JTVKC" }
    ]
  })
}
