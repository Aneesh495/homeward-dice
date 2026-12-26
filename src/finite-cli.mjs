import { readFileSync, statSync } from 'node:fs';
import { finiteStudy } from './finite-exact.mjs';
import { finiteEquityQuotient } from './finite-quotient.mjs';
import { verifyFiniteQuotientCertificate } from './finite-quotient-certificate.mjs';
import { verifyFiniteCertificate } from './finite-certificate.mjs';
import { GameError, isRecord, requireGame } from './rules.mjs';

export const FINITE_USAGE = 'homeward-dice finite file.json [--horizon 6] [--budget 20000] [--certificate | --quotient | --quotient-certificate]\nhomeward-dice verify-finite certificate.json';

function readJson(file, maximum, label) {
  requireGame(typeof file === 'string' && file.length > 0, 'finite_input', 'Supply a ' + label + ' file.');
  const stat = statSync(file);
  requireGame(stat.isFile() && stat.size <= maximum, 'finite_input',
    'Expected a regular ' + label + ' JSON file within the byte limit.');
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) {
    if (error instanceof SyntaxError) throw new GameError('invalid_json', 'Expected valid ' + label + ' JSON.');
    throw error;
  }
}

function numeric(value, fallback, field) {
  if (value === undefined) return fallback;
  requireGame(/^(0|[1-9][0-9]*)$/.test(value) && Number.isSafeInteger(Number(value)),
    'finite_option', 'Expected a nonnegative integer for ' + field + '.');
  return Number(value);
}

export function runFiniteCommand(command, file, values) {
  if (command === 'verify-finite') {
    requireGame(!values.certificate && !values.quotient && !values['quotient-certificate'] && values.horizon === undefined &&
      values.budget === undefined && values['certificate-budget'] === undefined,
    'finite_option', 'Verification does not accept solve options.');
    const input = readJson(file, 32_000_000, 'certificate');
    const proof = isRecord(input) && Object.hasOwn(input, 'certificate') ? input.certificate : input;
    const result = proof?.method === 'finite-equity-quotient'
      ? verifyFiniteQuotientCertificate(proof) : verifyFiniteCertificate(proof);
    return { result, exitCode: 0 };
  }
  const quotientProof = Boolean(values['quotient-certificate']);
  requireGame([values.certificate, values.quotient, quotientProof].filter(Boolean).length <= 1 &&
    (values['certificate-budget'] === undefined || values.certificate || quotientProof),
  'finite_option', 'Certificate and quotient modes are distinct; a certificate budget needs --certificate.');
  const input = readJson(file, 1_000_000, 'study');
  requireGame(isRecord(input) && isRecord(input.config) && isRecord(input.state),
    'finite_input', 'The study file needs config and state objects.');
  const options = { horizon: numeric(values.horizon, 6, '--horizon'),
    budget: numeric(values.budget, 20_000, '--budget') };
  const result = values.quotient || quotientProof
    ? finiteEquityQuotient(input.config, input.state, {...options, certificate: quotientProof,
      certificateBudget: numeric(values['certificate-budget'],20_000,'--certificate-budget')})
    : finiteStudy(input.config,input.state,{...options, certificate: Boolean(values.certificate),
      certificateBudget: numeric(values['certificate-budget'],20_000,'--certificate-budget')});
  return { result, exitCode: result.status === 'unresolved' ? 2 : 0 };
}
