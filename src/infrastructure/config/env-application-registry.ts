import type {
	ApplicationContext,
	IApplicationRegistry,
} from "../../application/ports/application-registry.port.js";

export interface ApplicationConfig {
	appUrl: string;
	productName: string;
	fromAddress?: string;
	logoUrl?: string;
	products?: string[];
}

export interface EnvApplicationRegistryConfig {
	applications: Record<string, ApplicationConfig>;
	legacyAppUrls: Record<string, string>;
	defaultAppUrl: string;
	defaultFromAddress: string;
	defaultProductName: string;
}

const stripTrailingSlashes = (url: string) => url.replace(/\/+$/, "");

export class EnvApplicationRegistry implements IApplicationRegistry {
	constructor(private readonly cfg: EnvApplicationRegistryConfig) {}

	resolve(applicationId?: string): ApplicationContext | null {
		if (applicationId === undefined) {
			return {
				id: null,
				appUrl: stripTrailingSlashes(this.cfg.defaultAppUrl),
				productName: this.cfg.defaultProductName,
				fromAddress: this.cfg.defaultFromAddress,
				logoUrl: null,
				products: [],
			};
		}
		const app = this.own(this.cfg.applications, applicationId);
		if (app) {
			return {
				id: applicationId,
				appUrl: stripTrailingSlashes(app.appUrl),
				productName: app.productName,
				fromAddress: app.fromAddress ?? this.cfg.defaultFromAddress,
				logoUrl: app.logoUrl ?? null,
				products: [...(app.products ?? [])],
			};
		}
		const legacyUrl = this.own(this.cfg.legacyAppUrls, applicationId);
		if (legacyUrl) {
			return {
				id: applicationId,
				appUrl: stripTrailingSlashes(legacyUrl),
				productName: this.cfg.defaultProductName,
				fromAddress: this.cfg.defaultFromAddress,
				logoUrl: null,
				products: [],
			};
		}
		return null;
	}

	isKnown(applicationId: string): boolean {
		return this.resolve(applicationId) !== null;
	}

	// Own-property lookup so ids like "constructor" or "__proto__" are never "known".
	private own<T>(map: Record<string, T>, key: string): T | undefined {
		return Object.hasOwn(map, key) ? map[key] : undefined;
	}
}
