/// <reference types="cypress" />

import type { RecipientEvidence } from "../../../contracts/share-file";
import { stripHttpScheme } from "../../../shared/urls";

export const REMOTE_SHARE_TYPE = 6;

export type SavedCard = { uid: string; cloudIds: string[] };
export type SavedRecipient = { uid: string; cloudId: string };
export type RemoteSharee = {
  uuid: string;
  name: string;
  shareWith: string;
  server: string;
};

type ShareeEntry = {
  uuid: string;
  name: string;
  value: { shareType: number; shareWith: string; server: string };
};

type ShareesBody = {
  ocs?: { data?: { exact?: { remotes?: ShareeEntry[] }; remotes?: ShareeEntry[] } };
};

export function parseSavedCards(vcf: string): SavedCard[] {
  const cards: SavedCard[] = [];
  for (const line of vcf.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (/^BEGIN:VCARD$/i.test(line)) {
      cards.push({ uid: "", cloudIds: [] });
      continue;
    }
    const field = /^(?:[\w-]+\.)?(UID|CLOUD)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/i.exec(line);
    const card = cards.at(-1);
    if (field === null || card === undefined) {
      continue;
    }
    const value = field[2].replace(/\\([\\,;])/g, "$1");
    if (field[1].toUpperCase() === "UID") {
      card.uid = value;
    } else {
      card.cloudIds.push(value);
    }
  }
  return cards;
}

// Contacts saves invited people in the default address book.
export function readSavedCards(username: string): Cypress.Chainable<SavedCard[]> {
  return cy
    .request({
      url: `/remote.php/dav/addressbooks/users/${encodeURIComponent(username)}/contacts?export`,
      log: false,
    })
    .then((response): SavedCard[] => parseSavedCards(String(response.body)));
}

export function requireSavedRecipient(
  cards: SavedCard[],
  evidence: RecipientEvidence,
): SavedRecipient {
  const saved = cards.flatMap(({ uid, cloudIds }) =>
    cloudIds.map((cloudId) => ({ uid, cloudId })),
  );

  let matches: SavedRecipient[];
  if ("accepted" in evidence) {
    // Contacts drops the provider scheme and keeps everything else as received.
    const { userID, recipientProvider } = evidence.accepted;
    const expected = `${userID}@${stripHttpScheme(recipientProvider)}`;
    matches = saved.filter(({ cloudId }) => cloudId === expected);
  } else {
    matches = saved.filter(({ uid }) => !evidence.knownCardUids.includes(uid));
  }

  if (matches.length !== 1) {
    throw new Error(
      `Expected one saved contact for the accepted invitation, found ${matches.length}.`,
    );
  }
  return matches[0];
}

export function readRemoteSharees(body: unknown): RemoteSharee[] {
  const data = (body as ShareesBody | undefined)?.ocs?.data;
  // Nextcloud also lists local users under "remotes".
  return [...(data?.exact?.remotes ?? []), ...(data?.remotes ?? [])]
    .filter(({ value }) => value.shareType === REMOTE_SHARE_TYPE)
    .map(({ uuid, name, value }) => ({
      uuid,
      name,
      shareWith: value.shareWith,
      server: value.server,
    }));
}

// The server always advertises a next page and may leave a page empty before a
// later match, so the number of saved cards sets the limit.
export function laterShareePageUrls(firstPageUrl: string, cardCount: number): string[] {
  const perPage = Number(new URL(firstPageUrl).searchParams.get("perPage"));
  if (!(perPage > 0)) {
    throw new Error("The recipient search did not state its page size.");
  }

  const urls: string[] = [];
  for (let page = 2; page <= Math.ceil(cardCount / perPage); page += 1) {
    const url = new URL(firstPageUrl);
    url.searchParams.set("page", String(page));
    urls.push(url.toString());
  }
  return urls;
}

export function requireRemoteSharee(
  pages: RemoteSharee[][],
  recipient: SavedRecipient,
): RemoteSharee {
  const matches = pages
    .flat()
    .filter(({ shareWith }) => shareWith === recipient.cloudId);
  if (matches.length !== 1 || matches[0].uuid !== recipient.uid) {
    throw new Error(
      `Expected one remote suggestion backed by the saved contact, found ${matches.length} for its address.`,
    );
  }
  if (!pages[0].includes(matches[0])) {
    throw new Error("The saved contact is missing from the only page the picker shows.");
  }
  return matches[0];
}
