/// <reference types="cypress" />

import type { ProviderIdentityAdapter } from "../contracts/contact";
import type { ActorCredentials } from "../contracts/login";
import type { ShareFileSenderAdapter } from "../contracts/share-file";
import {
  captureMitmTrafficScopeMarker,
  mitmCaptureExists,
  type MitmTrafficScopeMarker,
  readAcceptedInvitation,
} from "./mitm-traffic";

export type AcceptanceRuntime = {
  acceptanceScope?: MitmTrafficScopeMarker | { knownCardUids: string[] };
};

// Call before creating the invite, so that evidence from earlier attempts is
// out of scope. The runtime file keeps the scope, never the accepted identity.
export function captureAcceptanceScope(
  sender: ShareFileSenderAdapter | undefined,
  credentials: ActorCredentials,
): Cypress.Chainable<AcceptanceRuntime> {
  const savedContacts = sender?.savedContacts;
  if (savedContacts === undefined) {
    return cy.wrap<AcceptanceRuntime>({}, { log: false });
  }

  return mitmCaptureExists().then((captured): Cypress.Chainable<AcceptanceRuntime> => {
    if (captured) {
      return captureMitmTrafficScopeMarker().then(
        (marker): AcceptanceRuntime => ({ acceptanceScope: marker }),
      );
    }
    return savedContacts
      .readCardUids({ credentials })
      .then((knownCardUids): AcceptanceRuntime => ({ acceptanceScope: { knownCardUids } }));
  });
}

export function sendFileToAcceptedRecipient(params: {
  sender: ShareFileSenderAdapter;
  senderCredentials: ActorCredentials;
  receiverIdentity: ProviderIdentityAdapter;
  receiverCredentials: ActorCredentials;
  sharedFileName: string;
  runtime: Record<string, unknown>;
}): void {
  const { sender, receiverIdentity, sharedFileName } = params;
  const { savedContacts } = sender;
  if (savedContacts === undefined) {
    sender.sendFileToFederatedRecipient({
      sharedFileName,
      federatedRecipientId: receiverIdentity.buildFederatedRecipientId({
        credentials: params.receiverCredentials,
      }),
    });
    return;
  }

  const scope = params.runtime.acceptanceScope as AcceptanceRuntime["acceptanceScope"];
  if (scope === undefined) {
    throw new Error("The invite step did not record an acceptance scope.");
  }

  const share = { sharedFileName, credentials: params.senderCredentials };
  if ("knownCardUids" in scope) {
    cy.log("no capture: this checks contact selection, not the recipient's identity");
    savedContacts.sendFile({ ...share, evidence: scope });
    return;
  }

  readAcceptedInvitation({
    marker: scope,
    inviterHost: new URL(String(Cypress.config("baseUrl"))).host,
    accepterHost: receiverIdentity.getHost(),
  }).then((accepted) => {
    savedContacts.sendFile({ ...share, evidence: { accepted } });
  });
}
