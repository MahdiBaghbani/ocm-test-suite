import { expect, test } from "bun:test";
import {
  assertPostedRecipient,
  parseSavedCards,
  readRemoteSharees,
  requireRemoteSharee,
  requireSavedRecipient,
  showsRemoteSharee,
} from "../../cypress/support/adapters/nextcloud/shared/saved-contacts";
import {
  resolveShareFileSenderAdapter,
  resolveShareWithFlowSenderAdapter,
} from "../../cypress/support/adapters/registry";
import { findAcceptedInvitation } from "../../cypress/support/shared/accepted-recipient";

const scope = {
  inviterHost: "sender.example", accepterHost: "peer.example:8443",
  marker: { afterCount: 1 }, token: "current",
};
const accepted = {
  userID: "bob@https://issuer.example:9443/Team",
  recipientProvider: "https://Peer.EXAMPLE:8443/",
};
const cloudId = accepted.userID + "@peer.example:8443";
const recipient = { uid: "card", cloudId };
const value = { shareType: 6, shareWith: cloudId, server: scope.accepterHost };
const match = { uuid: recipient.uid, name: "Bob", value };
const other = {
  uuid: "other", name: "Alice", value: { ...value, shareWith: "alice@peer.example:8443" },
};

function post(token = scope.token, status = 200, truncated = false) {
  const body = { preview: JSON.stringify({ ...accepted, token }), truncated };
  const request = { method: "POST", url: "https://sender.example/ocm/invite-accepted", body };
  return JSON.stringify({ request, response: { status_code: status } });
}

test("requires one complete successful acceptance of this invite after the marker", () => {
  const find = (...rows: string[]) => findAcceptedInvitation([post(), ...rows].join("\n"), scope);
  expect(find(post("other", 403), post())).toEqual(accepted);
  expect(() => find(post().replace("sender.example", "other.example"))).toThrow("found 0");
  expect(() => find(post(), post())).toThrow("found 2");
  expect(() => find(post("other"))).toThrow("invite-accepted");
  expect(() => find(post("current", 200, true))).toThrow("invite-accepted");
  expect(() => find(post().replace(":8443", ":8444"))).toThrow("provider");
});

test("matches one saved card across provider spellings without rewriting the opaque ID", () => {
  const cards = parseSavedCards([
    "BEGIN:VCARD", "UID:card", `CLOUD:${accepted.userID}@peer.`, " example:8443", "END:VCARD",
  ].join("\r\n"));
  const sibling = {
    uid: "other",
    cloudIds: [other.value.shareWith, "bob@peer.example:8443", accepted.userID + "@peer.example"],
  };
  const legacy = { uid: "legacy", cloudIds: [accepted.userID + "@Peer.EXAMPLE:8443/"] };
  expect(requireSavedRecipient([sibling, ...cards], accepted)).toEqual(recipient);
  expect(() => requireSavedRecipient([sibling], accepted)).toThrow("found 0");
  expect(() => requireSavedRecipient([legacy, ...cards], accepted)).toThrow("found 2");
});

test("requires the saved UID on the picker page and rejects later duplicates", () => {
  const data = { exact: { remotes: [match] }, remotes: [other] };
  const page = readRemoteSharees({ ocs: { data } });
  expect(requireRemoteSharee([page, []], recipient)).toEqual(match);
  expect(() => requireRemoteSharee([[other], [match]], recipient)).toThrow();
  expect(() => requireRemoteSharee([[match, { ...other, name: match.name }]], recipient)).toThrow();
  expect(() => requireRemoteSharee([[{ ...match, uuid: "synthetic" }]], recipient)).toThrow();
  expect(() => requireRemoteSharee([page, [], [match]], recipient)).toThrow("found 2");
  expect(() => readRemoteSharees({ ocs: {} })).toThrow();
});

test("matches the picker labels and checks the submitted address, type and contact reference", () => {
  const marked = { ...match, value: { ...value, user: "bob", ocmContact: "chosen" } };
  const labels = ["Bob", "on peer.example:8443"];
  expect(showsRemoteSharee(labels, match)).toBe(true);
  expect(showsRemoteSharee(labels, other)).toBe(false);
  expect(showsRemoteSharee(labels, marked)).toBe(false);
  expect(showsRemoteSharee(["Bob", "on peer.example:8443 (bob)"], marked)).toBe(true);
  assertPostedRecipient(match, value);
  assertPostedRecipient(marked, marked.value);
  expect(() => assertPostedRecipient(match, other.value)).toThrow();
  expect(() => assertPostedRecipient(match, { ...value, shareType: 0 })).toThrow();
  expect(() => assertPostedRecipient(marked, value)).toThrow();
  expect(() => assertPostedRecipient(marked, { ...value, ocmContact: "other" })).toThrow();
  expect(() => assertPostedRecipient(match, marked.value)).toThrow();
});

test("only the Nextcloud contact flow uses a saved card", () => {
  const nc = { platform: "nextcloud", versionLine: "v35" };
  const oc = { platform: "opencloud", versionLine: "v6" };
  expect(resolveShareFileSenderAdapter(nc)).toHaveProperty("sendFileToSavedContact");
  expect(resolveShareFileSenderAdapter(oc)).toHaveProperty("sendFileToFederatedRecipient");
  expect(resolveShareWithFlowSenderAdapter(nc)).toHaveProperty("shareWithFederatedRecipient");
});
