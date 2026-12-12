output "alb_arn" {
  value = aws_lb.this.arn
}

output "alb_arn_suffix" {
  value = aws_lb.this.arn_suffix
}

output "alb_dns_name" {
  value = aws_lb.this.dns_name
}

output "alb_zone_id" {
  value = aws_lb.this.zone_id
}

output "listener_arn" {
  description = "Listener onde os serviços registram regras: HTTPS com certificado, HTTP atrás do CloudFront."
  value       = local.tls ? aws_lb_listener.https[0].arn : aws_lb_listener.http.arn
}

output "tls_listener_enabled" {
  value = length(aws_lb_listener.https) > 0
}

output "http_ingress_from_cloudfront_only" {
  value = aws_vpc_security_group_ingress_rule.http.cidr_ipv4 == null && length(data.aws_ec2_managed_prefix_list.cloudfront) == 1
}

output "security_group_id" {
  value = aws_security_group.alb.id
}

output "waf_enabled" {
  value = length(aws_wafv2_web_acl.this) > 0
}

output "deletion_protection" {
  value = aws_lb.this.enable_deletion_protection
}
