terraform {
  required_version = ">= 1.10.0"

  backend "s3" {}
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

data "aws_caller_identity" "current" {
  lifecycle {
    postcondition {
      condition     = self.account_id == "510253726006"
      error_message = "Use the dedicated VyraCare pilot account."
    }
  }
}

locals {
  remotes = toset(["user", "profile", "proceedings", "finance"])
  suffixes = {
    for remote in local.remotes :
    remote => substr(sha256("vyracare/native-federation/dev/pilot/${remote}"), 0, 12)
  }
}

module "remote" {
  for_each = local.suffixes
  source   = "../native-delivery-isolated"

  environment          = "dev"
  bucket_name          = "vyracare-nf-dev-pilot-${each.value}"
  maintenance_role_arn = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/vyracare-nf-dev-maintenance-${each.value}"
}

output "targets" {
  value = {
    for name, remote in module.remote : name => {
      bucket          = remote.bucket_name
      distribution_id = remote.distribution_id
      cdn             = remote.distribution_domain
    }
  }
}
