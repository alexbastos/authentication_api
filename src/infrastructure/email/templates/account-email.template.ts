import type { EmailBrand } from "../../../application/ports/email.port.js";

const HTML_ESCAPES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] as string);
}

function stripLineBreaks(value: string): string {
	return value.replace(/[\r\n]+/g, " ").trim();
}

export function renderAccountEmail(
	kind: "verify" | "reset",
	p: { name: string; link: string; brand: EmailBrand },
): { subject: string; html: string; text: string } {
	const product = escapeHtml(p.brand.productName);
	const name = escapeHtml(p.name);
	const link = escapeHtml(p.link);
	const logo = p.brand.logoUrl
		? `<p><img src="${escapeHtml(p.brand.logoUrl)}" alt="${product}" style="max-height:48px"></p>`
		: "";

	if (kind === "verify") {
		return {
			subject: stripLineBreaks(
				`Confirme seu endereço de e-mail - ${p.brand.productName}`,
			),
			html: `
        ${logo}
        <h2>Olá, ${name}!</h2>
        <p>Obrigado por se registrar no ${product}. Para concluir seu cadastro, precisamos confirmar seu e-mail.</p>
        <p>Por favor, clique no link abaixo para validar sua conta:</p>
        <a href="${link}">${link}</a>
      `,
			text: `Olá, ${p.name}!\n\nConfirme seu e-mail no ${p.brand.productName} acessando: ${p.link}`,
		};
	}

	return {
		subject: stripLineBreaks(`Redefinição de Senha - ${p.brand.productName}`),
		html: `
      ${logo}
      <h2>Olá, ${name}.</h2>
      <p>Recebemos uma solicitação para redefinir a senha da sua conta no ${product}.</p>
      <p>Para criar uma nova senha, clique no link abaixo:</p>
      <a href="${link}">${link}</a>
      <p><small>Este link expirará em 1 hora. Se você não solicitou isso, pode ignorar este e-mail.</small></p>
    `,
		text: `Olá, ${p.name}.\n\nRedefina sua senha no ${p.brand.productName} acessando: ${p.link}\n\nEste link expira em 1 hora. Se você não solicitou isso, ignore este e-mail.`,
	};
}
