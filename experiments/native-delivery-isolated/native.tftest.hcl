mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
}

run "isolated_dev_plan" {
  command = plan
  variables {
    environment          = "dev"
    bucket_name          = "vyracare-nf-dev-example"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-dev-maintenance-123456abcdef"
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
    environment          = "hml"
    bucket_name          = "vyracare-nf-production-example"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-hml-maintenance-123456abcdef"
  }
  expect_failures = [aws_s3_bucket.native]
}

run "reject_unknown_environment" {
  command = plan
  variables {
    environment          = "unknown"
    bucket_name          = "vyracare-nf-dev-example"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-dev-maintenance-123456abcdef"
  }
  expect_failures = [var.environment]
}

run "verify_scoped_cloudfront_read_policy" {
  command = apply
  variables {
    environment          = "hml"
    bucket_name          = "vyracare-nf-hml-example"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-hml-maintenance-123456abcdef"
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
  assert {
    condition = (
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[3].Effect == "Deny" &&
      toset(jsondecode(aws_s3_bucket_policy.native.policy).Statement[3].Action) == toset(["s3:DeleteObject", "s3:DeleteObjectVersion"]) &&
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[3].Condition.ArnNotEquals["aws:PrincipalArn"] == var.maintenance_role_arn
    )
    error_message = "Deletion must be denied except for the explicitly configured maintenance role."
  }
}

run "reject_cross_environment_maintenance_role" {
  command = plan
  variables {
    environment          = "hml"
    bucket_name          = "vyracare-nf-hml-example"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-production-maintenance-123456abcdef"
  }
  expect_failures = [aws_s3_bucket.native]
}

run "reject_cross_account_maintenance_role" {
  command = plan
  variables {
    environment          = "dev"
    bucket_name          = "vyracare-nf-dev-example"
    maintenance_role_arn = "arn:aws:iam::999999999999:role/vyracare-nf-dev-maintenance-123456abcdef"
  }
  expect_failures = [aws_s3_bucket.native]
}

run "reject_existing_dashboard_dev_bucket" {
  command = plan
  variables {
    environment          = "dev"
    bucket_name          = "vyracare-app-dashboard-mfe-dev"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-dev-maintenance-123456abcdef"
  }
  expect_failures = [var.bucket_name]
}

run "reject_existing_dashboard_hml_shared_bucket" {
  command = plan
  variables {
    environment          = "hml"
    bucket_name          = "vyracare-app-dashboard-mfe"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-hml-maintenance-123456abcdef"
  }
  expect_failures = [var.bucket_name]
}

run "reject_existing_dashboard_production_shared_bucket" {
  command = plan
  variables {
    environment          = "production"
    bucket_name          = "vyracare-app-dashboard-mfe"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-production-maintenance-123456abcdef"
  }
  expect_failures = [var.bucket_name]
}

run "verify_production_origin_scope_and_errors" {
  command = apply
  variables {
    environment          = "production"
    bucket_name          = "vyracare-nf-production-example"
    maintenance_role_arn = "arn:aws:iam::123456789012:role/vyracare-nf-production-maintenance-123456abcdef"
  }
  assert {
    condition = (
      aws_cloudfront_origin_access_control.native.signing_behavior == "always" &&
      aws_cloudfront_origin_access_control.native.signing_protocol == "sigv4" &&
      length(aws_cloudfront_distribution.native.custom_error_response) == 0 &&
      toset(jsondecode(aws_s3_bucket_policy.native.policy).Statement[0].Resource) == toset([
        "${aws_s3_bucket.native.arn}/releases/production/*",
        "${aws_s3_bucket.native.arn}/pointers/production/*"
      ]) &&
      jsondecode(aws_s3_bucket_policy.native.policy).Statement[0].Condition.StringEquals["AWS:SourceArn"] == aws_cloudfront_distribution.native.arn
    )
    error_message = "Production pilot must use signed scoped access without SPA error rewrites."
  }
}
