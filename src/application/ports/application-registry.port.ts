export interface ApplicationContext {
	id: string | null; // null = legado/padrão
	appUrl: string; // sem barra final
	productName: string;
	fromAddress: string;
	logoUrl: string | null;
	products: string[]; // usado na E3
}

export interface IApplicationRegistry {
	/** null somente quando um applicationId é informado e é desconhecido. */
	resolve(applicationId?: string): ApplicationContext | null;
	isKnown(applicationId: string): boolean;
}
