mock_provider "aws" {}

run "isolated_dev_plan" {
  command = plan
  variables {
    environment = "dev"
    bucket_name = "vyracare-nf-dev-example"
  }
  assert {
    condition     = aws_s3_bucket.native.force_destroy == false
    error_message = "Release bucket must not be destroyed while it contains data."
  }
  assert {
    condition     = aws_s3_bucket_public_access_block.native.block_public_policy && aws_s3_bucket_public_access_block.native.block_public_acls
    error_message = "Public bucket access must be blocked."
  }
  assert {
    condition     = aws_s3_bucket_versioning.native.versioning_configuration[0].status == "Enabled"
    error_message = "Bucket versioning must be enabled."
  }
  assert {
    condition     = aws_cloudfront_distribution.native.default_cache_behavior[0].cache_policy_id == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
    error_message = "Experimental delivery must disable CloudFront caching."
  }
  assert {
    condition     = length(aws_cloudfront_distribution.native.custom_error_response) == 0
    error_message = "Missing remote files must not be rewritten to the SPA."
  }
}

run "reject_cross_environment_bucket" {
  command = plan
  variables {
    environment = "hml"
    bucket_name = "vyracare-nf-production-example"
  }
  expect_failures = [aws_s3_bucket.native]
}

run "reject_unknown_environment" {
  command = plan
  variables {
    environment = "unknown"
    bucket_name = "vyracare-nf-dev-example"
  }
  expect_failures = [var.environment]
}

run "verify_scoped_cloudfront_read_policy" {
  command = apply
  variables {
    environment = "hml"
    bucket_name = "vyracare-nf-hml-example"
  }
  assert {
    condition = toset(jsondecode(aws_s3_bucket_policy.native.policy).Statement[0].Resource) == toset([
      "${aws_s3_bucket.native.arn}/releases/hml/*",
      "${aws_s3_bucket.native.arn}/pointers/hml/*"
    ])
    error_message = "CloudFront may read only this environment's release and pointer prefixes."
  }
  assert {
    condition     = jsondecode(aws_s3_bucket_policy.native.policy).Statement[0].Condition.StringEquals["AWS:SourceArn"] == aws_cloudfront_distribution.native.arn
    error_message = "Bucket policy must scope CloudFront access to the new distribution."
  }
  assert {
    condition = (
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[1].Effect == "Deny" &&
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[1].Resource == "${aws_s3_bucket.native.arn}/releases/hml/*" &&
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[1].Condition.Null["s3:if-none-match"] == "true" &&
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[2].Resource == "${aws_s3_bucket.native.arn}/pointers/hml/current.json" &&
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[2].Condition.Null["s3:if-match"] == "true" &&
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[2].Condition.Null["s3:if-none-match"] == "true"
    )
    error_message = "Release and pointer writes must use the appropriate preconditions."
  }
}
