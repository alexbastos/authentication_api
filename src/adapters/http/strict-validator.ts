import buildAjvCompiler from '@fastify/ajv-compiler';

/**
 * Strict body validator compiler. The app-wide Ajv coerces types, which would
 * turn "true"/1/[true] into a valid consent flag, and strips unknown fields.
 * This instance disables coercion, stripping and defaults. The app-wide Ajv
 * configuration is intentionally left untouched.
 */
export const strictBodyValidatorCompiler = buildAjvCompiler()({}, {
  customOptions: { coerceTypes: false, removeAdditional: false, useDefaults: false },
});
