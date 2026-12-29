/// <reference types="cypress" />

import { resolveActorCredentials } from "../actors/credentials";
import type { ScenarioCase as TokenCase } from "../contracts/contact-token";
import type { ScenarioCase as WayfCase } from "../contracts/contact-wayf";
import type { AcceptedInvitation, ShareFileSenderAdapter } from "../contracts/share-file";
import { takeEvidenceScreenshot } from "./evidence";
import {
  captureMitmTrafficScopeMarker,
  MITM_TRAFFIC_PATH,
  type MitmTrafficScopeMarker,
  recordsAfterMarker,
} from "./mitm-traffic";
import { readRuntime, requireString, writeRuntime } from "./procedural-flow";
import { invitationProvider } from "./urls";

// Start a fresh scope just before each receiver acceptance attempt.
export function readInviteRuntime(path: string, sender?: ShareFileSenderAdapter) {
  if (!sender || !("sendFileToSavedContact" in sender)) return readRuntime(path);
  return readRuntime(path).then((runtime) =>
    captureMitmTrafficScopeMarker().then(({ afterCount }) => ({ ...runtime, afterCount })),
  );
}

type AcceptanceScope = {
  marker: MitmTrafficScopeMarker;
  inviterHost: string;
  accepterHost: string;
  token: string;
};

export function findAcceptedInvitation(content: string, scope: AcceptanceScope): AcceptedInvitation {
  const matches = recordsAfterMarker(content, scope.marker).filter(({ request, response }) => {
    if (request.method !== "POST" || response?.status_code !== 200) return false;
    const url = URL.parse(request.url);
    return url?.host === scope.inviterHost && url.pathname.endsWith("/invite-accepted");
  });
  if (matches.length !== 1) {
    throw new Error(`Expected one successful invite-accepted request, found ${matches.length}.`);
  }
  const { body } = matches[0].request;
  if (body?.truncated !== false) throw new Error("Incomplete invite-accepted request body.");
  let pair: AcceptedInvitation & { token: string };
  try {
    pair = JSON.parse(body.preview);
  } catch {
    // JSON parser errors can quote the invitation.
    throw new Error("Invalid invite-accepted request body.");
  }
  if (
    !scope.token || pair?.token !== scope.token ||
    typeof pair.userID !== "string" || !pair.userID ||
    typeof pair.recipientProvider !== "string"
  ) {
    throw new Error("Missing or mismatched invite-accepted data.");
  }
  const { userID, recipientProvider } = pair;
  if (invitationProvider(recipientProvider).host !== scope.accepterHost) {
    throw new Error("The invite-accepted request names another provider.");
  }
  return { userID, recipientProvider };
}

// Contacts copies token@provider. WAYF may wrap the accept URL in a login redirect.
function currentInviteToken({ inviteToken, redirectUrl }: Record<string, unknown>) {
  if (typeof inviteToken === "string") return inviteToken.split("@", 1)[0];
  if (typeof redirectUrl !== "string") return;
  const url = URL.parse(redirectUrl);
  const nested = url?.searchParams.get("redirect_url");
  return url?.searchParams.get("token")
    || (nested && URL.parse(nested, url.origin)?.searchParams.get("token"));
}

function readAcceptedInvitation(runtime: Record<string, unknown>, accepterHost: string) {
  const { afterCount } = runtime;
  if (typeof afterCount !== "number" || !Number.isSafeInteger(afterCount) || afterCount < 0) {
    throw new Error("Missing invite acceptance marker.");
  }
  const token = currentInviteToken(runtime);
  if (!token) throw new Error("Missing invitation token.");
  const inviterHost = new URL(String(Cypress.config("baseUrl"))).host;
  const scope = { marker: { afterCount }, inviterHost, accepterHost, token };
  let accepted: AcceptedInvitation;
  return cy
    .readFile(MITM_TRAFFIC_PATH, { log: false, timeout: 20000 })
    .should((content) => {
      accepted = findAcceptedInvitation(String(content), scope);
    })
    .then(() => accepted);
}

export function sendFileToAcceptedRecipient(scenario: TokenCase | WayfCase, path: string) {
  const { senderShareFile, receiverIdentity } = scenario;
  return readRuntime(path).then((runtime) => {
    const sharedFileName = requireString(path, runtime, "sharedFileName");
    return resolveActorCredentials(scenario.sender).then((credentials) => {
      scenario.senderLogin.login(credentials);
      scenario.senderLogin.assertLoggedIn();
      senderShareFile.prepareShareFile({ sourceFileName: "welcome.txt", sharedFileName })
        .then(({ expectedContent }) => {
          if (expectedContent !== undefined) {
            return writeRuntime(path, { ...runtime, expectedContent });
          }
        });

      if ("sendFileToSavedContact" in senderShareFile) {
        readAcceptedInvitation(runtime, receiverIdentity.getHost()).then((accepted) => {
          senderShareFile.sendFileToSavedContact({
            sharedFileName,
            username: credentials.username,
            accepted,
          });
        });
      } else {
        resolveActorCredentials(scenario.receiver).then((receiverCredentials) => {
          senderShareFile.sendFileToFederatedRecipient({
            sharedFileName,
            federatedRecipientId: receiverIdentity.buildFederatedRecipientId({ credentials: receiverCredentials }),
          });
        });
      }
      takeEvidenceScreenshot({
        scenarioId: scenario.id,
        sequence: 6,
        actor: "sender",
        checkpoint: "share-saved",
      });
    });
  });
}
