terraform {
  required_version = ">= 1.7.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "hml", "production"], var.environment)
    error_message = "Expected dev, hml or production."
  }
}

variable "bucket_name" {
  type = string
  validation {
    condition     = can(regex("^vyracare-nf-(dev|hml|production)-[a-z0-9][a-z0-9-]{2,31}$", var.bucket_name))
    error_message = "Expected an isolated Vyracare Native Federation bucket name."
  }
}

variable "maintenance_role_arn" {
  type = string
  validation {
    condition     = can(regex("^arn:aws:iam::[0-9]{12}:role/vyracare-nf-(dev|hml|production)-maintenance-[a-f0-9]{12}$", var.maintenance_role_arn))
    error_message = "Expected an explicit isolated Native Federation maintenance role ARN."
  }
}

data "aws_caller_identity" "current" {}

locals {
  allowed_bucket_prefix = "vyracare-nf-${var.environment}-"
  caching_disabled_id   = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
}

resource "aws_s3_bucket" "native" {
  bucket        = var.bucket_name
  force_destroy = false
  lifecycle {
    precondition {
      condition     = startswith(var.bucket_name, local.allowed_bucket_prefix)
      error_message = "Bucket environment must match the configured environment."
    }
    precondition {
      condition     = can(regex("^arn:aws:iam::[0-9]{12}:role/vyracare-nf-${var.environment}-maintenance-[a-f0-9]{12}$", var.maintenance_role_arn))
      error_message = "Maintenance role environment must match the bucket environment."
    }
    precondition {
      condition     = startswith(var.maintenance_role_arn, "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/")
      error_message = "Maintenance role must be in the same AWS account."
    }
  }
}

resource "aws_s3_bucket_public_access_block" "native" {
  bucket                  = aws_s3_bucket.native.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "native" {
  bucket = aws_s3_bucket.native.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_cloudfront_origin_access_control" "native" {
  name                              = var.bucket_name
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_response_headers_policy" "native" {
  name = var.bucket_name
  cors_config {
    access_control_allow_credentials = false
    access_control_allow_headers { items = ["*"] }
    access_control_allow_methods { items = ["GET", "HEAD", "OPTIONS"] }
    access_control_allow_origins { items = ["*"] }
    origin_override = true
  }
}

resource "aws_cloudfront_distribution" "native" {
  enabled             = true
  is_ipv6_enabled     = true
  price_class         = "PriceClass_100"
  comment             = "Experimental isolated Native Federation delivery (${var.environment})"
  wait_for_deployment = true

  origin {
    domain_name              = aws_s3_bucket.native.bucket_regional_domain_name
    origin_id                = "native-root"
    origin_access_control_id = aws_cloudfront_origin_access_control.native.id
  }

  default_cache_behavior {
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD"]
    target_origin_id           = "native-root"
    viewer_protocol_policy     = "redirect-to-https"
    cache_policy_id            = local.caching_disabled_id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.native.id
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate { cloudfront_default_certificate = true }
}

resource "aws_s3_bucket_policy" "native" {
  bucket = aws_s3_bucket.native.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "CloudFrontReadOnlyEnvironmentPrefixes"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource = [
          "${aws_s3_bucket.native.arn}/releases/${var.environment}/*",
          "${aws_s3_bucket.native.arn}/pointers/${var.environment}/*"
        ]
        Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.native.arn } }
      },
      {
        Sid       = "DenyUnconditionalReleaseWrites"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.native.arn}/releases/${var.environment}/*"
        Condition = {
          Null = { "s3:if-none-match" = "true" }
          Bool = { "s3:ObjectCreationOperation" = "true" }
        }
      },
      {
        Sid       = "DenyUnconditionalPointerWrites"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.native.arn}/pointers/${var.environment}/current.json"
        Condition = {
          Null = { "s3:if-match" = "true", "s3:if-none-match" = "true" }
          Bool = { "s3:ObjectCreationOperation" = "true" }
        }
      },
      {
        Sid       = "DenyDeletionExceptMaintenance"
        Effect    = "Deny"
        Principal = "*"
        Action    = ["s3:DeleteObject", "s3:DeleteObjectVersion"]
        Resource = [
          "${aws_s3_bucket.native.arn}/releases/${var.environment}/*",
          "${aws_s3_bucket.native.arn}/pointers/${var.environment}/*"
        ]
        Condition = { ArnNotEquals = { "aws:PrincipalArn" = var.maintenance_role_arn } }
      }
    ]
  })
}

output "bucket_name" { value = aws_s3_bucket.native.id }
output "distribution_domain" { value = aws_cloudfront_distribution.native.domain_name }
output "distribution_id" { value = aws_cloudfront_distribution.native.id }
