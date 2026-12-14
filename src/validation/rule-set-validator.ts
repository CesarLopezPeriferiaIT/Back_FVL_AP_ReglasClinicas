/**
 * JSON schema validation of rule set packages.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from './rule-set.schema.json' with { type: 'json' };
import { ServiceError } from '../domain/errors.js';
import type { RuleSetPackage } from '../domain/rule-set.js';

const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
const validateSchema = ajv.compile(schema);

export function validateRuleSet(value: unknown): asserts value is RuleSetPackage {
  if (!validateSchema(value)) {
    throw new ServiceError('invalid', `Paquete inválido: ${ajv.errorsText(validateSchema.errors)}`);
  }
  const ruleSet = value as unknown as RuleSetPackage;
  const timestamps = [ruleSet.publishedAt, ruleSet.validFrom, ruleSet.validUntil];
  if (timestamps.some((timestamp) => Number.isNaN(Date.parse(timestamp)))) {
    throw new ServiceError('invalid', 'El paquete contiene una fecha no válida.');
  }
  if (Date.parse(ruleSet.validFrom) >= Date.parse(ruleSet.validUntil)) {
    throw new ServiceError('invalid', 'La vigencia del paquete debe tener un intervalo positivo.');
  }
}
