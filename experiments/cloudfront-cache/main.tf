terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "bucket_name" {
  type = string
  validation {
    condition     = can(regex("^vyracare-nf-pilot-[a-z0-9-]{8,35}$", var.bucket_name))
    error_message = "Use a unique isolated bucket beginning vyracare-nf-pilot-."
  }
}

provider "aws" {
  region = "us-east-1"
}

resource "aws_s3_bucket" "pilot" {
  bucket        = var.bucket_name
  force_destroy = false
  tags          = { Project = "vyracare", Purpose = "temporary-native-federation-pilot" }
}

resource "aws_s3_bucket_public_access_block" "pilot" {
  bucket                  = aws_s3_bucket.pilot.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_cloudfront_origin_access_control" "pilot" {
  name                              = var.bucket_name
  description                       = "Isolated Native Federation pilot"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_response_headers_policy" "pilot" {
  name = var.bucket_name
  cors_config {
    access_control_allow_credentials = false
    access_control_allow_headers { items = ["*"] }
    access_control_allow_methods { items = ["GET", "HEAD", "OPTIONS"] }
    access_control_allow_origins { items = ["*"] }
    origin_override = true
  }
}

data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_cloudfront_distribution" "pilot" {
  enabled             = true
  is_ipv6_enabled     = true
  price_class         = "PriceClass_100"
  comment             = "vyracare native federation isolated temporary pilot"
  wait_for_deployment = true
  origin {
    domain_name              = aws_s3_bucket.pilot.bucket_regional_domain_name
    origin_id                = "pilot-s3-root"
    origin_access_control_id = aws_cloudfront_origin_access_control.pilot.id
  }
  default_cache_behavior {
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD"]
    target_origin_id           = "pilot-s3-root"
    viewer_protocol_policy     = "redirect-to-https"
    cache_policy_id            = data.aws_cloudfront_cache_policy.disabled.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.pilot.id
  }
  ordered_cache_behavior {
    path_pattern               = "/releases/*"
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD"]
    target_origin_id           = "pilot-s3-root"
    viewer_protocol_policy     = "redirect-to-https"
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.pilot.id
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate { cloudfront_default_certificate = true }
  tags = { Project = "vyracare", Purpose = "temporary-native-federation-pilot" }
}

data "aws_iam_policy_document" "pilot" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.pilot.arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.pilot.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "pilot" {
  bucket = aws_s3_bucket.pilot.id
  policy = data.aws_iam_policy_document.pilot.json
}

output "bucket" { value = aws_s3_bucket.pilot.id }
output "domain" { value = aws_cloudfront_distribution.pilot.domain_name }
output "distribution_id" { value = aws_cloudfront_distribution.pilot.id }
