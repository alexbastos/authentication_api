// ─── Enterprise Business Rules ────────────────────────────────────────────
// Persisted application configuration (database-first over env).

export interface ApplicationConfig {
  applicationId: string;
  clientAppId: string | null;
  appUrl: string;
  productName: string;
  fromAddress: string;
  logoUrl: string | null;
  products: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}

export type NewApplicationConfig = Pick<
  ApplicationConfig,
  'applicationId' | 'appUrl' | 'productName' | 'fromAddress' | 'products'
> &
  Partial<Pick<ApplicationConfig, 'clientAppId' | 'logoUrl'>>;

export type ApplicationConfigPatch = Partial<
  Pick<ApplicationConfig, 'clientAppId' | 'appUrl' | 'productName' | 'fromAddress' | 'logoUrl' | 'products'>
>;
