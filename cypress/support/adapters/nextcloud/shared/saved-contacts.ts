/// <reference types="cypress" />

import type { AcceptedInvitation } from "../../../contracts/share-file";
import { invitationProvider } from "../../../shared/urls";

const REMOTE_SHARE_TYPE = 6;

type SavedCard = { uid: string; cloudIds: string[] };
export type SavedRecipient = { uid: string; cloudId: string };
export type RemoteSharee = {
  uuid: string;
  name: string;
  value: {
    shareType: number;
    shareWith: string;
    server: string;
    user?: string;
    ocmContact?: string;
  };
};

export function parseSavedCards(vcf: string): SavedCard[] {
  const cards: SavedCard[] = [];
  let card: SavedCard | undefined;
  for (const line of vcf.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (/^BEGIN:VCARD$/i.test(line)) {
      card = { uid: "", cloudIds: [] };
    } else if (card && /^END:VCARD$/i.test(line)) {
      cards.push(card);
      card = undefined;
    } else if (card) {
      const field = /^(?:[\w-]+\.)?(UID|CLOUD)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/i.exec(line);
      if (!field) continue;
      const value = field[2].replace(/\\([\\,;])/g, "$1");
      if (field[1].toUpperCase() === "UID") {
        card.uid = value;
      } else {
        card.cloudIds.push(value);
      }
    }
  }
  return cards;
}

function requireDefaultBook(url: string, books: { href: string; owner: string }[]): string {
  const home = decodeURIComponent(url);
  const sender = home.replace("/addressbooks/", "/principals/");
  const required = new Set([home, home + "contacts/"]);
  for (const { href, owner } of books) {
    const path = decodeURIComponent(href);
    if (path === home + "z-app-generated--contactsinteraction--recent/") continue;
    if (
      path === home + "z-server-generated--system/" &&
      owner === "/remote.php/dav/principals/system/system/"
    ) continue;
    if (decodeURIComponent(owner) !== sender || !required.delete(path)) {
      throw new Error("Expected only the sender's default address book.");
    }
  }
  if (required.size) throw new Error("Incomplete address book listing.");
  return url + "contacts";
}

export function readSavedCards(username: string): Cypress.Chainable<SavedCard[]> {
  const origin = new URL(String(Cypress.config("baseUrl"))).origin;
  const root = "/remote.php/dav/addressbooks/users/";
  const home = `${root}${encodeURIComponent(username)}/`;
  cy.intercept(
    { method: "PROPFIND", url: `${origin}${root}*/`, headers: { depth: "1" } },
    { log: false },
  ).as("addressBooks");
  cy.visit("/apps/contacts/");

  return cy
    .wait("@addressBooks", { timeout: 20000, log: false })
    .then(({ request, response }) => {
      const path = decodeURIComponent(new URL(request.url).pathname);
      if (response?.statusCode !== 207 || path !== decodeURIComponent(home)) {
        throw new Error("Could not list the sender's address books.");
      }
      const xml = new DOMParser().parseFromString(response.body, "application/xml");
      if (xml.querySelector("parsererror")) throw new Error("Invalid address book listing.");
      const books = Array.from(xml.getElementsByTagNameNS("DAV:", "response"), (node) => ({
        href: node.querySelector(":scope > href")?.textContent,
        owner: node.querySelector("owner > href")?.textContent,
      }));
      const contacts = requireDefaultBook(home, books);
      return cy.request({
        url: `${contacts}?export`,
        followRedirect: false,
        failOnStatusCode: false,
        log: false,
      });
    })
    .then(({ status, body }): SavedCard[] => {
      if (status !== 200) throw new Error("Could not export the sender's contacts.");
      return parseSavedCards(String(body));
    });
}

export function requireSavedRecipient(
  cards: SavedCard[],
  { userID, recipientProvider }: AcceptedInvitation,
): SavedRecipient {
  const { spellings } = invitationProvider(recipientProvider);
  const expected = spellings.map((provider) => `${userID}@${provider}`);
  const matches = cards.flatMap(({ uid, cloudIds }) =>
    cloudIds.filter((id) => expected.includes(id)).map((cloudId) => ({ uid, cloudId })),
  );
  if (matches.length !== 1 || !matches[0].uid) {
    throw new Error(`Expected one saved contact for this invitation, found ${matches.length}.`);
  }
  return matches[0];
}

type ShareesBody = {
  ocs?: {
    meta?: { status: string; statuscode?: number };
    data?: { exact?: { remotes?: RemoteSharee[] }; remotes?: RemoteSharee[] };
  };
};

export function readRemoteSharees(body: unknown): RemoteSharee[] {
  const { meta, data } = (body as ShareesBody)?.ocs ?? {};
  if (meta !== undefined && (
    meta?.status !== "ok" || (meta.statuscode !== undefined && ![100, 200].includes(meta.statuscode))
  )) {
    throw new Error("The recipient search failed.");
  }
  if (!Array.isArray(data?.exact?.remotes) || !Array.isArray(data.remotes)) {
    throw new Error("Invalid recipient search response.");
  }
  // Nextcloud also lists local users under "remotes".
  return [...data.exact.remotes, ...data.remotes].filter((entry) => {
    const value = entry?.value;
    const local = value?.shareType === 0;
    const fields = [entry?.uuid, value?.shareWith];
    if (!local) fields.push(entry?.name, value?.server);
    if (!local && value?.ocmContact) fields.push(value.user);
    if (
      (!local && value?.shareType !== REMOTE_SHARE_TYPE) ||
      fields.some((field) => typeof field !== "string" || !field)
    ) {
      throw new Error("Invalid remote recipient.");
    }
    return !local;
  });
}

export function requireRemoteSharee(
  pages: RemoteSharee[][],
  recipient: SavedRecipient,
): RemoteSharee {
  const matches = pages.flat().filter(({ value }) => value.shareWith === recipient.cloudId);
  if (matches.length !== 1 || matches[0].uuid !== recipient.uid) {
    throw new Error(
      `Expected one remote suggestion backed by the saved contact, found ${matches.length} for its address.`,
    );
  }
  const [match] = matches;
  const visible = pages[0].filter((entry) => showsRemoteSharee(shareeLabels(entry), match));
  if (visible.length !== 1 || visible[0] !== match) {
    throw new Error("The saved contact is missing or ambiguous on the picker page.");
  }
  return match;
}

function shareeLabels({ name, value }: RemoteSharee): string[] {
  return [name, `on ${value.server}${value.ocmContact ? ` (${value.user})` : ""}`];
}

export function showsRemoteSharee(labels: string[], sharee: RemoteSharee): boolean {
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  const shown = labels.map(normalize);
  return shareeLabels(sharee).every((label) => shown.includes(normalize(label)));
}

export function assertPostedRecipient(
  { value }: RemoteSharee,
  posted: { shareType: number | string; shareWith: string; ocmContact?: string },
): void {
  if (
    Number(posted?.shareType) !== REMOTE_SHARE_TYPE ||
    posted.shareWith !== value.shareWith ||
    posted.ocmContact !== value.ocmContact
  ) {
    throw new Error("The posted share does not target the saved contact.");
  }
}
