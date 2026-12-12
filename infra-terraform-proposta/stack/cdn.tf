# API sem domínio próprio (api_domain = null): CloudFront com o certificado *.cloudfront.net na frente do ALB.
# O ALB fica só em HTTP, aceita apenas a prefix list de origem do CloudFront e as regras exigem X-Origin-Verify.
# Limites (só homologação): o trecho CloudFront -> ALB é HTTP; a aplicação vê o IP da borda do CloudFront
# como cliente (rate limits por borda); o WAF regional não serve aqui (validado em enable_waf).

resource "random_password" "origin_verify" {
  count   = local.use_cloudfront ? 1 : 0
  length  = 48
  special = false
}

data "aws_cloudfront_cache_policy" "disabled" {
  count = local.use_cloudfront ? 1 : 0
  name  = "Managed-CachingDisabled"
}

# Repassa cabeçalhos (Authorization, asaas-access-token), cookies e query string; o Host vira o do ALB.
data "aws_cloudfront_origin_request_policy" "all_viewer" {
  count = local.use_cloudfront ? 1 : 0
  name  = "Managed-AllViewerExceptHostHeader"
}

resource "aws_cloudfront_distribution" "api" {
  count           = local.use_cloudfront ? 1 : 0
  enabled         = true
  comment         = "${local.name} API (sem dominio proprio)"
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_All"

  origin {
    origin_id   = "alb"
    domain_name = module.edge.alb_dns_name

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }

    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.origin_verify[0].result
    }
  }

  default_cache_behavior {
    target_origin_id         = "alb"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled[0].id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer[0].id
    compress                 = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
