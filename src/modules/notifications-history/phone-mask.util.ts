export function maskPhoneNumber(rawPhone: string): string {
  const cleaned = rawPhone.trim().replace(/[\s-]/g, '');

  let local = cleaned;
  if (local.startsWith('+66')) {
    local = `0${local.slice(3)}`;
  } else if (local.startsWith('66') && local.length === 11) {
    local = `0${local.slice(2)}`;
  }

  if (/^0\d{9}$/.test(local)) {
    return `${local.slice(0, 3)}-xxx-${local.slice(6)}`;
  }

  if (local.length >= 6) {
    return `${local.slice(0, 3)}-xxx-${local.slice(-4)}`;
  }

  return 'xxx-xxxx';
}

export function maskEmailAddress(rawEmail: string): string {
  const trimmed = rawEmail.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return '***';
  }

  const localPart = trimmed.slice(0, atIndex);
  const domainPart = trimmed.slice(atIndex + 1);
  const visiblePrefix =
    localPart.length <= 2 ? localPart.slice(0, 1) : localPart.slice(0, 2);

  return `${visiblePrefix}***@${domainPart}`;
}

export function maskRecipientForDisplay(
  channel: 'SMS' | 'WEB' | 'EMAIL',
  recipient: string,
): string {
  if (channel === 'EMAIL') {
    return maskEmailAddress(recipient);
  }
  return maskPhoneNumber(recipient);
}
