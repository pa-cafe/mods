const valid = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(value);

export function modelChoice(value) {
  if (!valid(value?.model) || !valid(value.effort)) return null;
  return { model: value.model, effort: value.effort };
}

export function modelArgs(value) {
  const choice = modelChoice(value);
  return choice ? ['--model', choice.model, '-c', 'model_reasoning_effort="' + choice.effort + '"'] : [];
}

export function modelIssue(text) {
  if (/usage limit|quota exceeded|insufficient_quota|out of credits/i.test(text)) return 'quota';
  if (/model.{0,130}(not supported|unsupported|not found|does not exist|unavailable|not available|not allowed)|unsupported_model/i.test(text)) return 'unsupported';
  if (/not logged in|please (?:sign|log) in|unauthorized|invalid_api_key/i.test(text)) return 'login';
  return 'unknown';
}
