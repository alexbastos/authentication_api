terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "repositories" {
  type = list(string)
}

variable "keep_images" {
  description = "Imagens mantidas por repositório. Cada versão ocupa 2 (runtime + -migrator)."
  type        = number
  default     = 60
}

variable "force_delete" {
  description = "true apaga o repositório mesmo com imagens (só homolog: evita destroy travado e custo residual)."
  type        = bool
  default     = false
}

resource "aws_ecr_repository" "this" {
  for_each             = toset(var.repositories)
  name                 = each.value
  image_tag_mutability = "IMMUTABLE"
  force_delete         = var.force_delete

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
  }
}

resource "aws_ecr_lifecycle_policy" "this" {
  for_each   = aws_ecr_repository.this
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Mantém as ${var.keep_images} imagens mais recentes"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = var.keep_images }
      action       = { type = "expire" }
    }]
  })
}

output "repository_urls" {
  value = { for k, r in aws_ecr_repository.this : k => r.repository_url }
}

output "force_delete" {
  value = var.force_delete
}
