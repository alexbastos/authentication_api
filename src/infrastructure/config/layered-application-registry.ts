import type {
	ApplicationContext,
	IApplicationRegistry,
} from "../../application/ports/application-registry.port.js";
import type { ConfigSnapshotService } from "../../application/services/config-snapshot.service.js";

const stripTrailingSlashes = (url: string) => url.replace(/\/+$/, "");

/** Database snapshot first, then the env/legacy registry. */
export class LayeredApplicationRegistry implements IApplicationRegistry {
	constructor(
		private readonly snapshot: ConfigSnapshotService,
		private readonly fallback: IApplicationRegistry,
	) {}

	resolve(applicationId?: string): ApplicationContext | null {
		if (applicationId === undefined) return this.fallback.resolve();
		const app = this.snapshot.applications().get(applicationId);
		if (app) {
			return {
				id: app.applicationId,
				appUrl: stripTrailingSlashes(app.appUrl),
				productName: app.productName,
				fromAddress: app.fromAddress,
				logoUrl: app.logoUrl ?? null,
				products: [...app.products],
			};
		}
		return this.fallback.resolve(applicationId);
	}

	isKnown(applicationId: string): boolean {
		return this.resolve(applicationId) !== null;
	}
}
