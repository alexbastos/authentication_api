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
	p: {
		name: string;
		link: string;
		brand: EmailBrand;
		expiresInHours?: number;
	},
): { subject: string; html: string; text: string } {
	const product = escapeHtml(p.brand.productName);
	const name = escapeHtml(p.name);
	const link = escapeHtml(p.link);
	const hours = p.expiresInHours ?? 1;
	const expiry = `${hours} ${hours === 1 ? "hora" : "horas"}`;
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
        <p>Obrigado por se registrar. Confirme seu e-mail para acessar ${product}.</p>
        <p>Por favor, clique no link abaixo para validar sua conta:</p>
        <a href="${link}">${link}</a>
      `,
			text: `Olá, ${p.name}!\n\nObrigado por se registrar. Confirme seu e-mail para acessar ${p.brand.productName}: ${p.link}`,
		};
	}

	return {
		subject: stripLineBreaks(`Redefinição de Senha - ${p.brand.productName}`),
		html: `
      ${logo}
      <h2>Olá, ${name}.</h2>
      <p>Recebemos um pedido para redefinir sua senha de acesso a ${product}.</p>
      <p>Para criar uma nova senha, clique no link abaixo:</p>
      <a href="${link}">${link}</a>
      <p><small>Este link expira em ${expiry}. Se você não solicitou isso, pode ignorar este e-mail.</small></p>
    `,
		text: `Olá, ${p.name}.\n\nRecebemos um pedido para redefinir sua senha de acesso a ${p.brand.productName}. Acesse: ${p.link}\n\nEste link expira em ${expiry}. Se você não solicitou isso, ignore este e-mail.`,
	};
}
