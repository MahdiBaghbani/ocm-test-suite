import { describe, expect, test } from "bun:test";
import {
  laterShareePageUrls,
  parseSavedCards,
  readRemoteSharees,
  requireRemoteSharee,
  requireSavedRecipient,
} from "../../cypress/support/adapters/nextcloud/shared/saved-contacts";
import { findAcceptedInvitation } from "../../cypress/support/shared/mitm-traffic";

const hosts = { inviterHost: "sender.example", accepterHost: "peer.example" };
const accepted = { userID: "bob", recipientProvider: "peer.example" };

function acceptance(
  options: {
    body?: Record<string, unknown>;
    preview?: string;
    truncated?: boolean;
    status?: number;
    host?: string;
  } = {},
): string {
  return JSON.stringify({
    request: {
      method: "POST",
      url: `https://${options.host ?? "sender.example"}/ocm/invite-accepted`,
      body: {
        preview:
          options.preview ??
          JSON.stringify({ token: "secret", ...accepted, ...options.body }),
        truncated: options.truncated ?? false,
      },
    },
    response: { status_code: options.status ?? 200 },
  });
}

function find(lines: string[], afterCount = 0) {
  return findAcceptedInvitation(lines.join("\n"), {
    marker: { afterCount },
    ...hosts,
  });
}

describe("findAcceptedInvitation", () => {
  test("returns only the pair accepted after the marker", () => {
    const stale = acceptance({ body: { userID: "alice" } });
    const refused = acceptance({ body: { userID: "carol" }, status: 400 });
    const opposite = acceptance({ host: "peer.example" });
    expect(find([stale, refused, opposite, acceptance()], 1)).toEqual(accepted);
  });

  test("keeps a user id that already ends in its provider", () => {
    const body = {
      userID: "bob@https://peer.example",
      recipientProvider: "https://peer.example",
    };
    expect(find([acceptance({ body })])).toEqual(body);
  });

  test.each([
    ["missing", []],
    ["ambiguous", [acceptance(), acceptance({ body: { userID: "alice" } })]],
    ["truncated", [acceptance({ truncated: true })]],
    ["malformed", [acceptance({ preview: '{"userID":"bob"' })]],
    ["incomplete", [acceptance({ body: { userID: "" } })]],
    ["from another provider", [acceptance({ body: { recipientProvider: "other.example" } })]],
  ])("rejects %s evidence without quoting it", (_label, lines) => {
    let message = "";
    try {
      find(lines);
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("invite-accepted");
    expect(message).not.toMatch(/bob|alice|secret|other\.example/);
  });
});

describe("requireSavedRecipient", () => {
  test("reads folded, grouped and escaped card fields", () => {
    const vcf = [
      "BEGIN:VCARD",
      "UID:card-1",
      'item1.CLOUD;TYPE="a:b":bo\\,b@peer.',
      " example",
      "END:VCARD",
      "BEGIN:VCARD",
      "UID:card-2",
      "END:VCARD",
      "",
    ].join("\r\n");
    expect(parseSavedCards(vcf)).toEqual([
      { uid: "card-1", cloudIds: ["bo,b@peer.example"] },
      { uid: "card-2", cloudIds: [] },
    ]);
  });

  test("rejects a lone wrong person on the right server", () => {
    const cards = [{ uid: "card-1", cloudIds: ["alice@peer.example"] }];
    expect(() => requireSavedRecipient(cards, { accepted })).toThrow("found 0");
  });

  test("accepts a repeated provider suffix and drops only the outer scheme", () => {
    const cloudId = "bob@https://peer.example@peer.example";
    const cards = [
      { uid: "card-1", cloudIds: ["bob@peer.example"] },
      { uid: "card-2", cloudIds: [cloudId] },
    ];
    expect(
      requireSavedRecipient(cards, {
        accepted: {
          userID: "bob@https://peer.example",
          recipientProvider: "https://peer.example",
        },
      }),
    ).toEqual({ uid: "card-2", cloudId });
  });

  test("without capture takes one fresh card and nothing else", () => {
    const known = { uid: "old", cloudIds: ["alice@peer.example"] };
    const fresh = { uid: "new", cloudIds: ["bob@peer.example"] };
    const evidence = { knownCardUids: ["old"] };
    expect(requireSavedRecipient([known, fresh], evidence)).toEqual({
      uid: "new",
      cloudId: "bob@peer.example",
    });
    expect(() => requireSavedRecipient([known], evidence)).toThrow("found 0");
    expect(() =>
      requireSavedRecipient([fresh, { ...fresh, uid: "new-2" }], evidence),
    ).toThrow("found 2");
  });
});

describe("requireRemoteSharee", () => {
  const recipient = { uid: "card-1", cloudId: "bob@peer.example" };
  const match = suggestion("card-1", "bob@peer.example");
  const sibling = suggestion("card-2", "xbob@peer.example");

  function suggestion(uuid: string, shareWith: string, shareType = 6) {
    return { uuid, name: "Bob", value: { shareType, shareWith, server: "peer.example" } };
  }

  function page(exact: unknown[], wide: unknown[] = []) {
    return readRemoteSharees({ ocs: { data: { exact: { remotes: exact }, remotes: wide } } });
  }

  test("picks the saved card next to a sibling on the same provider", () => {
    expect(requireRemoteSharee([page([match], [sibling]), page([])], recipient)).toEqual({
      uuid: "card-1",
      name: "Bob",
      shareWith: "bob@peer.example",
      server: "peer.example",
    });
  });

  test.each([
    ["a synthetic entry", [page([suggestion("bob", "bob@peer.example")])]],
    ["a local user", [page([], [suggestion("card-1", "bob@peer.example", 0)])]],
    ["an email", [page([suggestion("card-1", "bob@peer.example", 4)])]],
    ["a duplicate on page two", [page([match]), page([suggestion("card-3", "bob@peer.example")])]],
    ["a match the picker does not show", [page([sibling]), page([match])]],
  ])("rejects %s", (_label, pages) => {
    expect(() => requireRemoteSharee(pages, recipient)).toThrow();
  });

  test("asks for as many pages as the saved cards can fill", () => {
    const url = "https://sender.example/sharees?search=bob%40peer.example&perPage=25";
    expect(laterShareePageUrls(url, 25)).toEqual([]);
    expect(laterShareePageUrls(url, 26)).toEqual([`${url}&page=2`]);
  });
});
