function stripHttpScheme(value: string): string {
  return value.replace(/^https?:\/\//, "");
}

// Contacts keeps the literal IPv6 spelling and subfolder even when URL would rewrite them.
export function invitationProvider(value: string) {
  const parts = /^(?:(https?):\/\/)?(\[[\da-f:.]+\]|[a-z\d.-]+)(:\d{1,5})?(\/[^?#\s\x00-\x1f\x7f]*)?$/i.exec(value);
  const [, scheme = "https", name = "", port = "", path = ""] = parts ?? [];
  const host = name.toLowerCase();
  const url = parts && URL.parse(`${scheme}://${host}${port}`);
  const label = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/;
  const domain = host.replace(/\.$/, "");
  const validDomain = host === url?.hostname && domain.length <= 253 &&
    domain.split(".").every((part) => label.test(part));
  if (!url || url.port === "0" || !(host.startsWith("[") || validDomain)) {
    throw new Error("Invalid invite-accepted provider.");
  }
  const authority = host + (url.port ? ":" + url.port : "");
  const saved = (url.protocol === "http:" ? "http://" : "") + authority + path.replace(/\/+$/, "");
  // Stock strips lowercase schemes. Its bare HTTP result would also identify HTTPS.
  const spellings = value.startsWith("http://") ? [saved] : [saved, stripHttpScheme(value)];
  return { host: url.host, spellings };
}

export function parseRemoteHostFromFederatedRecipientId(
  federatedRecipientId: string,
): string {
  const afterAt =
    federatedRecipientId.split("@").at(-1) ?? federatedRecipientId;
  const withoutProtocol = stripHttpScheme(afterAt);
  const hostAndMaybePath = withoutProtocol.split("/")[0] ?? withoutProtocol;
  return hostAndMaybePath.trim();
}

// Returns the user/search portion of a federated recipient ID by cutting at
// the last "@". Usernames containing "@" (e.g. mahdi@dev@pondersource.com@host) are
// handled correctly: mahdi@dev@pondersource.com@ocis2.docker -> mahdi@dev@pondersource.com.
export function parseSearchTermFromFederatedRecipientId(
  federatedRecipientId: string,
): string {
  const lastAt = federatedRecipientId.lastIndexOf("@");
  if (lastAt <= 0) {
    return federatedRecipientId;
  }
  return federatedRecipientId.slice(0, lastAt);
}
