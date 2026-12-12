# Identidades SES por domínio remetente (uma por software cliente) com DKIM,
# MAIL FROM próprio e configuration set para métricas de entrega/rejeição.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "name" {
  type = string
}

variable "domains" {
  description = "domínio => route53_zone_id (null se o DNS não estiver no Route 53; publicar os registros manualmente)."
  type        = map(string)
}

resource "aws_sesv2_configuration_set" "this" {
  configuration_set_name = var.name

  reputation_options {
    reputation_metrics_enabled = true
  }

  sending_options {
    sending_enabled = true
  }

  suppression_options {
    suppressed_reasons = ["BOUNCE", "COMPLAINT"]
  }
}

resource "aws_sesv2_configuration_set_event_destination" "cloudwatch" {
  configuration_set_name = aws_sesv2_configuration_set.this.configuration_set_name
  event_destination_name = "cloudwatch"

  event_destination {
    enabled              = true
    matching_event_types = ["SEND", "DELIVERY", "BOUNCE", "COMPLAINT", "REJECT"]
    cloud_watch_destination {
      dimension_configuration {
        dimension_name          = "application"
        dimension_value_source  = "MESSAGE_TAG"
        default_dimension_value = "default"
      }
    }
  }
}

resource "aws_sesv2_email_identity" "this" {
  for_each               = var.domains
  email_identity         = each.key
  configuration_set_name = aws_sesv2_configuration_set.this.configuration_set_name
}

resource "aws_sesv2_email_identity_mail_from_attributes" "this" {
  for_each               = var.domains
  email_identity         = aws_sesv2_email_identity.this[each.key].email_identity
  mail_from_domain       = "mail.${each.key}"
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

locals {
  route53_domains = { for d, z in var.domains : d => z if z != null }
  dkim_records = merge([
    for d, z in local.route53_domains : {
      for i in range(3) : "${d}-${i}" => { zone = z, domain = d, idx = i }
    }
  ]...)
}

resource "aws_route53_record" "dkim" {
  for_each = local.dkim_records
  zone_id  = each.value.zone
  name     = "${aws_sesv2_email_identity.this[each.value.domain].dkim_signing_attributes[0].tokens[each.value.idx]}._domainkey.${each.value.domain}"
  type     = "CNAME"
  ttl      = 1800
  records  = ["${aws_sesv2_email_identity.this[each.value.domain].dkim_signing_attributes[0].tokens[each.value.idx]}.dkim.amazonses.com"]
}

data "aws_region" "current" {}

resource "aws_route53_record" "mail_from_mx" {
  for_each = local.route53_domains
  zone_id  = each.value
  name     = "mail.${each.key}"
  type     = "MX"
  ttl      = 1800
  records  = ["10 feedback-smtp.${data.aws_region.current.region}.amazonses.com"]
}

resource "aws_route53_record" "mail_from_spf" {
  for_each = local.route53_domains
  zone_id  = each.value
  name     = "mail.${each.key}"
  type     = "TXT"
  ttl      = 1800
  records  = ["v=spf1 include:amazonses.com ~all"]
}

output "identity_arns" {
  value = [for i in aws_sesv2_email_identity.this : i.arn]
}

output "configuration_set_name" {
  value = aws_sesv2_configuration_set.this.configuration_set_name
}

output "configuration_set_arn" {
  value = aws_sesv2_configuration_set.this.arn
}

output "dkim_tokens" {
  description = "Para domínios fora do Route 53: criar CNAME <token>._domainkey.<dominio> -> <token>.dkim.amazonses.com"
  value       = { for d, i in aws_sesv2_email_identity.this : d => try(i.dkim_signing_attributes[0].tokens, []) }
}
